"""Render the real-time garage in a 20 s orbit. Requires a running RoadLab server."""
from base64 import b64decode
import subprocess
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL

SCENE = """async () => {
 const {showroom}=await import('/drive_garage.js');
 const {paints}=await import('/drive_vehicle.js');
 const {triangles}=await import('/drive_lk03_data.js');
 const {field}=await import('/drive_lk03_field.js');
 const w=1600,h=900;
 const cv=document.createElement('canvas'),screen=document.createElement('canvas');
 cv.width=screen.width=w;cv.height=screen.height=h;
 cv.style.width=w+'px';cv.style.height=h+'px';
 document.body.replaceChildren(cv);
 const studio=showroom(cv),g=screen.getContext('2d');
 await studio.init();
 function label(t,x,y,n,fill='#eaf4fa',align='left',font='Microsoft YaHei'){
  g.textAlign=align;g.fillStyle=fill;g.font='bold '+n+'px '+font;g.fillText(t,x,y);
 }
 const bg=g.createRadialGradient(805,397,4,800,470,902);
 bg.addColorStop(0,'#54748a');bg.addColorStop(.54,'#213549');bg.addColorStop(1,'#0c1523');
 const ruler=g.createLinearGradient(0,700,0,900);
 ruler.addColorStop(0,'#06101b00');ruler.addColorStop(1,'#071421f0');
 const mint='#76f0d2';
 window.render=i=>{
  const t=i/24,mode=t<3?1:t<6?2:0;
  const k=Math.max(0,(t-6)/14);
  const angle=mode?-.2-t*.125:-.95-2*Math.PI*(k-.6*Math.sin(2*Math.PI*k)/(2*Math.PI));
  const tilt=mode?.18:.19+.084*Math.sin(Math.PI*4*k);
  const paint=[0,2,5,1,4,3,0][Math.floor(k*7)];
  studio.draw(mode,angle,tilt,1.16,paint);
  g.fillStyle=bg;g.fillRect(0,0,w,h);g.drawImage(cv,0,0,w,h);
  g.fillStyle=ruler;g.fillRect(0,700,w,200);
  label('R O A D L A B    /    0 3',56,65,24,mint,'left','Consolas');
  label(['领克 03　宽体重建','原始风洞网格','原车模压力分布'][mode],54,132,46);
  label(['03    /    GARAGE','01    /    SURFACE','02    /    PRESSURE'][mode],1546,64,23,'#b6c8d5','right','Consolas');
  const stats=['车身  4.70 m        轴距  2.73 m        '+triangles.toLocaleString('en-US')+'  三角面',
   'OpenFOAM       '+field.faces.toLocaleString('en-US')+'  车身壁面',
   '正迎风  20 m/s      第 500 步       平均 Cd  '+field.Cd.toFixed(4)+'  (401–500)'];
  label(stats[mode],55,832,25);
  if(mode===2){
   const ramp=g.createLinearGradient(1230,0,1546,0);
   ['#2947ec','#14a3fb','#71edd2','#ffde60','#f9482f'].forEach((c,i)=>ramp.addColorStop(i/4,c));
   g.fillStyle=ramp;g.fillRect(1230,794,316,9);
   label('Cp    −1              0             +1',1546,837,20,'#ebf8ff','right','Consolas');
  }else if(!mode){
   label(paints[paint][0],1544,832,28,'#eefaff','right');
   paints.forEach((p,j)=>{
    g.beginPath();g.arc(1166+j*42,821,13,0,Math.PI*2);
    g.fillStyle='#'+p[1].toString(16).padStart(6,'0');g.fill();
    if(j===paint){g.lineWidth=3;g.strokeStyle='white';g.stroke()}
   });
  }
  g.fillStyle='#32475a';g.fillRect(56,865,1488,3);
  g.fillStyle=mint;g.fillRect(56,865,1488*(i+1)/480,3);
  return screen.toDataURL('image/jpeg',.95).split(',')[1];
 };
}"""

def render():
    out = ROOT/'build/lk03'
    target = out/'roadlab-03.mp4'
    cmd = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe',
           '-framerate','24','-vcodec','mjpeg','-i','-','-c:v','libx264','-pix_fmt',
           'yuv420p','-preset','fast','-crf','17','-movflags','+faststart',str(target)]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        page=browser.new_page(viewport=dict(width=1600,height=900))
        page.goto(URL+'/rig.json')
        page.evaluate(SCENE)
        with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
            for i in range(480):
                frame=b64decode(page.evaluate('i=>render(i)',i))
                if i in (30,112,160,275):
                    (out/f'orbit-{i}.jpg').write_bytes(frame)
                proc.stdin.write(frame)
            proc.stdin.close()
        browser.close()
    if proc.returncode:
        raise RuntimeError('Encoder failed')
    print(target,target.stat().st_size)

if __name__=='__main__':
    render()
