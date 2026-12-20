"""Render the actual blind-crossing trial. python -X utf8 -B blind_video.py [--preview]."""
from base64 import b64decode
from pathlib import Path
from time import monotonic
import argparse
import subprocess

from playwright.sync_api import sync_playwright
from soundscape_video import ORIGIN, route

OUT = Path(__file__).resolve().parent/'build'/'blind'
FPS = 30

SCENE = r"""async ()=>{
 const {makeNet}=await import('/drive_net.js');
 const {simulateCrossing,sceneAt}=await import('/drive_blind.js');
 const {drawBlindMap}=await import('/drive_blind_map.js');
 const {selectChassis}=await import('/drive_dynamics.js');
 const {createView}=await import('/drive_view.js');
 selectChassis('2025');
 const net=makeNet();
 const opts={kind:'ped',speed:50,wet:false,delay:0};
 const {frames,stats}=simulateCrossing(net,{...opts,mode:'cautious'});
 const baseline=simulateCrossing(net,{...opts,mode:'reactive'});
 if(stats.contacts||stats.passed===null||stats.firstBrake>=stats.firstVisible)throw Error('Unexpected trial');
 if(baseline.frames.some((f,i)=>f.person.r!==frames[i].person.r))throw Error('Trajectory mismatch');
 const {firstBrake,firstVisible,detected,elapsed}=stats;
 const clear=frames.find(f=>f.person.r<-(1.8+.26)).t;
 const open=frames.find(f=>f.t>clear&&f.phase==='保持车速').t;
 const lead=baseline.stats.firstBrake-firstBrake;
 const stage=document.querySelector('#stage'),W=1340,H=774;
 function canvas(w,h,c=document.createElement('canvas')){
  c.width=w;c.height=h;c.style.cssText='width:'+w+'px;height:'+h+'px;display:block';
  document.body.append(c);return c;
 }
 const view=createView(canvas(W,H,stage),net),camera=canvas(W,H),map=canvas(504,333);
 const output=canvas(1920,1080),g=output.getContext('2d',{alpha:false});
 const ink='#eff7ff',mist='#a5bed0',mute='#7f9ab0',mint='#6cf4ce',amber='#ffcb76';
 const panel='#112332',bg='#08131e',line='#294254';
 function rect(x,y,w,h,color,r=0){
  g.fillStyle=color;if(!r){g.fillRect(x,y,w,h);return}
  g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
 }
 function txt(s,x,y,size=24,color=ink,weight=600,align='left'){
  g.font=weight+' '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  g.fillStyle=color;g.textAlign=align;g.fillText(s,x,y);
 }
 function dot(x,y,c,r=7){
  g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
 }
 function overlay(frame,angle){
  const f=frame.t;
  const state=f<firstVisible?'货车遮挡':f<detected?'行人露出':f<clear?'礼让行人':f<open?'缓行观察':'恢复通行';
  const color=f<firstVisible?amber:mint;
  g.save();g.beginPath();g.roundRect(30,107,W,H,16);g.clip();
  g.drawImage(camera,30,107);
  const dark=g.createLinearGradient(0,107,0,881);
  dark.addColorStop(0,'#06131d99');dark.addColorStop(.16,'#06131d00');
  dark.addColorStop(.78,'#06131d00');dark.addColorStop(1,'#051421cf');
  rect(30,107,W,H,dark);
  rect(61,137,189,56,'#06101bd9',10);
  dot(87,166,color);txt(state,109,175,27,color);
  const label={street:'车外跟拍',eye:'驾驶员视角',top:'路口俯视'}[angle];
  txt(label,1333,175,26,ink,600,'right');
  txt((frame.v*3.6).toFixed(1),66,840,75,ink,650);
  txt('km/h',242,837,27,mist,500);
  const pct=Math.round(100*frame.brake);
  txt('制动',382,806,22,mist);txt(pct+'%',630,807,26,ink,600,'right');
  rect(382,825,248,9,'#c8d9e44d',4);
  if(pct>0)rect(382,825,248*frame.brake,9,amber,4);
  txt(f.toFixed(2)+'  s',1333,836,36,ink,600,'right');
  if(f>=1.5&&f<4.5)txt('½ ×  慢放',1174,834,24,mint,600,'right');
  g.restore();
 }
 function side(f){
  rect(1390,107,500,774,panel,16);
  txt('俯视真值',1415,154,27);txt('行驶方向  →',1863,152,21,mist,500,'right');
  drawBlindMap(map,f,{truth:true});g.drawImage(map,1390,179,500,330);
  rect(1416,536,26,15,'#f5b8597d',2);txt('遮挡区',1456,552,22,mist);
  dot(1650,544,f.visible?mint:amber,8);
  txt(f.visible?'行人已露出':'行人被遮挡',1674,552,22,f.visible?mint:amber);
  rect(1415,580,449,1,line);
  const marks=[[firstBrake,'开始制动'],[firstVisible,'行人首次露出'],[detected,'确认目标'],[stats.passed,'整车通过']];
  for(let j=0;j<marks.length;j++){
   const [t,s]=marks[j],on=f.t>=t,base=634+65*j;
   if(j<marks.length-1)rect(1434,base-8,2,65,f.t>=marks[j+1][0]?mint:line);
   dot(1435,base-8,on?mint:'#455d71',8);
   txt(s,1464,base,25,on?ink:mute,500);
   txt(on?t.toFixed(2)+' s':'—',1859,base,26,on?mint:mute,600,'right');
  }
 }
 function bar(f){
  const t=f.t;
  const phrase=t<firstVisible?'右侧货车挡住斑马线，先减速。':
   t<clear?'行人进入视野，继续减速让行。':t<open?'行人已离开本车道，低速探视。':'视野打开，驶过斑马线。';
  txt(phrase,37,964,35,ink,600);
  const sub=t<firstVisible?'右图显示完整场景，车端只接收可见目标。':
   '从首次制动到行人露出，间隔 '+(firstVisible-firstBrake).toFixed(2)+' 秒。';
  txt(sub,39,1020,24,mist,500);
  rect(891,926,1,105,line);
  txt('首次制动',940,955,22,mist);
  txt('提前 '+lead.toFixed(2)+' s',938,1018,36,mint);
  for(const [name,tau,c,j] of [['预判遮挡',firstBrake,mint,0],['看到再刹',baseline.stats.firstBrake,amber,1]]){
   const y=955+j*61;
   txt(name,1251,y,24,c,500);
   rect(1379,y-16,346,9,line,4);
   rect(1379,y-16,346*tau/2.6,9,c,4);
   dot(1379+346*tau/2.6,y-12,c,8);
   txt(tau.toFixed(2)+' s',1861,y,27,c,600,'right');
  }
 }
 window.renderFrame=n=>{
  // 1x until t=1.5, half speed through the reveal, then 1x on departure.
  const i=Math.min(frames.length-1,n<45?n*2:n<225?n+45:270+2*(n-225));
  const f=frames[i],angle=f.t<1.12||f.t>=4.47?'street':'eye';
  const shot=sceneAt(net,f);
  view.blindPreview(camera,shot,angle);
  rect(0,0,1920,1080,bg);
  g.save();g.transform(1,0,-.3,1,45,40);
  for(let j=0;j<3;j++)rect(j*13,0,8,28,j===2?mint:ink);g.restore();
  txt('R O A D L A B',99,65,27);
  rect(327,39,1,31,line);txt('盲区横穿',363,66,32);txt('城市道路   /   行人',547,65,24,mist,500);
  txt('2025 款领克 03     ·     50 km/h     ·     仿真回放',1880,65,25,mist,500,'right');
  overlay(f,angle);side(f);bar(f);
  rect(30,899,1860,3,line);rect(30,899,1860*f.t/elapsed,3,mint);
  return output.toDataURL('image/jpeg',.964).split(',')[1];
 };
 return {stats,baseline:baseline.stats.firstBrake,count:225+Math.ceil((frames.length-1-270)/2)+1};
}"""

