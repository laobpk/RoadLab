"""Generate the six local route covers and a short film from the 60 Hz simulator."""
import base64
import subprocess
import sys
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL


def render(film):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport=dict(width=1280, height=720))
        page.set_default_timeout(60000)
        page.on('pageerror', lambda exc: print(str(exc)[:200],flush=True))
        page.goto(URL + '/rig.json')
        page.evaluate("""async ()=>{
          document.body.innerHTML='<canvas id="view" width="1280" height="720" style="width:1280px;height:720px"></canvas>';
          const {makeNet}=await import('/drive_net.js'),{RoadTrip}=await import('/drive_sim.js'),{createView}=await import('/drive_view.js');
          const raw=document.getElementById('view'),net=makeNet(),view=createView(raw,net);
          let t,mode,cabin;
          const capture=document.createElement('canvas'),g=capture.getContext('2d');
          const step=()=>{view.traffic.update(1/60,t.time,t.car);t.tick(1/60,view.traffic.actors)};
          window.begin=([key,roadS,mood,camera])=>{
            t=new RoadTrip(net,23,key);mode=key;cabin=camera==='cabin';view.traffic.reset();
            view.weather(mood);view.camera(camera);t.weather=mood;t.wet=mood==='rain'||mood==='wetnight';
            while((key==='city'?t.time<roadS:(roadS-t.car.roadS)*t.car.dir>0)&&!t.arrived&&t.time<710)step();
          };
          window.shot=([name,cover,first])=>{
            if(!first)for(let j=0;j<3;j++)step();
            view.draw(t,first?0:.05,false,!cover&&mode!=='reverse');
            capture.width=cover?680:1280;capture.height=cover?310:720;
            if(cover)g.drawImage(raw,0,60,1280,584,0,0,680,310);
            else{
             g.drawImage(raw,0,0);
             if(cabin){
              g.fillStyle='#071925cf';g.beginPath();g.roundRect(32,30,371,58,9);g.fill();
              g.fillStyle='#90fee0';g.font='bold 24px Microsoft YaHei';g.fillText(name,52,68);
              return capture.toDataURL('image/jpeg',.94).split(',')[1];
             }
             const tint=g.createLinearGradient(0,520,0,720);tint.addColorStop(0,'#04101d00');tint.addColorStop(1,'#061223ed');
             g.fillStyle=tint;g.fillRect(0,520,1280,200);
             g.fillStyle='#071925db';g.beginPath();g.roundRect(34,30,265,44,9);g.fill();
             g.fillStyle='#79fddb';g.font='700 20px Segoe UI';g.fillText('ROADLAB    /    1.2    ALPINE',49,60);
             g.fillStyle='#65f1ca';g.font='bold 19px Microsoft YaHei';g.fillText('智驾   /   '+t.action+'     ·     海拔 '+Math.round(t.car.y)+' m',45,612);
             g.fillStyle='#ffffff';g.font='bold 37px Microsoft YaHei';g.fillText(name,44,668);
             g.font='italic bold 62px Arial';g.textAlign='right';g.fillText(Math.round(t.car.v*3.6),1140,665);
             g.textAlign='left';g.font='20px Arial';g.fillText('km/h',1151,664);
            }
            return capture.toDataURL('image/jpeg',cover?.89:.94).split(',')[1];
          }
        }""")
        covers=ROOT/'web/trips'
        covers.mkdir(parents=True,exist_ok=True)
        def shot(caption,cover,first):
            return base64.b64decode(page.evaluate('p=>shot(p)', [caption,cover,first]))
        if not film:
            for key,at,weather,camera in [
                    ('city',4,'sunset','chase'),('mountain',230,'day','chase'),
                    ('loop',3573,'sunset','chase'),('highway',5270,'day','chase'),
                    ('bridge',8035,'sunset','chase'),('reverse',8650,'night','chase')]:
                page.evaluate('p=>begin(p)', [key,at,weather,camera])
                (covers/(key+'.jpg')).write_bytes(shot('',True,True))
                print(key,flush=True)
        else:
            clips=[
                ('mountain',192,'sunset','chase',4,'松岚山道   /   上山'),
                ('mountain',1260,'day','cabin',4,'连续弯道   /   驾驶位'),
                ('loop',3530,'day','chase',4,'云顶垭口   /   海拔 148 米'),
                ('highway',4937,'day','chase',6,'环湾高速   /   汇入主线'),
                ('highway',5360,'day','air',4,'S7   /   向内侧变道'),
                ('bridge',7965,'sunset','chase',6,'望海大桥   /   日落'),
                ('reverse',8660,'night','cabin',5,'反向穿越   /   跨海夜行')]
            video=ROOT/'build/roadlab-alpine.mp4'
            cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','20',
                 '-vcodec','mjpeg','-i','-','-c:v','libx264','-crf','18','-preset','fast','-pix_fmt',
                 'yuv420p','-movflags','+faststart',str(video)]
            with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
                for key,at,weather,camera,seconds,caption in clips:
                    print(caption,flush=True)
                    page.evaluate('p=>begin(p)', [key,at,weather,camera])
                    for i in range(seconds*20):
                        proc.stdin.write(shot(caption,False,i==0))
            if proc.returncode:
                raise RuntimeError('ffmpeg failed')
        browser.close()


if __name__=='__main__':
    render('--film' in sys.argv)

