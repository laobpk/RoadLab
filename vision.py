"""RoadLab RGB loop. Only the rasterizer and the evaluator see world poses."""
import base64, hashlib, json, math, statistics, sys, time
from contextlib import contextmanager
from pathlib import Path
from engine import ROOT, REPORTS, CAMERA, FIELDS, simulate, prepare, report, num

STORE = ROOT/'build/vision'
REPLAY = REPORTS.parent/'tools/replay'
BASE = 60_000_000_000

@contextmanager
def renderer(bend=0,dashed=False,world=None):
    """A local WebGL offscreen canvas. No driving UI, HTTP server or external assets."""
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        try:
            page=browser.new_page()
            def serve(route):
                name=route.request.url.split('/')[-1]
                if name=='camera':
                    route.fulfill(content_type='text/html',body='<meta charset=utf-8>')
                elif name in ('scene.js','three.js','landscape.js'):
                    route.fulfill(path=ROOT/'web'/name,content_type='text/javascript')
                else:
                    route.abort()
            page.route('**/*',serve)
            page.goto('http://127.0.0.1/camera')
            page.evaluate("""async ()=>{
                const {makeScene}=await import('/scene.js');
                const canvas=document.createElement('canvas'), render=makeScene(canvas,true);
                window.snap=f=>{
                    render(f,1,false);
                    if(canvas.width!==640||canvas.height!==360)throw Error('sensor resolution');
                    return canvas.toDataURL('image/png').split(',')[1];
                };
            }""")
            def capture(ego,target,traffic=None,t=0,lens=None):
                pose=dict(x=ego[0],s=ego[1],yaw=ego[3],tx=target[0],ts=target[1],tyaw=target[3],
                          curvature=0,accel=0,bend=bend,dashed=dashed,traffic=traffic,world=world,time=t,lens=lens)
                return base64.b64decode(page.evaluate('f=>snap(f)',pose))
            yield capture
        finally:
            browser.close()

class Perception:
    """Run the existing Recorder weights and decoders. No scene access."""
    def __init__(self):
        import numpy as np, cv2
        if not (REPLAY/'models/yolop-640.onnx').is_file():
            raise FileNotFoundError('找不到 ADAS Recorder 的 yolop-640.onnx')
        if str(REPLAY) not in sys.path: sys.path.insert(0,str(REPLAY))
        from experiment_yolop_objects import Detector,decode
        from perception import letterbox,lane_polygons
        import lane_relation
        self.np,self.cv=np,cv2
        self.decode,self.letterbox,self.polygons,self.relation=decode,letterbox,lane_polygons,lane_relation.describe
        self.det=Detector()
        self.mean=np.array([.485,.456,.406],dtype=np.float32)
        self.std=np.array([.229,.224,.225],dtype=np.float32)

    def infer(self,rgb,threshold):
        np=self.np
        if rgb.shape!=(360,640,3) or rgb.dtype!=np.uint8:
            raise ValueError('相机必须为 640×360 RGB8')
        canvas,xf=self.letterbox(rgb,True)
        image=(canvas/255-self.mean)/self.std
        s=self.det.session
        raw,seg=s.run(['det_out','lane_line_seg'],{s.get_inputs()[0].name:np.ascontiguousarray(image.transpose(2,0,1)[None])})
        if raw.shape!=(1,25200,6) or seg.shape!=(1,2,640,640) or not np.isfinite(seg).all():
            raise ValueError('YOLOP 输出异常')
        objects=self.decode(raw[0],(640,360),xf,threshold)
        polygons,coverage=self.polygons(seg,xf,.43,1.)
        rel=self.relation(dict(status='observed',sourceTime=0.,frame=dict(objects=objects,lanes=polygons)),
                          shape_gate=True)['items']
        boxes=[[round(q*n,3) for q,n in zip(o['box'],(640,360,640,360))]+[o['score']] for o in objects]
        mask=seg[0,1,140:500]>seg[0,0,140:500]
        runs=[]
        for y in range(156,360,3):
            edges=np.flatnonzero(np.diff(np.pad(mask[y],(1,1))))
            for l,r in edges.reshape(-1,2): runs.extend([y,int(l),int(r)])
        return dict(boxes=boxes,runs=runs,lanes=len(polygons),laneFraction=round(coverage,6),
                    relations=[item['relation'] for item in rel])

class RangeEstimator:
    """Pinhole ground contact and causal range derivative for a single visible car."""
    def __init__(self):
        self.history=[]

    def estimate(self,t,boxes):
        for index,(l,top,r,b,score) in enumerate(boxes):
            if b<=165 or b>=359 or r-l<5 or l<=0 or r>=640: continue
            gap=705/(b-160)
            x=((l+r)/2-320)*gap/470
            if abs(x)>5.4 or not .8<(r-l)*gap/470<3.4: continue
            self.history=[(u,z) for u,z in self.history if t-u<=1.25]
            self.history.append((t,gap))
            closing=0.
            if t-self.history[0][0]>=.18:
                # Median of pairwise slopes, rejecting tiny time baselines.
                slopes=[(a-b)/(v-u) for u,a in self.history for v,b in self.history if v-u>=.17]
                closing=max(-20.,min(35.,statistics.median(slopes)))
            return dict(index=index,gap=gap,x=x,closing=closing,score=score)
        self.history.clear()
        return None