def render(preview):
    OUT.mkdir(parents=True,exist_ok=True)
    dest=OUT/'crossing.mp4'
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        page=browser.new_page(viewport={'width':1920,'height':1080},service_workers='block')
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        page.on('console',lambda msg:errors.append(msg.text[:240]) if msg.type=='error' else None)
        page.route('**/*',route)
        page.goto(ORIGIN)
        meta=page.evaluate(SCENE)
        print(meta,flush=True)
        def frame(i):
            data=b64decode(page.evaluate('i=>renderFrame(i)',i))
            if errors:
                raise RuntimeError(errors)
            return data
        if preview:
            dest.with_suffix('.jpg').write_bytes(frame(165))
        else:
            cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe',
                 '-framerate',str(FPS),'-vcodec','mjpeg','-i','-','-an','-c:v','libx264',
                 '-preset','veryfast','-crf','16','-maxrate','24M','-bufsize','24M',
                 '-pix_fmt','yuv420p','-movflags','+faststart',str(dest)]
            start=monotonic()
            with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
                for i in range(meta['count']):
                    data=frame(i)
                    proc.stdin.write(data)
                    if i==165:dest.with_suffix('.jpg').write_bytes(data)
                    if i%60==0:print(i,round(monotonic()-start,2),flush=True)
                proc.stdin.close()
            if proc.returncode:raise RuntimeError('Encoding failed')
            print(dest,dest.stat().st_size,flush=True)
        browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview',action='store_true')
    render(**vars(parser.parse_args()))

