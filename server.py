"""Loopback-only RoadLab desktop UI. No arbitrary file reads, no uploads."""
import json, mimetypes, secrets, sys, threading, webbrowser, traceback
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from engine import ROOT, REPORTS, PROFILES, simulate, report, FIELDS
from recorder_paths import SCENE_DIR, CLIPS
from vision_jobs import jobs, runs, resource, surround_jobs, fault_jobs
from drive_package import current_package
import re

WEB=ROOT/'web'
PC=REPORTS/SCENE_DIR
PORT=18801 if '--dynamics' in sys.argv else 18800 if '--alpine' in sys.argv else 18799 if '--drive' in sys.argv else 18798 if '--city' in sys.argv else 18797 if '--alternate' in sys.argv else 18796
URL=f'http://127.0.0.1:{PORT}'
@lru_cache(maxsize=1)
def recordings():
    data={}
    for name,p in PROFILES.items():
        if p.is_file():
            data[name]=[json.loads(line) for line in p.read_text(encoding='utf8').splitlines() if line.strip()]
    for name in CLIPS:
        p=PC/name/'run.json'
        if p.is_file():
            src=json.loads(p.read_text(encoding='utf8'))
            data[name]=[dict(time=f['time']-src['start'],clipStart=src['start'],vehicleBoxes=f['vehicleBoxes'],
                sceneLaneRuns=f['sceneLaneRuns'],relations=f['relations'],pcMs=f['pcMs']) for f in src['frames']]
    return data

class RoadLabServer(ThreadingHTTPServer):
    # Several tabs can request the module graph and route covers at once.
    request_queue_size = 64
    def __init__(self,*args,**kwargs):
        self.wheel_key=secrets.token_urlsafe(32)
        super().__init__(*args,**kwargs)

