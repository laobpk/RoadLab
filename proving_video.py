"""Render the current 2025 wet sine-with-dwell ESC comparison, fully offline.

python -B -X utf8 proving_video.py --preview   # one representative comparison
python -B -X utf8 proving_video.py             # 10 s silent 1080p H.264
"""
import argparse
from base64 import b64decode
from pathlib import Path
import subprocess
import time

from playwright.sync_api import sync_playwright
from soundscape_video import ORIGIN, route

OUT=Path(__file__).resolve().parent/'build'/'proving'
FPS=30
SCENE=r"""async ()=>{
 const {selectChassis,runStability}=await import('/drive_dynamics.js');
 const {createFacility}=await import('/drive_facility.js');
 selectChassis('2025');
 const runs=[false,true].map(esc=>runStability({esc,speed:80,wet:true,setup:'road'}));
 const radians=180/Math.PI;
 const eq=(a,b)=>Math.abs(a-b)<1e-8;
 for(const {frames} of runs)if(frames.length!==301)throw Error('Unexpected frame count');
 const slip=f=>Math.abs(f.slipRatio)*radians;
 for(let n=0;n<=300;n++){
  const [a,b]=runs.map(r=>r.frames[n]);
  if(![a,b].every(f=>eq(f.time,n/60)&&Number.isFinite(slip(f))&&Number.isFinite(f.yaw)))throw Error('Invalid pose');
  if(['steer','gas','brake'].some(k=>!eq(a.input[k],b.input[k]))||!eq(a.steer,b.steer))throw Error('Inputs diverged');
 }
 const W=956,H=636,stage=document.querySelector('canvas');
 stage.style.cssText='width:'+W+'px;height:'+H+'px;display:block';
 const draw=createFacility(stage);
 const out=document.createElement('canvas');out.width=1920;out.height=1080;
 const g=out.getContext('2d',{alpha:false});
 const colors=['#ffbb6d','#69f0ce'],ink='#eaf4fd',sub='#a0bbce',bg='#0a1420',div='#2a4053';
 const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
 const text=(s,x,y,size=24,c=ink,bold=600,align='left')=>{
  g.fillStyle=c;g.font=bold+' '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';g.textAlign=align;
  g.fillText(s,x,y);
 };
 function chip(x,y,w,h,col='#081523db'){
  g.beginPath();g.roundRect(x,y,w,h,12);g.fillStyle=col;g.fill();
 }
 const deg=v=>v.toFixed(1)+'°';
 function panel(j,i){
  const run=runs[j],c=run.frames[i],x=j*964,k=colors[j],top=92;
  // Coincident reference suppresses the ghost and gives both views the
  // same road-aligned camera. The orange stripe traces the simulated path.
  draw([run,run],j,i,false,false);
  g.drawImage(stage,x,top,W,H);
  chip(x+32,top+25,234,65);
  rect(x+48,top+40,5,34,k);
  text((j?'B    ESC 开启':'A    ESC 关闭'),x+72,top+69,31,k);
  chip(x+W-230,top+25,199,65);
  text(c.speedKmh.toFixed(1),x+W-126,top+70,36,ink,650,'right');
  text('km/h',x+W-111,top+68,22,sub);
  const y=top+H-98;
  chip(x+33,y,435,68);
  text('侧偏角',x+53,y+43,21,sub,500);
  text(deg(slip(c)),x+224,y+46,34,k,650,'right');
  rect(x+242,y+14,1,40,'#60839b');
  text('航向差',x+261,y+43,21,sub,500);
  text(deg(Math.abs(c.yaw)*radians),x+448,y+46,32,ink,600,'right');
  const state=c.escActive?'ESC 介入':({understeer:'前轮推头',oversteer:'车尾侧滑',normal:'姿态稳定'})[c.stability];
  chip(x+W-193,y,160,68);
  text(state,x+W-114,y+44,25,c.escActive?colors[1]:c.stability==='normal'?ink:colors[0],600,'center');
 }
 function chart(i){
  const X=n=>107+1004*n/300,Y=v=>1027-193*v/60;
  text('质心侧偏角',43,797,28);
  text('绝对值',215,796,20,sub,500);
  text('ESC 关闭',822,796,22,colors[0]);
  text('ESC 开启',973,796,22,colors[1]);
  for(const v of [0,30,60]){
   rect(X(0),Y(v),1004,1,div);
   text(v+'°',87,Y(v)+7,20,sub,500,'right');
  }
  for(let n=0;n<=300;n+=60){
   rect(X(n),Y(60),1,193,div);text(n/60+' s',X(n),1060,20,sub,500,'center');
  }
  rect(X(i),823,2,211,'#cdddea80');
  runs.forEach((r,j)=>{
   g.beginPath();
   for(let n=0;n<=300;n++)g.lineTo(X(n),Y(slip(r.frames[n])));
   g.strokeStyle=colors[j]+'36';g.lineWidth=3;g.stroke();
   g.beginPath();
   for(let n=0;n<=i;n++)g.lineTo(X(n),Y(slip(r.frames[n])));
   g.lineWidth=5;g.lineJoin='round';g.strokeStyle=colors[j];g.stroke();
   g.beginPath();g.arc(X(i),Y(slip(r.frames[i])),7,0,Math.PI*2);g.fillStyle=colors[j];g.fill();
  });
 }
 function summary(i){
  rect(1160,766,1,278,div);
  text('全程对照',1210,798,28);
  runs.forEach((r,j)=>{
   const x=1640+j*229;
   text(j?'B    开启':'A    关闭',x,797,24,colors[j],650,'right');
   text(deg(r.stats.peakSlip),x,872,34,colors[j],650,'right');
   text(deg(r.stats.finalHeading),x,936,34,colors[j],650,'right');
  });
  text('最大侧偏角',1210,871,25,sub,500);
  text('最终航向差',1210,935,25,sub,500);
  rect(1210,964,660,1,div);
  text('同步前轮转角',1210,1019,23,sub,500);
  const steer=runs[0].frames[i].steer*radians,center=1595;
  rect(center-166,1003,332,8,div);
  rect(center,1003,steer/6*166,8,ink);
  rect(center-1,992,2,30,ink);
  text(deg(steer),1870,1019,27,ink,650,'right');
 }
 window.frame=i=>{
  rect(0,0,1920,1080,bg);
  g.save();g.transform(1,0,-.3,1,49,31);
  for(let j=0;j<3;j++)rect(j*13,0,8,27,j===2?colors[1]:ink);
  g.restore();
  text('R O A D L A B',102,57,26);rect(320,27,1,36,'#62778b');
  text('湿地失稳  /  同输入对照',359,58,30);
  text('2025 款领克 03   ·   仿真',736,56,23,sub,500);
  text('80 km/h   ·   正弦停留',1116,56,23,ink,500);
  text('0.5 × 慢放',1456,56,23,colors[1]);
  text((i/60).toFixed(2),1780,59,36,ink,650,'right');
  text('/ 5 s',1877,57,23,sub,500,'right');
  panel(0,i);panel(1,i);
  rect(0,728,1920,4,div);rect(0,728,1920*i/300,4,'#b8d7ee');
  chart(i);summary(i);
  return out.toDataURL('image/jpeg',.97).split(',')[1];
 };
 return runs.map(r=>r.stats);
}"""


