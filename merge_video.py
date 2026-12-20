"""Replay both controllers from build/merge/cutin.json using the local RoadLab scene.

python -X utf8 -B merge_video.py --preview   # four synchronized snapshots
python -X utf8 -B merge_video.py             # silent comparison at 1920×1080, 30 fps
"""
import argparse
from base64 import b64decode
from io import BytesIO
import json
from pathlib import Path
import subprocess
import time

from PIL import Image
from playwright.sync_api import sync_playwright

from soundscape_video import ORIGIN, route

OUT = Path(__file__).resolve().parent / 'build' / 'merge'
FPS = 30

SCENE = r"""async ({runs,duration,fps,title,wet})=>{
 const T=await import('/three.js');
 const {makeNet,shift,wrap}=await import('/drive_net.js');
 const {selectChassis,vehicleSpecs}=await import('/drive_dynamics.js');
 const {makeWorld}=await import('/drive_world.js');
 const {makeTraffic}=await import('/drive_traffic.js');
 const {createVehicle}=await import('/drive_vehicle.js');
 selectChassis('2025');
 const spec=vehicleSpecs['2025'],net=makeNet(),road=net.express;
 const src=document.getElementById('stage');
 const renderer=new T.WebGLRenderer({canvas:src,antialias:true,powerPreference:'high-performance'});
 const W=958,H=644,top=88,dt=1/fps;
 renderer.setSize(W,H,false);
 const scene=new T.Scene(),world=makeWorld(scene,net),traffic=makeTraffic(scene,net);
 const vehicle=createVehicle(scene),camera=new T.PerspectiveCamera(47,W/H,.14,2600);
 let actor;
 traffic.setEncounter(()=>[actor]);
 const weather=wet?'rain':'sunset';
 world.setMood(weather);
 const out=document.createElement('canvas');out.width=1920;out.height=1080;
 const g=out.getContext('2d',{alpha:false});
 const white='#f5f8fc',muted='#afbed1',dark='#0b1525',yellow='#ffd55b',col=['#ff9276','#54e6cf'];
 const labels=['入道响应','预判让行'];
 const shade=g.createLinearGradient(0,0,0,H);
 for(const [p,c] of [[0,'#061125ed'],[.26,'#06112500'],[.735,'#06112500'],[.885,'#061125d8'],[1,'#061125']])shade.addColorStop(p,c);
 function text(v,x,y,size,color=white,weight=600,align='left',max=1920){
  g.font=weight+' '+size+'px Bahnschrift, "Microsoft YaHei", sans-serif';
  g.fillStyle=color;g.textAlign=align;g.fillText(v,x,y,max);
 }
 function rect(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
 function line(x,y,X,Y,c,w=2){
  g.strokeStyle=c;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke();
 }
 function dot(x,y,r,c){g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=c;g.fill()}
 function interpolate(run,t){
  const i=Math.max(0,run.frames.findLastIndex(d=>d.t<=t+1e-7));
  const a=run.frames[i],b=run.frames[i+1],d={...a,t};
  if(!b)return d;
  const k=Math.max(0,(t-a.t)/(b.t-a.t));
  for(const key of ['s','x','gap','r','egoR','u','v','yaw','targetYaw','roll','pitch','heave','steer','accel','rpm','brake','prediction']){
   if(!Number.isFinite(a[key])||!Number.isFinite(b[key]))continue;
   const delta=b[key]-a[key];
   d[key]+=k*(key==='yaw'||key==='targetYaw'?wrap(delta):delta);
  }
  return d;
 }
 function view(d){
  const p=road.at(d.s,d.egoR),q=road.at(d.s+d.x,d.r);
  const car={...p,modelId:'2025',v:d.v,roadS:d.s,roadR:d.egoR,dir:1,yaw:d.yaw??p.yaw,
    gear:1,driveGear:d.gear,braking:d.brake,steer:d.steer,accel:d.accel,roll:d.roll,
    pitch:d.pitch,heave:d.heave,wheelSpin:Array(4).fill(d.s/spec.radius)};
  actor={...q,id:'encounter',type:'car',length:4.5,width:1.86,tint:0xf3ca49,express:true,
    dir:1,v:d.u,roadS:q.s,roadR:q.r,yaw:d.targetYaw??q.yaw,indicator:d.signal,braking:false};
  const eye=shift(p,-10.5,1.2),aim=shift(p,4.6,.32);
  camera.position.set(eye.x,p.y+5.1-10.5*p.grade,eye.z);
  camera.lookAt(aim.x,p.y+.38+4.6*p.grade,aim.z);
  vehicle.draw({car,time:d.t,paint:6,weather},dt,camera,false);
  traffic.update(dt,d.t,car);traffic.render(d.t);
  world.update(dt,d.t,car,camera);renderer.render(scene,camera);
  g.drawImage(src,0,0,W,H);rect(0,0,W,H,shade);
  // Anchor the marker at the actual roof in camera space, including during the lane change.
  const v=new T.Vector3(q.x,q.y+1.7,q.z).project(camera);
  if(v.z>1||v.z< -1)return;
  const x=W*(v.x+1)/2,y=H*(1-v.y)/2;
  g.save();g.shadowColor='#041328cb';g.shadowBlur=6;
  const label=d.signal<0?'左转向灯':'目标车';
  text(label,x,y-26,21,yellow,700,'center');
  g.fillStyle=yellow;g.beginPath();g.moveTo(x-10,y-17);g.lineTo(x+10,y-17);g.lineTo(x,y-6);g.fill();
  g.restore();
 }
 function panel(d,j){
  g.save();g.translate(962*j,top);g.beginPath();g.rect(0,0,W,H);g.clip();
  view(d);
  const color=col[j];
  rect(38,34,6,38,color);
  text(j?'B':'A',63,68,40,color,700);
  text(labels[j],112,67,36);
  text(d.contact?'发生接触':d.action,918,65,29,d.contact?'#ff8872':white,600,'right',452);
  if(j&&d.stage==='跟车'){
   text('目标已进入本车道',918,102,22,color,600,'right');
  }else if(j){
   const score=Math.max(0,Math.min(1,d.prediction));
   text('并线意图',710,102,21,white,500,'right');
   rect(729,90,118,8,'#19293fb9');rect(729,90,118*score,8,color);
   text(score.toFixed(2),918,102,23,color,600,'right');
  }
  const speed=Math.round(d.v*3.6),delta=(d.v-d.u)*3.6;
  text('自车速度    km/h',42,554,22,muted,500);
  text('纵向净距    m',270,554,22,muted,500);
  text('接近速度    km/h',495,554,22,muted,500);
  text('制动输入',758,554,22,muted,500);
  text(speed,40,619,62);
  text(d.gap.toFixed(1),269,619,62);
  text((delta>.05?'+':'')+(Math.abs(delta)<.05?'0.0':delta.toFixed(1)),494,619,62);
  text(Math.round(d.brake*100)+'%',757,608,43,color);
  rect(759,617,154,6,'#73829897');rect(759,617,154*d.brake,6,color);
  g.restore();
 }
 const decel=d=>Math.max(0,-d.accel);
 const scale=Math.max(2,Math.ceil(Math.max(...runs.flatMap(r=>r.frames.map(decel)))/2)*2);
 function chart(t,pair){
  const l=91,r=1136,b=1016,h=168;
  const X=u=>l+(r-l)*u/duration,Y=a=>b-h*a/scale;
  text('减速度',42,796,28);text('m/s²',148,796,24,muted,500);
  for(let j=0;j<2;j++){
   const x=676+239*j;
   line(x,788,x+39,788,col[j],5);
   text(labels[j],x+52,796,23,col[j]);
   text(decel(pair[j]).toFixed(2),x+214,796,23,col[j],600,'right');
  }
  for(const a of [0,scale/2,scale]){
   line(l,Y(a),r,Y(a),'#2c3a50',2);text(a,66,Y(a)+8,23,muted,500,'right');
  }
  for(let i=0;i<=duration;i+=2){
   text(i+' s',X(i),1056,21,muted,500,'center');
  }
  const crossing=runs[1].stats.crossing;
  if(crossing!=null){
   g.setLineDash([6,6]);line(X(crossing),b,X(crossing),Y(scale),yellow);g.setLineDash([]);
   text('切入本车道  '+crossing.toFixed(2)+' s',X(crossing),833,20,yellow,600,'center');
  }
  for(const [j,run] of runs.entries()){
   const points=run.frames.filter(d=>d.t<t);
   points.push(pair[j]);
   g.beginPath();
   for(const d of points)g.lineTo(X(d.t),Y(decel(d)));
   g.lineJoin='round';g.lineWidth=4;g.strokeStyle=col[j];g.stroke();
   dot(X(t),Y(decel(pair[j])),6,col[j]);
  }
 }
 function summary(){
  const rows=['开始减速','切入后最小净距','峰值减速度'];
  line(1190,772,1190,1040,'#324158');
  text('全程汇总',1240,800,28);
  rows.forEach((label,i)=>text(label,1240,872+75*i,25,muted,500));
  runs.forEach((run,j)=>{
   const x=1657+210*j,a=run.stats;
   text((j?'B  ':'A  ')+labels[j],x,800,24,col[j],600,'right');
   const values=[a.firstYield==null?'—':a.firstYield.toFixed(2)+' s',
                 a.minGap==null?'—':a.minGap.toFixed(2)+' m',a.peakBrake.toFixed(2)+' m/s²'];
   values.forEach((v,i)=>text(v,x,874+75*i,31,col[j],600,'right'));
  });
 }
 window.frame=i=>{
  const t=i/fps,pair=runs.map(run=>interpolate(run,t));
  rect(0,0,1920,1080,dark);
  g.save();g.transform(1,0,-.3,1,48,30);
  for(let j=0;j<3;j++)rect(j*13,0,8,26,j===2?col[1]:white);
  g.restore();
  text('R O A D L A B',102,56,27);
  line(325,26,325,61,'#51617a');
  text('高速并线  /  同步对照',365,57,30);
  text(title+'   ·   初始净距 '+Math.round(runs[0].frames[0].gap)+' m',687,55,22,muted,500,'left',270);
  text('S7  环湾高速',982,55,23,muted,500);
  text('领克 03   ·   2025 冠军版',1192,55,23,white,500);
  text('目标车  '+Math.round(pair[0].u*3.6)+' km/h',1645,55,23,yellow,600,'right');
  text(t.toFixed(1).padStart(4,'0'),1780,58,37,white,600,'right');
  text('/ '+duration.toFixed(0)+' s',1878,56,24,muted,500,'right');
  pair.forEach(panel);
  rect(0,top+H,1920,4,'#2c3a50');rect(0,top+H,1920*(i+1)/(duration*fps),4,white);
  chart(t,pair);summary();
  return out.toDataURL('image/jpeg',.971).split(',')[1];
 };
}"""


