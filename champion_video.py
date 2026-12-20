"""Render the 2025 garage with the recorded offline synth and its 60 Hz bench run."""
from base64 import b64decode
import json
from pathlib import Path
import subprocess
import sys
import wave

import numpy as np
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent / 'build' / 'lk03'
FPS = 30

SCENE = """async ({fps, waveform, marks, length})=>{
 const {showroom}=await import('/drive_garage.js');
 const {resetDynamics,selectChassis,advanceVehicle}=await import('/drive_dynamics.js');
 selectChassis('2025');
 const c=resetDynamics({v:0,x:0,y:0,z:0,yaw:0,steer:0,accel:0,gear:1});
 // Match the pedal sequence and tick convention of test_drive_audio.py.
 const run=[];
 for(let i=0;i<17*60;i++){
  const t=i/60, pedal=t<1?0:t<7.4?.97:t<12?.1:t<14?.72:0;
  advanceVehicle(c,1/60,0,pedal,t<14?0:.34,null,false,'road','flat');
  run.push({kmh:c.v*3.6,rpm:Math.round(c.rpm),gear:c.driveGear});
 }
 for(const m of marks){
  const s=run[Math.round(m.t*60)];
  if(m.gear!==s.gear || m.rpm!==s.rpm || Math.abs(s.kmh-m.kmh)>.051)
   throw Error('Rebuild audio before rendering. Dynamics diverge at '+m.t);
 }
 const w=1600,h=900,screen=document.createElement('canvas'),cv=document.createElement('canvas');
 screen.width=w;screen.height=h;
 cv.style.cssText='width:1067px;height:600px';
 document.body.replaceChildren(cv);
 const g=screen.getContext('2d',{alpha:false}),studio=showroom(cv);
 const amber='#ff9c52', ice='#f4f8ff',slate='#bac9d6';
 function label(s,x,y,n,color=ice,align='left',face='Bahnschrift',weight='bold'){
  g.font=weight+' '+n+'px '+face+', Microsoft YaHei';g.textAlign=align;g.fillStyle=color;g.fillText(s,x,y);
 }
 function box(x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h)}
 const bg=g.createRadialGradient(820,524,43,800,492,915);
 for(const [at,col] of [[0,'#829caf'],[.50,'#314858'],[1,'#0b1724']])bg.addColorStop(at,col);
 const dark=g.createLinearGradient(0,0,0,h);
 for(const [at,col] of [[0,'#061425ac'],[.18,'#07121c00'],[.70,'#07121c00'],[.87,'#07121cef'],[1,'#06101a']])dark.addColorStop(at,col);
 const mix=(a,b,k)=>a+(b-a)*k;
 const ramp=k=>k-.67*Math.sin(Math.PI*2*k)/(Math.PI*2);
 window.drawFrame=i=>{
  const t=i/fps, s=run[Math.min(run.length-1,Math.round(60*t))];
  let angle,tilt,zoom;
  if(t<7.4){
   const k=t/7.4;
   angle=mix(-.52,-2.52,ramp(k));tilt=.108+.138*Math.sin(Math.PI*k);zoom=1.095+.063*Math.sin(Math.PI*k);
  }else if(t<12){
   const k=(t-7.4)/4.6;
   angle=mix(-2.88,-3.50,k);tilt=mix(.26,.098,k);zoom=mix(.83,.732,k);
  }else if(t<14){
   const k=(t-12)/2;
   angle=mix(2.01,1.70,k);tilt=mix(.25,.13,k);zoom=1.18;
  }else{
   const k=(t-14)/3.5;
   angle=mix(1.12,.615,1-(1-k)**1.7);tilt=mix(.175,.066,k);zoom=mix(1.21,1.071,k);
  }
  studio.draw(0,angle,tilt,zoom,6,'2025');
  box(0,0,w,h,bg);g.drawImage(cv,0,-36,w,h);box(0,0,w,h,dark);
  for(let j=0;j<3;j++){
   g.save();g.transform(1,0,-.32,1,61+j*10,40);box(0,0,6,17,amber);g.restore();
  }
  label('R O A D L A B',101,57,21);
  label('领克 03   冠军版',54,115,40);
  label('2025     /     2.0TD     /     7DCT',1544,59,23,slate,'right');
  label('仿真台架试听',1544,106,26,ice,'right','Microsoft YaHei');
  const stage=t<1?'怠速':t<7.4?'全力加速':t<9?'收油升挡':t<12?'轻载巡航':t<14?'降挡再加速':'制动减速';
  label('车速',56,760,20,slate);
  label(String(Math.round(s.kmh)),55,846,83);
  label('km/h',175,845,26,slate);
  box(267,757,1,91,'#5e7384');
  label('挡位',307,760,20,slate);label('D'+s.gear,302,844,69,amber);
  label('转速',455,760,20,slate);
  label(String(s.rpm),453,846,66);
  label('rpm',616,844,24,slate);
  const scale=118;
  for(let j=0;j<=7;j++){
   label(String(j),714+scale*j,760,20,j>5?'#ff9771':slate,'center');
  }
  for(let j=0;j<70;j++){
   const x=714+scale*j/10,lit=j<s.rpm/100;
   box(x,775,8,24,lit?(j>=55?'#ff7449':ice):j>=60?'#6c4440':'#425365');
  }
  const elapsed=String(Math.floor(t)).padStart(2,'0')+'.'+String(Math.floor(t*10)%10);
  label(stage,714,848,23,amber);
  label(elapsed+'  /  17.5 s',1540,847,21,slate,'right');
  waveform.forEach((a,j)=>{
   const l=2+25*a;
   box(875+j*4,838-l/2,2,l,j/waveform.length<t/length?amber:'#546777');
  });
  if(t>17)box(0,0,w,h,'rgba(3,10,17,'+Math.min(1,(t-17)*2.15)+')');
  return screen.toDataURL('image/jpeg',.96).split(',')[1];
 };
}"""


def render(preview=False):
    audio = OUT / '03-cabin.wav'
    with wave.open(str(audio), 'rb') as f:
        length = f.getnframes()/f.getframerate()
        samples = np.frombuffer(f.readframes(f.getnframes()), '<i2').astype(float)
    envelope = np.array([np.sqrt(np.mean(s*s)) for s in np.array_split(samples, 121)])
    marks = json.loads((OUT/'03-audio.json').read_text(encoding='utf-8'))['trace']
    target = OUT / 'champion-2025.mp4'
    frames = round(length*FPS)
    cmd = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe',
           '-framerate',str(FPS),'-vcodec','mjpeg','-i','-','-i',str(audio),
           '-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast','-crf','16',
           '-c:a','aac','-b:a','256k','-movflags','+faststart',str(target)]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        page = browser.new_page(viewport={'width':1600,'height':900})
        page.goto('http://127.0.0.1:18799/rig.json')
        page.evaluate(SCENE,dict(fps=FPS,waveform=(envelope/envelope.max()).tolist(),marks=marks,length=length))
        def frame(i):
            return b64decode(page.evaluate('i=>drawFrame(i)',i))
        if preview:
            for i in (51,110,195,264,335,390,485):
                (OUT/f'champion-2025-{i}.jpg').write_bytes(frame(i))
        else:
            with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
                for i in range(frames):
                    data=frame(i)
                    if i==51:
                        (OUT/'champion-2025.jpg').write_bytes(data)
                    proc.stdin.write(data)
                    if i%100==0:
                        print(i,frames,flush=True)
                proc.stdin.close()
            if proc.returncode:
                raise RuntimeError('Encoding failed')
        browser.close()


if __name__=='__main__':
    render('--preview' in sys.argv)
