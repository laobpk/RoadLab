"""Render the logged coast drive in muted headless Chrome, entirely offline.

python -X utf8 -B soundscape_video.py --draft     # sample layouts, no input files
python -X utf8 -B soundscape_video.py --preview   # contact sheet from the drive
python -X utf8 -B soundscape_video.py             # final MP4 with synchronized WAV
"""
import argparse
from base64 import b64decode
import json
from pathlib import Path
import subprocess
import time
import wave

import numpy as np
from PIL import Image
from io import BytesIO
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'build' / 'audio'
TRACK = OUT / 'coast-drive.wav'
ORIGIN = 'http://127.0.0.1:8080/'


def route(r):
    url = r.request.url
    if url == ORIGIN:
        r.fulfill(content_type='text/html',body='<!doctype html><meta charset="utf-8"><body style="margin:0"><canvas id="stage"></canvas>')
        return
    file = ROOT / 'web' / url[len(ORIGIN):]
    if url.startswith(ORIGIN) and file.parent == ROOT/'web' and file.suffix == '.js' and file.is_file():
        r.fulfill(content_type='text/javascript',path=file)
    else:
        r.abort()


SCENE = r"""async ({frames,fps,w,h,envelope,chapters})=>{
 const {makeNet}=await import('/drive_net.js');
 const {selectChassis}=await import('/drive_dynamics.js');
 const {RoadTrip}=await import('/drive_sim.js');
 const {createView}=await import('/drive_view.js');
 selectChassis('2025');
 const canvas=document.getElementById('stage'), net=makeNet(), road=net.express;
 const filmH=748;
 canvas.style.width=w+'px';canvas.style.height=Math.round(h*filmH/900)+'px';
 const world=createView(canvas,net),trip=new RoadTrip(net,23,'loop');
 world.traffic.reset(0);
 trip.paint=6;trip.next=null;trip.auto=true;trip.goal=34;
 const output=document.createElement('canvas');output.width=w;output.height=h;
 const g=output.getContext('2d',{alpha:false});g.scale(w/1600,h/900);
 const snow='#f5fbff', mist='#ccdbe9',sun='#ffaf68',rain='#76f6e0';
 const fade=g.createLinearGradient(0,0,0,900);
 for(const [pos,color] of [[0,'#030c1be3'],[.11,'#07112584'],[.236,'#03142000'],
    [.76,'#03142000'],[.83,'#04122154']])fade.addColorStop(pos,color);
 function txt(value,x,y,size,color=snow,weight=600,align='left',maxWidth=1600){
  g.font=weight+' '+size+'px Bahnschrift, "Microsoft YaHei", sans-serif';
  g.fillStyle=color;g.textAlign=align;g.fillText(value,x,y,maxWidth);
 }
 function rect(x,y,width,height,color){g.fillStyle=color;g.fillRect(x,y,width,height)}
 function path(points,color,width=2){
  g.beginPath();g.strokeStyle=color;g.lineWidth=width;
  for(const [x,y] of points)g.lineTo(x,y);
  g.stroke();
 }
 function windowIcon(x,y,open,tint){
  g.save();g.translate(x,y);g.lineJoin='round';
  const border=[[0,26],[0,13],[10,1],[38,1],[38,26],[0,26]];
  path(border,'#d4e1f5',2);
  g.clip();rect(0,26*open,39,27,tint+'53');
  rect(0,26*open,39,2,tint);g.restore();
 }
 const digits=v=>String(v).padStart(2,'0');
 function hud(i,d,c){
  const part=chapters.findLastIndex(index=>index<=i),tint=d.wet?rain:sun;
  const open=Math.max(0,Math.min(1,d.window||0));
  const source=d.view==='cabin'?'驾驶席':'车外跟随';
  rect(0,0,1600,900,fade);
  rect(0,filmH,1600,900-filmH,'#081321');
  rect(0,filmH,1600,1,'#49677d');
  g.save();g.shadowColor='#03132192';g.shadowBlur=7;g.shadowOffsetY=2;
  for(let n=0;n<3;n++){
   g.save();g.transform(1,0,-.3,1,66+10*n,42);rect(0,0,6,19,tint);g.restore();
  }
  txt('R O A D L A B',106,61,22,snow,700);
  txt('声场模拟',288,60,19,mist);
  txt(digits(part+1),60,122,46,tint,700);
  rect(131,86,2,37,'#bcd2e588');
  txt(d.chapter,156,121,41,snow,700,'left',930);
  txt('领克 03   /   2.0TD   7DCT',1540,61,23,snow,600,'right');
  txt(source,1301,113,23,snow,600,'right');
  rect(1328,90,2,27,'#dceaf777');
  windowIcon(1359,89,open,tint);
  txt(open<.005?'车窗关闭':open>.995?'车窗全开':'开度 '+Math.round(100*open)+'%',1540,112,23,tint,600,'right',129);
  g.restore();
  const speed=String(Math.round(c.v*3.6));
  txt(speed,57,835,80,snow,700);
  const unitX=64+g.measureText(speed).width;
  txt('km/h',unitX,834,24,mist);
  rect(282,782,2,55,'#bdd7e876');
  txt('D'+c.driveGear,320,833,50,tint,700);
  txt(String(Math.round(c.rpm)),436,833,50,snow,700);
  txt('rpm',563,832,23,mist);
  const x=667,stop=1370,span=stop-x,progress=i/frames.length;
  const cue=x+progress*span,baseline=811;
  for(let j=0;j<envelope.length;j++){
   const a=x+span*j/envelope.length,half=1+24*envelope[j];
   rect(a,baseline-half,2.5,2*half,a<=cue?tint:'#c6d9e08c');
  }
  rect(cue-1,baseline-33,2,66,snow);
  txt((i/fps).toFixed(1).padStart(4,'0'),1464,819,27,snow,600,'right');
  txt('/ '+(frames.length/fps).toFixed(0)+' s',1540,819,22,mist,500,'right');
  for(let j=0;j<chapters.length;j++){
   const left=chapters[j]/frames.length,right=(chapters[j+1]??frames.length)/frames.length;
   const a=60+1480*left,size=1480*(right-left)-(j<chapters.length-1?7:0);
   rect(a,864,size,4,'#b4d1e14d');
   rect(a,864,size*Math.max(0,Math.min(1,((i+1)/frames.length-left)/(right-left))),4,
        frames[chapters[j]].wet?rain:sun);
  }
 }
 let prev=-1;
 window.frame=i=>{
  const d=frames[i],p=road.at(d.s,d.r),last=frames[prev],dt=1/fps;
  const cut=prev+1!==i||!last||Math.abs(last.s-d.s)>8;
  const mood=d.wet?'rain':'sunset';
  if(cut||d.view!==last.view)world.camera(d.view);
  if(cut||mood!==trip.weather)world.weather(mood);
  trip.weather=mood;trip.wet=d.wet;trip.time=i*dt;trip.s=d.s;
  trip.remaining=Math.max(0,road.stops.at(-1).s-d.s);
  trip.action=road.info(d.s);trip.limit=d.limit??0;
  const c=trip.car;
  Object.assign(c,{x:p.x,y:p.y,z:p.z,grade:p.grade,yaw:d.yaw??p.yaw,
    roadS:d.s,roadR:d.r,dir:1,v:d.v,gear:1,driveGear:d.gear,rpm:d.rpm,
    accel:d.accel??0,braking:d.braking??((d.accel||0)<-.9?1:0),
    steer:d.steer??Math.atan(2.73*p.k),roll:d.roll??0,pitch:d.pitch??0,heave:d.heave??0,
    handwheelDeg:d.handwheelDeg,yawRate:d.yawRate??p.k*d.v,lateral:d.lateral??p.k*d.v*d.v,
    wheelSpin:d.wheelSpin??Array(4).fill(d.s/.32705)});
  world.draw(trip,cut?0:dt,false,false);
  g.drawImage(canvas,0,0,1600,filmH);hud(i,d,c);
  prev=i;
  return output.toDataURL('image/jpeg',.962).split(',')[1];
 };
}"""