def render(preview=False):
    data = json.loads((OUT / 'cutin.json').read_text(encoding='utf8'))
    index = {r['mode']: r for r in data['runs']}
    runs = [index['react'], index['predict']]
    for run in runs:
        frames = run['frames']
        if not frames or frames[0]['t'] != 0 or any(a['t'] >= b['t'] for a,b in zip(frames,frames[1:])):
            raise ValueError('Invalid replay timestamps')
    # The comparison is meaningful only when replaying the exact same target trajectory.
    for a, b in zip(runs[0]['frames'],runs[1]['frames'],strict=True):
        s_delta = (a['s']+a['x']) - (b['s']+b['x'])
        if abs(s_delta)>.002 or any(a[k]!=b[k] for k in ('t','u','r','signal')):
            raise ValueError(f"Target mismatch at {a['t']} s")
    duration = round(runs[0]['frames'][-1]['t'])
    total = duration * FPS
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        page = browser.new_page(viewport={'width':1920, 'height':1080}, service_workers='block')
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*', route)
        page.goto(ORIGIN)
        page.evaluate(SCENE, dict(runs=runs, duration=duration, fps=FPS,
                                   title=data['title'], wet=data.get('config',{}).get('wet',False)))

        def frame(i):
            result = b64decode(page.evaluate('i=>frame(i)', i))
            if errors:
                raise RuntimeError(errors)
            return result

        cut = runs[1]['stats']['crossing'] or duration*.35
        if preview:
            sheet = Image.new('RGB',(1920,1080))
            for j,sec in enumerate([.5,cut-.5,cut+1.7,duration-.25]):
                image = Image.open(BytesIO(frame(max(0,min(total-1,round(FPS*sec))))))
                sheet.paste(image.resize((960,540),Image.Resampling.LANCZOS),((j%2)*960,(j//2)*540))
            sheet.save(OUT/'preview.jpg', quality=96)
        else:
            target = OUT/'cut-in.mp4'
            cmd = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',str(FPS),
                   '-vcodec','mjpeg','-i','-','-an','-c:v','libx264','-preset','veryfast','-crf','16',
                   '-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
            start = time.monotonic()
            with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
                for i in range(total):
                    data = frame(i)
                    proc.stdin.write(data)
                    if i == round((cut+1.7)*FPS):
                        target.with_suffix('.jpg').write_bytes(data)
                    if i%90==0:
                        print(f'{i}/{total}  {time.monotonic()-start:.1f} s',flush=True)
                proc.stdin.close()
            if proc.returncode:
                raise RuntimeError('ffmpeg export failed')
            print(f'Wrote {target} · {duration} s · 1920×1080',flush=True)
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', action='store_true')
    render(**vars(parser.parse_args()))