def configure(opts):
    profile=opts.get('profile','five')
    if profile not in ('five','flip','fast','custom'): raise ValueError('不支持的相机时序')
    cfg=dict(scene=opts.get('scene','cut'),start=opts.get('start',2.6),speed=opts.get('speed',17),
             profile=profile,keys=[[0,0,0,0]])
    if profile=='five':
        dt=num(opts.get('delay',200),0,2000)/1000
        cfg.update(profile='custom',times=[[i/5,i/5+dt] for i in range(101)])
    elif profile=='custom':
        cfg['times']=opts.get('times',[])
    arr=prepare({**cfg,'scene':'cut'} if cfg['scene'] in ('bend','joint') else cfg)[3]
    # Record the exact timing, even when the external log later changes.
    times=[[a,b] for a,b in zip(arr[::2],arr[1::2])]
    if len(times)>201: raise ValueError('最多支持 201 帧，请选择较低采样频率')
    cfg.update(profile='custom',times=times)
    return cfg

def encode_log(s):
    a,b=(BASE+round(s[k]*1e9) for k in ('a','b'))
    return dict(schemaVersion=2,synthetic=True,source='roadlab.rgb.yolop',
                imageWidth=640,imageHeight=360,coordinateSpace='camera_yuv_unrotated',
                sensorTimestampNs=a,receivedNs=a,completedNs=b,vehicleCandidates=len(s['boxes']),
                vehicleBoxes=s['boxes'],sceneLaneRuns=s['runs'],pcMs=s['pcMs'])

def execute(options,out,progress=lambda *args:None,stop=lambda:False):
    cfg=configure(options)
    if cfg['scene']=='joint':
        from joint import experiment
        return experiment(options,cfg,out,progress,stop)
    if cfg['scene']=='bend':
        from lane_lab import experiment
        return experiment(options,cfg,out,progress,stop)
    threshold=num(options.get('threshold',.35),.05,.95)
    blind=bool(options.get('blind',False))
    samples=[]
    prof=options.get('profile','five')
    out.mkdir(parents=True,exist_ok=False)
    clock=time.perf_counter()
    progress(0,len(cfg['times']),None)
    detector=Perception()
    np,cv=detector.np,detector.cv
    estimate=RangeEstimator()
    failure=[]
    with renderer() as capture:
        @CAMERA
        def sample(tick,ego,target,measurement):
            try:
                if stop(): raise InterruptedError('已停止')
                i=len(samples)
                a,b=cfg['times'][i]
                raw=capture(ego,target)
                masked=blind and 2.5<=a<6.5
                if masked:
                    raw=cv.imencode('.png',np.zeros((360,640,3),np.uint8))[1].tobytes()
                rgb=cv.cvtColor(cv.imdecode(np.frombuffer(raw,np.uint8),cv.IMREAD_COLOR),cv.COLOR_BGR2RGB)
                started=time.perf_counter()
                pred=detector.infer(rgb,threshold)
                ms=1000*(time.perf_counter()-started)
                hit=estimate.estimate(a,pred['boxes'])
                if hit:
                    measurement[0],measurement[1],measurement[2]=hit['x'],hit['gap'],hit['closing']
                name=f'{i:03}.png'
                (out/name).write_bytes(raw)
                obs=dict(a=a,b=b,tick=tick,masked=masked,image=name,
                         sha256=hashlib.sha256(raw).hexdigest(),pcMs=round(ms,2),hit=hit,**pred)
                samples.append(obs)
                progress(i+1,len(cfg['times']),obs)
                return int(hit is not None)
            except BaseException as e:
                failure.append(e)
                return -1
        try: frames=simulate(cfg,camera=sample)
        except RuntimeError:
            if failure: raise failure[0]
            raise
    # Independent scoring pass. These values never enter the estimator.
    errors=[]
    for obs in samples:
        row=frames[obs['tick']]
        obs['truthGap']=row[7]-row[1]-4.5
        obs['truthX']=row[6]-row[0]
        if obs['hit']:
            errors.append(abs(obs['hit']['gap']-obs['truthGap']))
    log=''.join(json.dumps(encode_log(s),ensure_ascii=False)+'\n' for s in samples)
    (out/'perception.jsonl').write_text(log,encoding='utf8')
    result=dict(type='vision',version=2,profile=prof,cfg=cfg,threshold=threshold,blind=blind,
                modelSha256=detector.det.sha,stepSeconds=.02,fields=FIELDS,frames=frames,samples=samples,
                camera=dict(width=640,height=360,fx=470,fy=470,cx=320,cy=160,heightM=1.5),
                score=dict(**report(frames),samples=len(samples),usable=len(errors),
                           lanes=sum(bool(s['runs']) for s in samples),
                           boxes=sum(bool(s['boxes']) for s in samples),
                           medianMs=round(statistics.median(s['pcMs'] for s in samples),2) if samples else None,
                           rangeMAE=round(statistics.mean(errors),3) if errors else None,
                           elapsed=round(time.perf_counter()-clock,2)),
                reference=report(simulate(cfg)))
    temp=out/'run.tmp'
    temp.write_text(json.dumps(result,allow_nan=False,separators=(',',':')),encoding='utf8')
    temp.replace(out/'run.json')
    return result

if __name__=='__main__':
    import argparse
    ap=argparse.ArgumentParser()
    ap.add_argument('--scene',choices=['cut','brake','park','bend','joint'],default='cut')
    ap.add_argument('--event',choices=['follow','brake','merge','solo'],default='merge')
    ap.add_argument('--laneSpeed',type=float,default=15)
    ap.add_argument('--bend',type=int,default=10)
    ap.add_argument('--dashed',action='store_true')
    ap.add_argument('--profile',choices=['five','flip','fast'],default='five')
    ap.add_argument('--blind',action='store_true')
    ap.add_argument('--delay',type=int,default=200)
    ap.add_argument('--threshold',type=float,default=.35)
    opts=vars(ap.parse_args())
    dest=STORE/str(time.time_ns())
    data=execute(opts,dest)
    print(dest,data['score'],data['reference'])
