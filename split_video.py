"""Three synchronized passes through the same simulated lateral manoeuvre."""
from base64 import b64decode
from pathlib import Path
from subprocess import Popen, PIPE
import sys

from playwright.sync_api import sync_playwright
from soundscape_video import ORIGIN, route

OUT = Path(__file__).resolve().parent/'build'/'split'
SCENE = r"""async () => {
 const {runSplit,splitHz}=await import('/drive_split.js');
 const {splitMap}=await import('/drive_split_map.js');
 const out=document.querySelector('#stage');
 out.width=1920;out.height=1080;
 const g=out.getContext('2d'),white='#eff6ff',muted='#a2bacb',mint='#71f6d5',blue='#64cdff',amber='#ffba7c';
 const states=['保持速度','见并线加速','抢位后自动制动'];
 const runs=[{right:'steady'},{right:'contest'},{right:'contest',assist:'early'}].map((config,j)=>{
  const r=runSplit({lag:5.5,...config}),c=document.createElement('canvas');
  c.style.cssText='position:fixed;left:0;top:0;width:602px;height:620px;visibility:hidden';
  document.body.append(c);
  return {r,c,color:[blue,amber,mint][j]};
 });
 const event=(j,name)=>runs[j].r.events.find(e=>e.kind===name).frame;
 const turn=event(0,'decision'),press=event(1,'right-contest'),brake=event(2,'aeb'),impact=event(1,'contact');
 function rect(x,y,w,h,col,r=0){g.fillStyle=col;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()}
 function txt(t,x,y,size,col=white,weight=600,align='left'){
  g.font=weight+' '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';g.fillStyle=col;
  g.textBaseline='middle';g.textAlign=align;g.fillText(t,x,y);
 }
 const seconds=i=>(i/splitHz).toFixed(2)+' s';
 window.frame=n=>{
  const step=Math.min(runs[0].r.frames.length-1,Math.round(n<135?n*2:n<275?270+(n-135):410+(n-275)*2));
  const slo=n>=135&&n<275;
  rect(0,0,1920,1080,'#08141f');
  txt('R O A D L A B',34,49,31,mint,700);
  rect(275,28,2,42,'#325063');
  txt('绿带分流   /   同一次右并，三种邻车反应',310,49,34);
  txt('领克 03    ·    2025 款      /      '+(slo?'0.5×':'1×')+'      /      '+seconds(step),1884,49,26,muted,500,'right');
  for(const [j,{r,c,color}] of runs.entries()){
   const i=Math.min(step,r.frames.length-1),f=r.frames[i],x=35+j*624;
   splitMap(c,r,i);
   rect(x,100,602,765,'#112634',16);
   rect(x+22,120,6,30,color,3);
   txt(states[j],x+45,134,27);
   const status=f.hit?'接触定格':i===r.frames.length-1?'未接触':j===2&&i>=brake?'制动已触发':j&&i>=press?'蓝车加速':i>=turn?'向右并线':'第 4 道直行';
   txt(status,x+581,134,23,color,600,'right');
   g.drawImage(c,x,169,602,620);
   txt('蓝车',x+22,825,22,muted,500);
   txt((f.blue.v*3.6).toFixed(1),x+92,824,36,color);
   txt('km/h',x+190,827,20,muted);
   txt(f.hit?'橙车右后 · 蓝车左前':'蓝车落后 '+(f.blue.z-f.ego.z).toFixed(2)+' m',x+580,826,24,white,550,'right');
  }
  rect(35,898,1850,3,'#294354');rect(35,898,1850*step/(runs[0].r.frames.length-1),3,mint);
  const line=step<event(0,'left-close')?'从路口向前约 100 米，第 4 道变为绿化带':step<turn?'左侧黄车开始加速，并入主路的空间受限':step<press?'三辆橙车同时开始向右并线':
   step<brake?'中、右两组蓝车观察到横移，开始加速':step<impact?'右侧实验中的蓝车触发模拟自动制动':'中间一组发生剐蹭，另外两组在本次推演中错开';
  txt(line,37,957,35);
  txt('按草图推演    /    两车起步时纵向中心相距 5.5 米    /    蓝车制动为模拟假设',39,1028,22,muted,500);
  for(const [j,[title,k,color]] of [['开始右并',turn,blue],['蓝车加速',press,amber],['自动制动',brake,mint],['发生接触',impact,amber]].entries()){
   const x=1090+j*201;
   rect(x,943,2,97,'#2d4655');
   txt(title,x+22,958,22,muted,500);
   txt(step>=k?seconds(k):'—',x+22,1017,31,step>=k?color:muted);
  }
  return out.toDataURL('image/jpeg',.96).split(',')[1];
 };
}"""


def render(preview):
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        p = b.new_page(viewport={'width':1920,'height':1080},service_workers='block')
        p.route('**/*',route)
        p.goto(ORIGIN)
        p.evaluate(SCENE)
        def frame(i):
            return b64decode(p.evaluate('i=>frame(i)',i))
        (OUT/'compare.jpg').write_bytes(frame(250))
        if not preview:
            cmd = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','30',
                   '-vcodec','mjpeg','-i','-','-an','-c:v','libx264','-preset','veryfast','-crf','16',
                   '-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/'split.mp4')]
            with Popen(cmd,stdin=PIPE) as ff:
                for i in range(367):
                    ff.stdin.write(frame(i))
                ff.stdin.close()
            if ff.returncode:
                raise RuntimeError('Video encode failed')
        b.close()


if __name__ == '__main__':
    render('--preview' in sys.argv)
