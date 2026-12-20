"""Silent offline export of RoadLab's cold-start demo with its synchronized state log."""
from base64 import b64decode
import json
from pathlib import Path
import subprocess
import sys
import wave

import numpy as np
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent / 'build' / 'audio'
FPS = 30

SCENE = """async ({hz,frames,fps,seconds,envelope,bands})=>{
 const {showroom}=await import('/drive_garage.js');
 const cv=document.createElement('canvas'),screen=document.createElement('canvas');
 const W=screen.width=1920,H=screen.height=1080;
 cv.style.cssText='width:1200px;height:850px';
 document.body.replaceChildren(cv);
 const studio=showroom(cv),g=screen.getContext('2d',{alpha:false});
 const cue=frames.find(s=>!s.recorded).elapsed;
 const shut=frames.find(s=>s.valve<.5).elapsed;
 const light='#f4f7fa',slate='#a5b4bf',orange='#ffa45f',mint='#6eecd9',ink='#08111b';
 function text(s,x,y,size,fill=light,align='left',weight='bold'){
  g.font=weight+' '+size+'px Bahnschrift, Microsoft YaHei';
  g.fillStyle=fill;g.textAlign=align;g.fillText(s,x,y);
 }
 function rect(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
 function line(x,y,x2,y2,width,color){
  g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.strokeStyle=color;g.lineWidth=width;g.stroke();
 }
 const wall=g.createRadialGradient(1200,495,45,1200,430,1160);
 wall.addColorStop(0,'#827d76');wall.addColorStop(.5,'#354455');wall.addColorStop(1,ink);
 const shade=g.createLinearGradient(0,0,750,0);
 shade.addColorStop(0,ink);shade.addColorStop(.4,'#08111bf9');shade.addColorStop(.64,'#08111bc5');
 shade.addColorStop(1,'#08111b00');
 const floor=g.createLinearGradient(0,0,0,H);
 for(const [a,b] of [[0,'#07101a99'],[.25,'#07101a00'],[.67,'#07101a00'],[.86,'#07101af9'],[1,ink]])floor.addColorStop(a,b);
 const smooth=x=>x-.58*Math.sin(x*Math.PI*2)/(Math.PI*2);
 function shot(t){
  let a,p,z,k,top=-146,left=240;
  if(t<3.55){
   k=smooth(t/3.55);
   a=2.36+.47*k;p=.118-.07*k;z=1.04-.131*k;left=320;
  }else if(t<shut-.92){
   k=(t-3.55)/(shut-.92-3.55);
   a=3.56-.305*k;p=.31-.158*k;z=.68-.066*k;top=-194;left=142;
  }else if(t<cue){
   k=(t-shut+.92)/(cue-shut+.92);
   a=3.265-.25*k;p=-.022-.013*k;z=.696-.06*k;top=-268;
  }else if(t<12.28){
   k=smooth((t-cue)/(12.28-cue));
   a=-.41-.69*k;p=.045+.17*k;z=.998+.139*k;
  }else{
   k=smooth((t-12.28)/(seconds-12.28));
   a=-1.922-.63*k;p=.275-.188*k;z=1.205-.182*k;
  }
  studio.draw(0,a,p,z,6,'2025');
  rect(0,0,W,H,wall);g.drawImage(cv,left,top,1800,1275);
  rect(0,0,W,H,floor);rect(0,0,W,H,shade);
 }
 function tach(s,c){
  const x=261,y=444;
  const theta=r=>Math.PI*(.79+1.42*r/6000);
  for(let j=0;j<=60;j++){
   const a=theta(100*j),cs=Math.cos(a),sn=Math.sin(a),r=j%10?164:150;
   const lit=j*100<=s.rpm;
   line(x+cs*r,y+sn*r,x+cs*178,y+sn*178,j%10?4:6,lit?c:'#51616d');
   if(j%10===0)text(j/10,x+cs*130,y+sn*130+7,21,slate,'center');
  }
  const a=theta(Math.min(6000,s.rpm)),cs=Math.cos(a),sn=Math.sin(a);
  line(x+cs*146,y+sn*146,x+cs*190,y+sn*190,5,light);
  text(Math.round(s.rpm),x,y+21,76,light,'center');
  text('r/min',x,y+62,24,c,'center');
  text(s.recorded?'转速估算':'空挡模拟',x,y+128,25,light,'center');
  for(const [i,title,v] of [[0,s.recorded?'排气阀门估算':'排气阀门模拟',s.valve],[1,'油门输入',s.gas]]){
   const yy=678+99*i;
   text(title,80,yy,23,slate);
   const pct=Math.round(v*100);
   const value=i===0?(pct===100?'开启':pct===0?'关闭':pct+'%'):pct+'%';
   text(value,446,yy,28,light,'right');
   rect(80,yy+20,366,6,'#324250');rect(80,yy+20,366*v,6,c);
  }
 }
 function timeline(t){
  const x=80,w=1760,p=elapsed=>x+w*elapsed/seconds;
  const y=920;
  for(let j=0;j<envelope.length;j++){
   const sec=j*seconds/envelope.length,amp=2+36*envelope[j];
   const tone=sec<cue?orange:mint;
   rect(p(sec),y-amp,2.8,amp*2,sec<t?tone:tone+'69');
  }
  line(p(t),y-47,p(t),y+47,3,light);
  for(const [sec,name,col] of [[0,'点火实录',orange],[shut,'阀门关闭',orange],[cue,'空挡模拟',mint]]){
   const px=p(sec);
   rect(px,979,2,22,col);
   text(name,px+14,1000,22,col);
  }
  text(t.toFixed(1)+'   /   '+seconds.toFixed(1)+' s',1840,1000,24,light,'right');
 }
 window.frame=i=>{
  const t=i/fps,s=frames[Math.min(frames.length-1,Math.round(t*hz))];
  const tint=s.recorded?orange:mint;
  shot(t);
  text('R O A D L A B     /     0 3',80,86,24,orange);
  text('冷启动与排气声浪',76,161,45);
  text('领克 03   ·   2025 冠军版   ·   2.0TD',80,211,22,slate);
  g.beginPath();g.roundRect(1515,53,328,66,33);g.fillStyle='#08111bcf';g.fill();
  g.beginPath();g.arc(1556,86,8,0,Math.PI*2);g.fillStyle=tint;g.fill();
  text(s.recorded?'实车录音':'合成声浪',1580,95,26,tint);
  bands[i].forEach((v,j)=>rect(1723+12*j,84-v*18,6,4+v*36,tint));
  tach(s,tint);timeline(t);
  const end=seconds-frames.length/hz;
  if(end>0 && t>seconds-end)rect(0,0,W,H,'rgba(4,9,15,'+Math.min(1,(t-seconds+end)/(end-1/fps))+')');
  return screen.toDataURL('image/jpeg',.965).split(',')[1];
 };
}"""