def render(preview=False):
    OUT.mkdir(parents=True,exist_ok=True)
    dest=OUT/'esc.mp4'
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        page=browser.new_page(viewport={'width':1920,'height':1080},service_workers='block')
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text[:200]) if m.type=='error' else None)
        page.route('**/*',route)
        page.goto(ORIGIN)
        print(page.evaluate(SCENE),flush=True)

        def frame(i):
            data=b64decode(page.evaluate('i=>frame(i)',i))
            if errors:
                raise RuntimeError(errors)
            return data

        if preview:
            dest.with_suffix('.jpg').write_bytes(frame(248))
        else:
            cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe',
                 '-framerate',str(FPS),'-vcodec','mjpeg','-i','-','-an','-c:v','libx264',
                 '-preset','veryfast','-crf','16','-maxrate','24M','-bufsize','24M',
                 '-pix_fmt','yuv420p','-movflags','+faststart',str(dest)]
            start=time.monotonic()
            with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
                for i in range(300):
                    # Include both endpoints. One frame spans two ticks at mid-run.
                    data=frame(round(i*300/299))
                    proc.stdin.write(data)
                    if i==247:
                        dest.with_suffix('.jpg').write_bytes(data)
                    if i%60==0:
                        print(i,round(time.monotonic()-start,2),flush=True)
                proc.stdin.close()
            if proc.returncode:
                raise RuntimeError('ffmpeg failed')
            print(dest,dest.stat().st_size,flush=True)
        browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview',action='store_true')
    render(**vars(parser.parse_args()))