def drive(draft):
    if draft:
        fps,frames=30,[]
        for name,start,offset,v,duration,wet in [('松岚山道 · 岩壁反射',3440,1.85,14,7,False),
                ('雨中穿越 · 隧道混响',4815,3.4,18,8,True),('望海大桥 · 开窗听风',7954,3.4,29,9,False)]:
            for i in range(fps*duration):
                frames.append(dict(s=start+v*i/fps,r=offset,v=v,rpm=2410,gear=4,chapter=name,
                   view='cabin' if wet or (v>25 and i>fps*2) else 'chase',
                   window=min(1,max(0,i/fps-4)) if v>25 else 0,wet=wet))
        env=np.linspace(.15,.95,171)
    else:
        log=json.loads(TRACK.with_suffix('.json').read_text(encoding='utf8'))
        fps,frames=log['fps'],log['frames']
        with wave.open(str(TRACK),'rb') as f:
            assert f.getsampwidth()==2 and f.getnchannels()==2 and f.getframerate()==48000
            seconds=f.getnframes()/f.getframerate()
            samples=np.frombuffer(f.readframes(f.getnframes()),'<i2').astype(float).reshape(-1,2)
        assert abs(seconds-len(frames)/fps)<1/fps,(seconds,len(frames)/fps)
        env=np.array([np.sqrt(np.mean(part*part)) for part in np.array_split(samples,171)])
        env=np.clip(env/max(1,np.percentile(env,98)),0,1)**.8
    chapters=[i for i,d in enumerate(frames) if i==0 or d['chapter']!=frames[i-1]['chapter']]
    for d in frames:
        assert d['view'] in ('chase','cabin') and np.isfinite([d[k] for k in ('s','r','v','rpm','gear')]).all()
    return dict(fps=fps,frames=frames,envelope=env.tolist(),chapters=chapters)


