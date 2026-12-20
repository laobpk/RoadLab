"""Render the same suspension maneuvers in parallel, using RoadLab's studio."""
import base64
import subprocess
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL

SCENE = """async () => {
 const {studio}=await import('/drive_chassis.js');
 const {runBench,maneuvers,setups}=await import('/drive_dynamics.js');
 const c=document.createElement('canvas');c.width=1600;c.height=900;
 const g=c.getContext('2d'),cols=['#ffbf73','#9ab6ff'];
 const cars=['tour','sport'].map(key=>{
  const cv=document.createElement('canvas');cv.width=736;cv.height=370;
  document.body.append(cv);
  return {key,cv,scene:studio(cv,()=>{})};
 });
 function box(x,y,w,h,fill,r=0){
  g.fillStyle=fill;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()
 }
 function label(t,x,y,n=24,color='#edf6ff',align='left',font='Microsoft YaHei'){
  g.textAlign=align;g.fillStyle=color;g.font='bold '+n+'px '+font;g.fillText(t,x,y);
 }
 const eventNames={brake:'起步急刹',weave:'连续变向',left:'左轮过坎'};
 const desc={brake:'全油门 4.6 秒，随后全力制动',weave:'以 64.8 km/h 入场，连续两次左右变向',left:'36 km/h 通过 34 mm 左侧凸起，四分之一倍速'};
 let last;
 window.render=([event,i])=>{
  const ix=Object.keys(eventNames).indexOf(event);
  box(0,0,1600,900,'#07121e');
  label('ROADLAB   /   DYNAMICS   1.3',45,56,25,'#66efd1','left','Consolas');
  label('0'+(ix+1)+'     '+eventNames[event],45,122,44);
  label(desc[event],433,119,25,'#bdd0dc');
  label((i/60).toFixed(2)+' s',1550,118,35,'#effaff','right','Consolas');
  const major=event==='brake'?'俯仰':event==='weave'?'侧倾':'垂向加速度';
  cars.forEach(({key,cv,scene},j)=>{
   if(last!==event){
    cars[j].run=runBench(event,key);scene.focus(event);
   }
   const {frames}=cars[j].run,f=frames[i],x=44+j*776;
   g.save();g.translate(x,155);
   const fill=g.createRadialGradient(357,221,40,357,215,510);
   fill.addColorStop(0,'#3a5767');fill.addColorStop(1,'#122437');
   box(0,0,736,495,fill,18);
   scene.draw(f,event);g.drawImage(cv,0,63);
   box(0,420,736,84,'#101f30',13);
   label(setups[key].name+'悬架',24,45,25,cols[j]);
   label((f.v*3.6).toFixed(1)+' km/h',713,45,25,'#eaf5ff','right','Consolas');
   const signal=event==='left'?f.vertical/9.81:(event==='weave'?f.roll:f.pitch)*180/Math.PI;
   label(major,25,472,22,'#a9becd');
   label(signal.toFixed(2)+(event==='left'?' g':'°'),252,474,33,cols[j],'right','Consolas');
   const a=event==='weave'?[0,2,1,3]:[0,1,2,3];
   const titles=event==='weave'?['左侧','右侧']:['前轴','后轴'];
   for(let k=0;k<2;k++){
    const weight=(f.wheelLoad[a[k*2]]+f.wheelLoad[a[k*2+1]])/1000;
    label(titles[k],319,449+34*k,17,'#c2d5e4');
    box(373,438+34*k,206,9,'#293c50',4);box(373,438+34*k,Math.min(206,weight*16),9,cols[j],4);
    label(weight.toFixed(2)+' kN',713,450+34*k,22,'#d3e3ed','right','Consolas');
   }
   g.restore();
  });
  last=event;
  const N=cars[0].run.frames.length-1;
  box(44,687,1512,167,'#0e1c2b',12);
  const y=f=>770-(event==='left'?f.vertical/9.81*420:(event==='weave'?f.roll:f.pitch)*180/Math.PI*17);
  for(let n=0;n<=N;n+=60)box(65+1470*n/N,700,1,138,'#233447');
  box(65,770,1470,1,'#45586a');
  cars.forEach(({run},j)=>{
    g.beginPath();
    run.frames.forEach((v,n)=>g.lineTo(65+1470*n/N,y(v)));
    g.lineWidth=3;g.strokeStyle=cols[j];g.stroke();
  });
  box(64+1470*i/N,698,3,143,'#ffffff');
  cars.forEach(({run},j)=>{
   g.beginPath();g.arc(65+1470*i/N,y(run.frames[i]),7,0,2*Math.PI);
   g.fillStyle=cols[j];g.fill();
  });
  return c.toDataURL('image/jpeg',.96).split(',')[1];
 };
}"""

def render():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",args=["--enable-unsafe-swiftshader"])
        page=browser.new_page(viewport=dict(width=1600,height=900))
        page.goto(URL+"/rig.json")
        page.evaluate(SCENE)
        target=ROOT/"build/roadlab-dynamics.mp4"
        cmd=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","image2pipe","-framerate","30",
             "-vcodec","mjpeg","-i","-","-c:v","libx264","-pix_fmt","yuv420p","-preset","fast",
             "-crf","17","-movflags","+faststart",str(target)]
        with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
            for event,start,stop,step in [("brake",0,540,2),("weave",0,420,2),("left",24,126,.5)]:
                print(event,flush=True)
                for n in range(int((stop-start)/step)):
                    i=int(start+n*step)
                    frame=base64.b64decode(page.evaluate("a=>render(a)",[event,i]))
                    if i==90:
                        (ROOT/("build/dynamics-"+event+".jpg")).write_bytes(frame)
                    proc.stdin.write(frame)
            proc.stdin.close()
        browser.close()
        if proc.returncode:
            raise RuntimeError("Video encoding failed")

if __name__=="__main__":
    render()

