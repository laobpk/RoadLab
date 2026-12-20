"""Render a deterministic montage from the live WebGL world and 60 Hz controller."""
import base64,subprocess
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL
out=ROOT/'build/roadlab-bay.mp4'

def main():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport=dict(width=1280,height=720))
        page.goto(URL+'/drive.html',wait_until='commit')
        page.goto(URL+'/rig.json')
        page.evaluate("""async ()=>{
          document.body.innerHTML='<canvas id="render" width="1280" height="720" style="width:1280px;height:720px"></canvas>';
          const {makeNet}=await import('/drive_net.js'),{RoadTrip}=await import('/drive_sim.js'),{createView}=await import('/drive_view.js');
          const raw=document.querySelector('#render'),n=makeNet(),view=createView(raw,n);
          let d,step;
          const output=document.createElement('canvas');output.width=1280;output.height=720;
          const g=output.getContext('2d');
          window.begin=(goal,mood,mode)=>{
            d=new RoadTrip(n,goal);view.traffic.reset();view.weather(mood);view.camera(mode);step=0;
          };
          window.snap=(time,caption)=>{
            for(;step<time;step++){view.traffic.update(1/60,d.time,d.car);d.tick(1/60,view.traffic.actors)}
            view.draw(d,0,false,true);g.drawImage(raw,0,0);
            const tint=g.createLinearGradient(0,528,0,720);tint.addColorStop(0,'#08132400');tint.addColorStop(1,'#061223ef');
            g.fillStyle=tint;g.fillRect(0,528,1280,192);
            g.fillStyle='#061524dc';g.beginPath();g.roundRect(38,33,295,44,9);g.fill();
            g.fillStyle='#72ffdb';g.font='700 20px Segoe UI';g.fillText('ROADLAB   /   BAY DISTRICT',55,62);
            g.fillStyle='#65f1ca';g.font='bold 19px Microsoft YaHei';g.fillText('智驾仿真     /     '+d.action,45,612);
            g.fillStyle='white';g.font='bold 37px Microsoft YaHei';g.fillText(caption,44,668);
            g.font='italic bold 62px Arial';g.textAlign='right';g.fillText(Math.round(d.car.v*3.6),1150,665);g.textAlign='left';
            g.font='20px Arial';g.fillText('km/h',1165,664);
            return output.toDataURL('image/jpeg',.93).split(',')[1];
          }
        }""")
        cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','20','-vcodec','mjpeg','-i','-',
            '-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',str(out)]
        clips=[
            (23,'sunset','chase',1,7,'东港码头   /   导航变道'),
            (23,'day','driver',8,4,'驾驶位   /   接近路口'),
            (23,'day','air',31,5,'俯视   /   路口转向'),
            (8,'rain','chase',10,4,'云溪公园   /   雨中行驶'),
            (5,'night','chase',57,4,'白帆湾   /   城市夜行')]
        with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
            for goal,mood,mode,at,seconds,caption in clips:
                print(caption,flush=True)
                page.evaluate('p=>begin(...p)',[goal,mood,mode])
                for i in range(seconds*20):
                    jpg=page.evaluate('p=>snap(...p)',[at*60+3*i,caption])
                    proc.stdin.write(base64.b64decode(jpg))
        if proc.returncode:raise RuntimeError('video encoding failed')
        browser.close()
    print(out)
if __name__=='__main__':main()

