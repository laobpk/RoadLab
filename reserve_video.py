"""Render the two greenbelt approaches at the same simulation time, offline."""
from base64 import b64decode
from pathlib import Path
from subprocess import PIPE, Popen
import sys

from playwright.sync_api import sync_playwright
from soundscape_video import ORIGIN, route

OUT = Path(__file__).resolve().parent / 'build' / 'reserve'
FPS = 30
SCENE = r"""async fps => {
 const {runSplit,splitHz}=await import('/drive_split.js');
 const {splitMap}=await import('/drive_split_map.js');
 const stage=document.querySelector('#stage');
 stage.width=1920;stage.height=1080;
 const g=stage.getContext('2d',{alpha:false});
 const snow='#eff7ff',mist='#a9c0cf',mint='#6ef6d5',amber='#ffc47c',coral='#ff9381';
 const views=['check','reserve'].map((policy,j)=>{
  const r=runSplit({room:16},policy),canvas=document.createElement('canvas');
  canvas.style.cssText='position:fixed;visibility:hidden;width:506px;height:536px;left:0;top:0';
  document.body.append(canvas);
  return {r,canvas,tint:j?mint:amber,start:r.frames[r.decision].room,end:r.frames.at(-1)};
 });
 const [late,early]=views;
 if(late.r.hit?.id!=='median'||early.r.hit||early.end.ego.v>.01||early.end.room<=0||
    early.r.decision>=late.r.decision)throw Error('Unexpected greenbelt comparison');
 const close=late.r.events.find(e=>e.kind==='left-close').frame;
 const hit=late.end.i,finish=Math.max(hit,early.end.i);
 // Half speed only from just before the first check through left contact.
 const slow=Math.max(0,early.r.decision-15);
 const duration=(finish+hit-slow)/splitHz;
 const frozen=Math.ceil(duration*fps);
 const along=(r,i)=>Math.min(i,r.frames.length-1);
 const km=f=>(f.ego.v*3.6).toFixed(1);
 const time=i=>(i/splitHz).toFixed(2)+' s';
 const labels=[[close,'黄车加速',snow],[early.r.decision,'右图复核',mint],
               [late.r.decision,'左图复核',amber],[hit,'左图接触',coral]];
 function box(x,y,w,h,tint,r=0){
  g.fillStyle=tint;
  if(!r){g.fillRect(x,y,w,h);return}
  g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
 }
 function text(t,x,y,size,color=snow,weight=600,align='left'){
  g.font=weight+' '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  g.textBaseline='middle';g.textAlign=align;g.fillStyle=color;g.fillText(t,x,y);
 }
 function dot(x,y,r,col){
  g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=col;g.fill();
 }
 function measure(x,y,name,value,unit,tint){
  text(name,x,y,23,mist,500);
  text(value,x-1,y+54,52,tint,650);
  if(value!=='—')text(unit,x+g.measureText(value).width+12,y+63,23,mist,500);
 }
 // Both traces have the same axes. They grow from logged samples up to
 // the visible instant. The left trace ends at contact, with no extrapolation.
 function trace(view,i,x,y){
  const {r,tint}=view,f=r.frames[i],w=235,h=81;
  const X=k=>x+k/finish*w,Y=v=>y+h-v*3.6*h/50;
  text('车速变化',x,y-29,21,mist,500);
  text(time(i),x+w,y-29,21,mist,500,'right');
  for(const b of [0,.5,1])box(x,y+b*h,w,1,'#405667');
  g.beginPath();g.moveTo(x,Y(r.frames[0].ego.v));
  for(let j=1;j<=i;j++)g.lineTo(X(j),Y(r.frames[j].ego.v));
  g.strokeStyle=tint;g.lineWidth=3.5;g.stroke();
  g.lineTo(X(i),y+h);g.lineTo(x,y+h);g.closePath();
  const wash=g.createLinearGradient(0,y,0,y+h);
  wash.addColorStop(0,tint+'38');wash.addColorStop(1,tint+'05');
  g.fillStyle=wash;g.fill();
  if(i>=r.decision)box(X(r.decision),y,2,h,tint+'85');
  dot(X(i),Y(f.ego.v),5,f.hit?coral:tint);
 }
 function panel(view,j,step){
  const {r,canvas,tint,start}=view,x=36+j*936,i=along(r,step),f=r.frames[i];
  const state=f.hit?'触及绿带 · 定格':f.ego.v<.01?'原道停稳':
   f.action==='observe'?'边减速边观察':f.action==='brake'?'原道制动':'保持车速';
  const accent=f.hit?coral:tint;
  box(x,100,912,725,'#102331',18);
  box(x+22,120,6,36,tint,3);
  text(j?'按车速提前复核':'剩 16 米才复核',x+46,137,32);
  text(state,x+885,137,27,accent,600,'right');
  splitMap(canvas,r,i);
  g.save();g.beginPath();g.roundRect(x,176,612,649,[0,0,0,18]);g.clip();
  g.drawImage(canvas,x,176,612,649);g.restore();
  const a=x+644;
  box(a,176,235,1,'#324957');
  measure(a,216,f.hit?'接触时车速':'当前车速',km(f),'km/h',snow);
  box(a,330,235,1,'#304452');
  measure(a,366,'车头距绿带',Math.max(0,f.room).toFixed(1),'m',accent);
  box(a,481,235,1,'#304452');
  measure(a,517,'开始复核时的距离',i<r.decision?'—':start.toFixed(1),'m',tint);
  box(a,632,235,1,'#304452');
  trace(view,i,a,704);
 }
 function timeline(step){
  const loc=i=>44+1832*i/finish;
  box(44,864,1832,4,'#324758');
  box(44,864,loc(step)-44,4,'#b8d1df');
  for(const [i,label,col] of labels){
   const tint=step>=i?col:'#8199ab';
   dot(loc(i),866,11,'#08131f');dot(loc(i),866,6,tint);
   text(label,loc(i),903,22,tint,550,'center');
  }
  dot(loc(step),866,9,snow);
  text('路口出口',44,903,22,mist,500);
  text('结束',1876,903,22,mist,500,'right');
 }
 const delta=Math.round(early.start-late.start);
 function caption(step){
  if(step<close)return '路口出口往前约 100 米，第 4 车道变为绿化带';
  if(step<early.r.decision)return '左侧黄车开始加速，辅路蓝车仍在橙车右后方';
  if(step<late.r.decision)return '右图在平稳线开始减速，同时用 '+((early.r.assessed-early.r.decision)/splitHz).toFixed(2)+' 秒观察两侧';
  if(step<hit)return '左图到 16 米才开始复核，车头已经越过强刹线';
  if(step<finish)return '左图触及绿带，右图仍在原车道减速';
  return '右图提前约 '+delta+' 米复核，最终停在绿带前 '+early.end.room.toFixed(1)+' 米';
 }
 window.frame=n=>{
  const raw=n/fps*splitHz,step=Math.min(finish,Math.round(raw<=slow?raw:
    raw<=2*hit-slow?slow+(raw-slow)/2:raw-(hit-slow)));
  const pace=step>=finish?'定格':step>=slow&&step<hit?'0.5×':'1×';
  box(0,0,1920,1080,'#08131f');
  text('R O A D L A B',36,49,31,mint,700);
  box(278,28,2,44,'#334d5f');
  text('绿带分流   /   提前留出停车距离',314,50,36);
  text('2025 款领克 03      /      '+pace+'      /      '+time(step),1884,51,25,mist,500,'right');
  views.forEach((view,j)=>panel(view,j,step));
  timeline(step);
  text(caption(step),39,967,38);
  text('按草图模拟    /    车速、间距与邻车行为均为假设    /    60 Hz 同步推演',40,1034,23,mist,500);
  box(1396,945,2,107,'#324758');
  text('起始车速',1426,964,23,mist,500);
  text(km(late.r.frames[0])+' km/h',1426,1026,32);
  box(1636,945,2,107,'#324758');
  text('提前复核',1666,964,23,mist,500);
  text(step<early.r.decision?'—':((late.r.decision-early.r.decision)/splitHz).toFixed(1)+' s',1666,1026,32,mint);
  return stage.toDataURL('image/jpeg',.965).split(',')[1];
 };
 return {frozen,labels,starts:views.map(v=>v.start),ends:views.map(v=>[v.r.result,v.end.room])};
}"""


def render(preview):
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        page = browser.new_page(viewport={'width': 1920, 'height': 1080},
                                device_scale_factor=2, service_workers='block')
        page.route('**/*', route)
        page.goto(ORIGIN)
        info = page.evaluate(SCENE, FPS)
        print(info, flush=True)

        def frame(n):
            return b64decode(page.evaluate('n=>frame(n)', n))

        final = frame(info['frozen'])
        (OUT / 'compare.jpg').write_bytes(final)
        if not preview:
            command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
                       '-f', 'image2pipe', '-framerate', str(FPS), '-vcodec', 'mjpeg', '-i', '-',
                       '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16',
                       '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(OUT / 'compare.mp4')]
            with Popen(command, stdin=PIPE) as ff:
                for i in range(info['frozen']):
                    ff.stdin.write(frame(i))
                for _ in range(round(FPS * 2.2)):
                    ff.stdin.write(final)
                ff.stdin.close()
            if ff.returncode:
                raise RuntimeError('Video encode failed')
        browser.close()


if __name__ == '__main__':
    render('--preview' in sys.argv)