class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    _last_wheel_status=None
    def log_request(self,code='-',size='-'):
        # Opt-in transport diagnostics only. Never log device reports, URLs
        # of other pages or the values of arbitrary request headers.
        if '--wheel-debug' not in sys.argv or getattr(self,'path','')!='/drive/wheel':
            return
        origin=self.headers.get('Origin')
        site=self.headers.get('Sec-Fetch-Site')
        category={URL:'local',None:'missing','null':'null','':'empty',
                  URL+'/':'slash','http://127.0.0.1':'no-port',
                  f'http://localhost:{PORT}':'localhost',URL+'/drive.html':'document'}.get(origin)
        if not category:
            category=('local-path' if origin.startswith(URL+'/') else 'extension'
                      if origin.startswith('chrome-extension://') else 'other')
        state=(code,category,self.headers.get('Host')==URL[7:],
               site if site in ('same-origin','same-site','cross-site','none',None) else 'other',
               self.headers.get_content_type()=='application/json')
        if state!=Handler._last_wheel_status:
            Handler._last_wheel_status=state
            print('Wheel HTTP %s origin=%s host_ok=%s site=%s json=%s'%state,flush=True)
    def allowed(self):
        return (self.headers.get('Host')==URL[7:] and self.headers.get('Origin',URL)==URL
                and self.headers.get('Sec-Fetch-Site','none') in ('same-origin','none'))
    def wheel_read_allowed(self):
        # The affected Chrome profile rewrites Origin to http://127.0.0.1
        # even for same-origin GETs on non-default ports. Require the page's
        # server-specific secret AND browser fetch metadata in every case.
        # This exception is only for read-only input, never other endpoints.
        key=self.headers.get('X-RoadLab-Wheel','')
        return (self.headers.get('Host')==URL[7:] and
                self.headers.get('Origin') in (None,URL,'http://127.0.0.1') and
                self.headers.get('Sec-Fetch-Site')=='same-origin' and
                self.headers.get('Sec-Fetch-Mode')=='same-origin' and
                self.headers.get('Sec-Fetch-Dest')=='empty' and
                key.isascii() and secrets.compare_digest(key,self.server.wheel_key))
    def send(self,data,mime='application/json',status=200,headers=None,script_hashes=None):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Frame-Options','DENY')
        csp="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'"
        if script_hashes:
            csp+="; script-src 'self' "+script_hashes
        self.send_header('Content-Security-Policy',csp)
        for k,v in (headers or {}).items(): self.send_header(k,v)
        self.end_headers()
        if self.command=='HEAD': return
        try: self.wfile.write(data)
        except (ConnectionResetError,BrokenPipeError,ConnectionAbortedError): pass
    def drive_page(self):
        # A clicked link is a top-level navigation, including from a different
        # origin. Restrict this exception to the static driving document.
        host=self.headers.get('Host')
        navigation=(self.headers.get('Sec-Fetch-Mode')=='navigate' and
                    self.headers.get('Sec-Fetch-Dest')=='document')
        if host==f'localhost:{PORT}' and (navigation or self.headers.get('Sec-Fetch-Site','none')=='none'):
            return self.send(b'',status=302,headers={'Location':URL+'/drive.html'})
        if not self.allowed() and not (host==URL[7:] and navigation):
            return self.send_error(403)
        package=current_package()
        page,hashes=package or ((WEB/'drive.html').read_bytes(),None)
        # Keep the per-server read key out of URLs, browser storage, and the
        # offline build. Inserting a meta tag preserves the inline CSP hashes.
        meta=f'<meta name="roadlab-wheel" content="{self.server.wheel_key}">'.encode()
        return self.send(page.replace(b'<title>',meta+b'<title>',1),
                         'text/html; charset=utf-8',script_hashes=hashes)
    def do_HEAD(self):
        if urlsplit(self.path).path=='/drive.html': return self.drive_page()
        self.send_error(405)
    def do_GET(self):
        if urlsplit(self.path).path=='/drive.html': return self.drive_page()
        if self.path=='/drive/wheel':
            if not self.wheel_read_allowed(): return self.send_error(403)
            from drive_wheel import sample
            return self.send(json.dumps(sample(),allow_nan=False).encode())
        if not self.allowed(): return self.send_error(403)
        name=urlsplit(self.path).path[1:] or 'index.html'
        if re.fullmatch(r'trips/(city|mountain|loop|reverse|bridge|highway|cove|span|ridge)\.jpg',name):
            path=WEB/name
            if path.is_file():return self.send(path.read_bytes(),'image/jpeg')
            return self.send_error(404)
        if name in ('city.html','city.css','city.js','district.js','drive_boot.js','drive.css','drive.js',
                     'drive_sim.js','drive_map.js','drive_net.js','drive_traffic.js','drive_input.js',
                     'drive_input.css','drive_world.js','drive_view.js','drive_highlands.js',
                     'drive_express.js','drive_guidance.js','drive_weather.js','drive_alpine.js','drive_alpine.css',
                     'drive_margin.js','drive_margin_ui.js','drive_margin.css','drive_visibility.js','drive_spray.js',
                     'drive_cockpit.js','drive_lanes.js','drive_vehicle.js','drive_dynamics.js',
                     'drive_chassis.js','drive_chassis.css','drive_feedback.js','drive_feedback.css',
                     'drive_shadow.js','drive_shadow.css','drive_lk03_data.js','drive_contact.js',
                     'drive_garage.js','drive_garage.css','drive_lk03_field.js','drive_audio.js',
                     'drive_soundbank.js','drive_acoustics.js','drive_coast.js','drive_coast.css',
                     'drive_prediction.js','drive_merge.js','drive_merge_ui.js','drive_merge.css',
                     'drive_debrief.js','drive_debrief.css','drive_records.js','drive_passing.js',
                     'drive_proving.js','drive_proving.css','drive_facility.js','drive_overtake.js',
                     'drive_rear.js','drive_pass_compare.js','drive_pass_compare.css',
                     'drive_blind.js','drive_blind_map.js','drive_blind_ui.js','drive_blind.css','drive_van.js',
                     'drive_pedal_trace.js','drive_styles.js','drive_style_art.js','drive_style_bench.js',
                     'drive_pace.js','drive_pace_trial.js','drive_pace_ui.js','drive_pace.css',
                     'drive_ahead.js','drive_ahead_trial.js','drive_ahead_ui.js','drive_ahead.css',
                     'drive_sight.js','drive_sight_hud.js','drive_temper.js','drive_split.js',
                     'drive_split_map.js','drive_split_cars.js','drive_split_ui.js','drive_split.css'):
            mime='text/javascript' if name.endswith('.js') else 'text/css' if name.endswith('.css') else mimetypes.guess_type(name)[0]
            return self.send((WEB/name).read_bytes(),mime+'; charset=utf-8')
        if name in ('city/status','city/runs'):
            from city_runs import suite,history
            return self.send(json.dumps(history() if name.endswith('runs') else suite.state).encode())
        if re.fullmatch(r'city/[0-9]{19}/summary\.json',name):
            from city_runs import STORE
            path=ROOT/'build'/name
            if path.is_file() and path.resolve().is_relative_to(STORE.resolve()):
                return self.send(path.read_bytes())
            return self.send_error(404)
        if name=='index.html':
            return self.send((WEB/name).read_bytes().replace(b'data-city hidden',b'data-city').replace(b'data-drive hidden',b'data-drive'),'text/html; charset=utf-8')
        if name=='rig.json':return self.send((ROOT/'rig.json').read_bytes())
        if name=='faults/status':return self.send(json.dumps(fault_jobs.snapshot()).encode())
        if name=='faults/runs':
            from faults import STORE
            history=[]
            for path in sorted(STORE.glob('*/run.json'),reverse=True):
                if not re.fullmatch(r'[0-9]{19}',path.parent.name):continue
                d=json.loads(path.read_bytes())
                history.append(dict(id=path.parent.name,cfg=d['cfg']))
            return self.send(json.dumps(history).encode())
        if re.fullmatch(r'faults/[0-9]{19}/(?:run\.json|[ab][0-9]{3}\.jpg)',name):
            from faults import STORE
            path=ROOT/'build'/name
            if path.is_file() and path.resolve().is_relative_to(STORE.resolve()):
                return self.send(path.read_bytes(),'image/jpeg' if name.endswith('.jpg') else 'application/json')
            return self.send_error(404)
        if name=='bev/status':return self.send(json.dumps(surround_jobs.snapshot()).encode())
        if name=='bev/runs':
            from surround import STORE
            history=[]
            for path in sorted(STORE.glob('*/run.json'),reverse=True):
                if not re.fullmatch(r'[0-9]{19}',path.parent.name):continue
                d=json.loads(path.read_bytes())
                history.append(dict(id=path.parent.name,world=d['world'],score=d['score']))
            return self.send(json.dumps(history).encode())
        if re.fullmatch(r'bev/[0-9]{19}/(?:run\.json|[0-9]{3}\.jpg)',name):
            from surround import STORE
            path=ROOT/'build'/name
            if path.is_file() and path.resolve().is_relative_to(STORE.resolve()):
                return self.send(path.read_bytes(),'image/jpeg' if name.endswith('.jpg') else 'application/json')
            return self.send_error(404)
        if name in ('faults.html','faults.js','faults.css','bev.html','bev.js','bev.css','lens.html','lens.js','lens.css','optics.js'):
            return self.send((WEB/name).read_bytes(),('text/javascript' if name.endswith('.js') else mimetypes.guess_type(name)[0])+'; charset=utf-8')
        if name=='vision/status': return self.send(json.dumps(jobs.snapshot()).encode())
        if name=='vision/runs': return self.send(json.dumps(runs()).encode())
        if name.startswith('vision/'):
            path=resource(name[7:])
            if path is None: return self.send_error(404)
            mime={'.png':'image/png','.json':'application/json','.jsonl':'application/x-ndjson'}[path.suffix]
            return self.send(path.read_bytes(),mime)
        if name=='decision-cases':
            from decision_cases import cases
            return self.send(json.dumps(cases()).encode())
        if name=='records':
            return self.send(json.dumps(recordings()).encode())
        if name=='batch':
            p=ROOT/'build/metadrive.json'
            return self.send(p.read_bytes() if p.is_file() else b'[]')
        if name=='clip.mp4' and (PC/'comparison.mp4').is_file():
            data=(PC/'comparison.mp4').read_bytes()
            headers={'Accept-Ranges':'bytes'}
            if 'Range' in self.headers:
                try:
                    x,y=self.headers['Range'].removeprefix('bytes=').split('-')
                    start=int(x)
                    end=min(len(data)-1,int(y) if y else len(data)-1)
                    if not 0<=start<=end: raise ValueError
                except ValueError: return self.send_error(416)
                headers['Content-Range']=f'bytes {start}-{end}/{len(data)}'
                return self.send(data[start:end+1],'video/mp4',206,headers)
            return self.send(data,'video/mp4',headers=headers)
        if name in ('index.html','style.css','app.js','scene.js','three.js','three.LICENSE.txt','vision.js','vision.css','landscape.js','studio.html','studio.css','studio.js','mining.js'):
            mime='text/javascript' if name.endswith('.js') else mimetypes.guess_type(name)[0]
            return self.send((WEB/name).read_bytes(),mime+'; charset=utf-8')
        self.send_error(404)
    def do_POST(self):
        if not self.allowed() or self.path not in ('/sim','/vision/start','/studio','/bev/start','/faults/start','/lens/infer','/lens/solve','/city/start','/city/replay','/drive/infer','/drive/wheel') or self.headers.get_content_type()!='application/json':
            return self.send_error(403)
        try:
            size=int(self.headers.get('Content-Length',0))
            if self.path=='/drive/wheel':
                if self.headers.get('Origin')!=URL:
                    return self.send_error(403)
                if not 2<=size<=64 or json.loads(self.rfile.read(size))!={}:
                    return self.send_error(400)
                from drive_wheel import sample
                return self.send(json.dumps(sample(),allow_nan=False).encode())
            if self.path=='/drive/infer':
                if not 1<=size<=1100000:return self.send_error(413)
                try:
                    from drive_vision import infer
                    ret=infer(json.loads(self.rfile.read(size)))
                    return self.send(json.dumps(ret,allow_nan=False).encode())
                except Exception as e:
                    return self.send(json.dumps(str(e)[:180]).encode(),status=400)
            if self.path=='/lens/solve':
                if not 1<=size<=1500000:return self.send_error(413)
                from lens_calibration import solve
                return self.send(json.dumps(solve(json.loads(self.rfile.read(size))),allow_nan=False).encode())
            if self.path=='/lens/infer':
                if not 1<=size<=2200000:return self.send_error(413)
                from lens_infer import compare
                result=compare(json.loads(self.rfile.read(size)))
                return self.send(json.dumps(result,allow_nan=False).encode())
            if not 1<=size<=200000: return self.send_error(413)
            cfg=json.loads(self.rfile.read(size))
            if self.path.startswith('/city/'):
                from city_runs import suite,replay
                if not isinstance(cfg,dict):raise ValueError('参数格式错误')
                result=suite.launch(cfg) if self.path=='/city/start' else replay(cfg)
                return self.send(json.dumps(result,allow_nan=False,separators=(',',':')).encode())
            if self.path=='/faults/start':
                if not isinstance(cfg,dict):raise ValueError('参数格式错误')
                return self.send(json.dumps(fault_jobs.dispatch(dict(cfg,scene='faults'))).encode())
            if self.path=='/bev/start':
                return self.send(json.dumps(surround_jobs.dispatch(cfg)).encode())
            if self.path=='/studio':
                from studio import preview
                return self.send(json.dumps(preview(cfg),separators=(',',':')).encode())
            if self.path=='/vision/start':
                if cfg.get('scene')=='faults':raise ValueError('请从断流实验启动')
                return self.send(json.dumps(jobs.dispatch(cfg)).encode())
            frames=simulate(cfg)
            # Packed Float64 frames, in FIELDS order, little endian on Windows.
            from array import array
            data=array('d',(x for row in frames for x in row)).tobytes()
            self.send(data,'application/octet-stream',headers={'X-Fields':','.join(FIELDS),
                    'X-Report':json.dumps(report(frames))})
        except (TypeError,KeyError,ValueError,IndexError,AttributeError,OverflowError) as e:
            self.send(json.dumps(str(e)).encode(),status=400)
    def log_message(self,*args): pass

def launch_path(args):
    if '--pace' in args:
        return '/drive.html#pace'
    if '--ahead' in args:
        return '/drive.html#ahead'
    if '--blind' in args:
        return '/drive.html#blind'
    if '--merge' in args:
        return '/drive.html#merge'
    if '--t300' in args:
        return '/drive.html#t300'
    if '--champion' in args:
        return '/drive.html#champion'
    if any(arg in args for arg in ('--drive','--alpine','--dynamics')):
        return '/drive.html#loop'
    return '/city.html' if '--city' in args else '/'

if __name__=='__main__':
    with RoadLabServer(('127.0.0.1',PORT),Handler) as server:
        print('RoadLab  /  '+URL+'  /  Ctrl+C to stop',flush=True)
        if '--no-browser' not in sys.argv:
            threading.Timer(.3,webbrowser.open,args=(URL+launch_path(sys.argv),)).start()
        try: server.serve_forever()
        except KeyboardInterrupt: pass

