"""Render the two live street worlds at the same simulation time. No real camera data."""
from base64 import b64decode
from pathlib import Path
from subprocess import Popen, PIPE
import sys

from playwright.sync_api import sync_playwright
from soundscape_video import ORIGIN, route

OUT = Path(__file__).resolve().parent/'build'/'sight'
SCENE = r"""async () => {
 const {makeNet}=await import('/drive_net.js');
 const {selectChassis}=await import('/drive_dynamics.js');
 const {RoadTrip}=await import('/drive_sim.js');
 const {createView}=await import('/drive_view.js');
 selectChassis('2025');
 const net=makeNet(),W=914,H=562,ink='#ecf3fa',muted='#99b2c5',mint='#70f1cd',amber='#ffbd75';
 function canvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  c.style.cssText='width:'+w+'px;height:'+h+'px;display:block';
  document.body.append(c);return c;
 }
 const out=canvas(1920,1080),g=out.getContext('2d',{alpha:false});
 const worlds=['truck','ped'].map(kind=>{
  const c=canvas(W,H),view=createView(c,net),trip=new RoadTrip(net,23,'sight');
  view.traffic.reset(1,'sight',kind);
  trip.weather='sunset';view.weather(trip.weather);
  return {c,view,trip,kind};
 });
 function box(x,y,w,h,color,r=0){
  g.fillStyle=color;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
 }
 function text(s,x,y,size=24,color=ink,weight=600,align='left'){
  g.fillStyle=color;g.font=weight+' '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  g.textAlign=align;g.fillText(s,x,y);
 }
 let step=0,detected=null,lift=null,brake=null,clear=null;
 const crossing=worlds[1].trip,base=worlds[0].trip;
 function advance(){
  for(const {view,trip} of worlds){
   const a=view.traffic;
   a.update(1/60,trip.time,trip.car);trip.tick(1/60,a.actors);
   if(trip.contacts)throw Error('Unexpected contact');
  }
  step++;
  if(crossing.sight?.subject)detected??=crossing.time;
  if(crossing.approach?.lift!=null)lift??=crossing.time;
  if(crossing.approach?.brake!=null)brake??=crossing.time;
  if(detected&&!crossing.sight?.subject)clear??=crossing.time;
  if(!detected&&['x','z','v','braking','throttle','steer'].some(k=>base.car[k]!==crossing.car[k]))throw Error('Hidden target leaked');
 }
 window.frame=index=>{
  while(step<240+2*index)advance();
  const t=step/60;
  box(0,0,1920,1080,'#08121d');
  g.save();g.transform(1,0,-.33,1,42,40);
  for(let j=0;j<3;j++)box(13*j,0,8,26,j===2?mint:ink);g.restore();
  text('R O A D L A B',98,64,25);
  box(312,40,1,29,'#345163');
  text('星港大道  /  盲区备刹',345,66,32);
  text('2025 款 03    ·    同步仿真    /    '+t.toFixed(2)+' s',1882,64,25,muted,500,'right');
  worlds.forEach(({c,view,trip},k)=>{
   const x=36+k*934,car=trip.car,zone=trip.sight,color=k?amber:mint;
   const angle=t<8.6||t>13.8?'chase':'air';
   view.camera(angle);view.draw(trip,1/30,false,false);
   g.save();g.beginPath();g.roundRect(x,99,W,H,17);g.clip();
   g.drawImage(c,x,99);
   const shade=g.createLinearGradient(0,99,0,235);
   shade.addColorStop(0,'#06111ed4');shade.addColorStop(1,'#06111e00');
   box(x,99,W,136,shade);g.restore();
   box(x+24,129,6,28,color,2);
   text(k?'右侧货车  ·  行人横穿':'右侧货车  ·  无人横穿',x+45,154,29);
   const status=zone?.mid&&zone.room>0?zone.label:trip.approach?.through?'已过线':'接近斑马线';
   text(status,x+W-26,154,27,color,600,'right');
   box(x,676,W,119,'#102231',15);
   text((car.v*3.6).toFixed(1),x+26,752,52);
   text('km/h',x+149,751,22,muted,500);
   for(const [i,name,v,bar] of [[0,'油门',car.throttle,mint],[1,'制动',car.braking,amber]]){
    const y=714+i*44;
    text(name,x+260,y+8,21,muted);
    box(x+326,y-6,224,10,'#293f50',4);
    if(v>0)box(x+326,y-6,224*v,10,bar,4);
    text(Math.round(v*100)+'%',x+622,y+6,21,bar,600,'right');
   }
   const point=trip.approach;
   text(point?.through?'过线速度':'车头距斑马线',x+W-28,720,20,muted,500,'right');
   const m=zone?.room??(121.075-30-trip.meters-car.length*.5-car.centerForward);
   text(point?.through?point.through.toFixed(1)+' km/h':Math.max(0,m).toFixed(1)+' m',x+W-28,765,34,color,600,'right');
  });
  box(36,825,1848,3,'#294151');box(36,825,1848*(t-4)/12.5,3,mint);
  const head=!lift?'同一路段，同一处遮挡':!brake?'先松油，准备制动':!detected?'还没看见人，两车已经一起减速':!clear?'右车识别到行人，继续减速让行':'确认通道后，低速通过';
  text(head,43,907,37);
  text(!detected?'两次驾驶的转向、油门、制动和车速保持一致。':'右车首次制动比识别到行人早 '+(detected-brake).toFixed(2)+' 秒。',44,963,25,muted,500);
  text('路网仿真    /    干地    /    标准风格    /    60 Hz 物理步进',44,1031,21,'#849eb3',500);
  const p=crossing.approach;
  for(const [i,label,v,color] of [[0,'首次松油',p?.lift,mint],[1,'首次制动',p?.brake,amber],[2,'发现行人',p?.detected,ink]]){
   const x=1030+i*289;
   box(x,878,2,128,'#263c4b');
   text(label,x+32,912,25,muted,500);
   text(v==null?'—':v.toFixed(1)+' m',x+32,985,43,color);
  }
  return out.toDataURL('image/jpeg',.97).split(',')[1];
 };
}"""


def render(preview):
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        p = b.new_page(viewport={'width': 1920, 'height': 1080}, service_workers='block')
        p.route('**/*', route)
        p.goto(ORIGIN)
        p.evaluate(SCENE)
        def frame(i):
            return b64decode(p.evaluate('i=>frame(i)', i))
        if preview:
            (OUT/'preview.jpg').write_bytes(frame(213))
        else:
            cmd = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','30',
                   '-vcodec','mjpeg','-i','-','-an','-c:v','libx264','-preset','veryfast','-crf','16',
                   '-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/'street.mp4')]
            with Popen(cmd, stdin=PIPE) as ff:
                for i in range(376):
                    data = frame(i)
                    ff.stdin.write(data)
                    if i==213:
                        (OUT/'preview.jpg').write_bytes(data)
                    if i%60==0:
                        print(i, flush=True)
                ff.stdin.close()
            if ff.returncode:
                raise RuntimeError('Video encode failed')
        b.close()


if __name__ == '__main__':
    render('--preview' in sys.argv)