def render(draft=False,preview=False,width=1600):
    OUT.mkdir(exist_ok=True,parents=True)
    log=drive(draft)
    fps,n=log['fps'],len(log['frames'])
    w,h=width,width*9//16
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        p=browser.new_page(viewport=dict(width=w,height=h),service_workers='block')
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.route('**/*',route)
        p.goto(ORIGIN)
        p.evaluate(SCENE,dict(w=w,h=h,**log))
        def frame(i):
            b=b64decode(p.evaluate('i=>frame(i)',i))
            if errors:
                raise RuntimeError(errors)
            return b
        if draft or preview:
            sheet=Image.new('RGB',(1600,1350))
            for j,at in enumerate([.09,.357,.419,.53,.66,.87]):
                image=Image.open(BytesIO(frame(int(at*n))))
                sheet.paste(image.resize((800,450),Image.Resampling.LANCZOS),((j%2)*800,j//2*450))
            sheet.save(OUT/('coast-draft.jpg' if draft else 'coast-preview.jpg'),quality=96)
        else:
            target=TRACK.with_suffix('.mp4')
            cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',str(fps),
                 '-vcodec','mjpeg','-i','-','-i',str(TRACK),'-c:v','libx264','-preset','veryfast','-crf','16',
                 '-pix_fmt','yuv420p','-c:a','aac','-b:a','256k','-movflags','+faststart',str(target)]
            start=time.monotonic()
            with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
                for i in range(n):
                    data=frame(i)
                    proc.stdin.write(data)
                    if i==int(.66*n):
                        target.with_suffix('.jpg').write_bytes(data)
                    if i%90==0:
                        print(f'{i}/{n}  {time.monotonic()-start:.1f} s',flush=True)
                proc.stdin.close()
            if proc.returncode:
                raise RuntimeError('ffmpeg export failed')
            print(f'Wrote {target} · {n/fps:.3f} s · {w}×{h}',flush=True)
        browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--draft',action='store_true')
    parser.add_argument('--preview',action='store_true')
    parser.add_argument('--width',type=int,choices=(1280,1600),default=1600)
    render(**vars(parser.parse_args()))