def render(preview=False):
    audio=OUT/'03-coldstart.wav'
    log=json.loads(audio.with_suffix('.json').read_text(encoding='utf-8'))
    hz,frames=log['hz'],log['frames']
    with wave.open(str(audio),'rb') as f:
        assert f.getsampwidth()==2 and f.getframerate()==48000
        seconds=f.getnframes()/f.getframerate()
        data=np.frombuffer(f.readframes(f.getnframes()),'<i2').astype(float)
        mono=data.reshape(-1,f.getnchannels()).mean(axis=1)
    assert 0<=seconds-len(frames)/hz<=1
    assert all(abs(i/hz-s['elapsed'])<.001 for i,s in enumerate(frames))
    envelope=np.array([np.sqrt(np.mean(v*v)) for v in np.array_split(data,440)])
    # Live spectrum in the recording indicator, sampled from the exact audio.
    n=round(FPS*seconds)
    windows=np.pad(mono,(2048,2048))
    fft=np.array([np.abs(np.fft.rfft(windows[i*1600:i*1600+4096]*np.hanning(4096))) for i in range(n)])
    bands=np.stack([v.max(axis=1) for v in np.split(fft[:,2:640],[3,8,18,38,78,158,318],axis=1)],axis=1)
    bands=np.clip(1+np.log10(np.maximum(bands,1)/bands.max())/3.4,0,1)
    options=dict(hz=hz,frames=frames,fps=FPS,seconds=seconds,envelope=(envelope/envelope.max()).tolist(),bands=bands.tolist())
    target=audio.with_suffix('.mp4')
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',str(FPS),
         '-vcodec','mjpeg','-i','-','-i',str(audio),'-c:v','libx264','-pix_fmt','yuv420p',
         '-preset','veryfast','-crf','16','-c:a','aac','-b:a','256k','-movflags','+faststart',str(target)]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        page=browser.new_page(viewport={'width':1920,'height':1080})
        page.goto('http://127.0.0.1:18799/rig.json')
        page.evaluate(SCENE,options)
        def frame(i):
            return b64decode(page.evaluate('i=>window.frame(i)',i))
        if preview:
            for i in (40,140,215,318,403):
                (OUT/f'03-coldstart-{i}.jpg').write_bytes(frame(i))
        else:
            with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
                for i in range(round(FPS*seconds)):
                    proc.stdin.write(frame(i))
                proc.stdin.close()
            if proc.returncode:
                raise RuntimeError('Encoder failed')
        browser.close()


if __name__=='__main__':
    render('--preview' in sys.argv)
