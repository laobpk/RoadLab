"""Two synchronized 03 drives with and without a pedestrian.

python -B -X utf8 cover_video.py [--preview]
"""
from base64 import b64decode
from pathlib import Path
from time import monotonic
import argparse
import subprocess

from playwright.sync_api import sync_playwright
from soundscape_video import ORIGIN, route

OUT = Path(__file__).resolve().parent / 'build' / 'blind'
FPS = 30

SCENE = r"""async ()=>{
 const {makeNet}=await import('/drive_net.js');
 const {simulateCrossing,sceneAt}=await import('/drive_blind.js');
 const {drawBlindMap}=await import('/drive_blind_map.js');
 const {selectChassis}=await import('/drive_dynamics.js');
 const {createView}=await import('/drive_view.js');
 selectChassis('2025');
 const net=makeNet(),config={speed:50,wet:false,delay:0,mode:'cautious'};
 const runs=['empty','ped'].map(kind=>simulateCrossing(net,{...config,kind}));
 const [free,ped]=runs,seen=ped.stats.firstVisible,confirmed=ped.stats.detected;
 if(free.stats.detected!==null||!seen||!confirmed)throw Error('Unexpected target');
 for(const run of runs){
  if(run.stats.contacts||run.stats.passed===null||!(run.stats.firstBrake<seen))throw Error('Unexpected outcome');
  if(!run.frames.some(f=>f.cover&&f.blind&&Number.isFinite(f.reserve)))throw Error('Missing brake readiness');
 }
 for(let i=0;i<ped.frames.length&&ped.frames[i].t<confirmed;i++){
  for(const key of ['t','s','v','gas','brake','blind','cover','reserve']){
   if(ped.frames[i][key]!==free.frames[i][key])throw Error('The hidden target influenced '+key+' at frame '+i);
  }
 }
 const sightTimes=runs.map(run=>run.frames.find(f=>f.t>seen&&f.blind===false&&f.room>0)?.t);
 if(sightTimes.some(t=>t==null))throw Error('Crosswalk entrance never in view');
 const open=Math.max(...sightTimes);
 const release=Math.max(...runs.map(run=>run.frames.find(f=>f.t>=open&&!f.checking)?.t));
 if(!Number.isFinite(release))throw Error('The blind approach did not release');
 const last=Math.min(...runs.map(r=>r.frames.length))-1;
 if(last<60*Math.max(...runs.map(r=>r.stats.passed)))throw Error('No common ending');
 const slow=Math.min(295,Math.round(60*(seen+2)));
 const count=slow+Math.ceil((last-slow)/2)+1;
 const poster=Math.round((seen+1.30)*60);
 const W=919,H=527,stage=document.getElementById('stage');
 function canvas(w,h,c=document.createElement('canvas')){
  c.width=w;c.height=h;c.style.cssText='width:'+w+'px;height:'+h+'px;display:block';
  document.body.append(c);return c;
 }
 const view=createView(canvas(W,H,stage),net),camera=canvas(W,H),map=canvas(385,209);
 const output=canvas(1920,1080),g=output.getContext('2d',{alpha:false});
 const ink='#f2f8ff',mist='#abc3d7',mint='#6bf5cb',amber='#ffcb79',blue='#9ecbff';
 const panel='#102333',bg='#08131d',line='#2b4356',faint='#1b3448';
 const baseY=110;
 function rect(x,y,w,h,color,r=0){
  if(w<=0||h<=0)return;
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
 function header(f,slowMotion){
  g.save();g.transform(1,0,-.3,1,45,40);
  for(let j=0;j<3;j++)rect(j*13,0,8,28,j===2?mint:ink);g.restore();
  txt('R O A D L A B',98,65,26);
  rect(317,38,1,31,line);txt('鬼探头',350,68,36);
  dot(481,54,mint,4);txt('松油备刹',502,68,36);
  txt('2025 款领克 03   /   干地   /   50 km/h',714,65,24,mist,500);
  const mode=slowMotion?'½ × 慢放':'1 × 回放';
  txt(mode,1668,66,24,mint,600,'right');rect(1701,39,1,31,line);
  txt(f.t.toFixed(2)+' s',1877,67,32,ink,600,'right');
 }
 const fade=g.createLinearGradient(0,0,0,H);
 fade.addColorStop(0,'#06131dab');fade.addColorStop(.22,'#06131d00');
 fade.addColorStop(.72,'#06131d00');fade.addColorStop(1,'#04101af7');
 function photo(frame,j){
  const angle=j===0?'street':'eye';
  view.blindPreview(camera,sceneAt(net,frame),angle);
  g.save();g.beginPath();g.roundRect(0,0,W,H,17);g.clip();
  g.drawImage(camera,0,0,W,H);rect(0,0,W,H,fade);
  const color=j===0?blue:mint;
  rect(22,20,214,54,'#05131ee6',10);
  txt(j===0?'A':'B',39,57,26,color);rect(73,34,2,25,'#436070');
  txt(j===0?'横道无人':'行人横穿',94,57,27);
  txt(j===0?'车外跟拍':'驾驶员视角',W-26,57,23,ink,500,'right');
  const kmh=(frame.v*3.6).toFixed(1);
  txt(kmh,23,H-29,65);
  const x=23+g.measureText(kmh).width;
  txt('km/h',x+13,H-31,25,mist,500);
  const state=frame.blind?'横道入口被遮挡':frame.room>0?'横道入口可见':frame.t<runs[j].stats.passed?'缓行通过':'驶过横道';
  txt(state,W-31,H-35,27,frame.blind?amber:mint,600,'right');
  g.restore();
 }
 function dashboard(f,j){
  g.save();g.translate(0,H+15);
  rect(0,0,W,231,panel,15);
  g.save();g.beginPath();g.roundRect(11,11,385,209,9);g.clip();
  drawBlindMap(map,f,{truth:true});g.drawImage(map,11,11,385,209);g.restore();
  let mode=f.t===0?'接近横道':f.phase;
  if(f.blind&&f.cover&&f.phase==='收油备刹')mode='松油备刹';
  if(!f.blind&&f.room<0)mode=f.t<runs[j].stats.passed?'缓行通过':'驶离横道';
  const state=!j?'无人':!f.visible?'尚未露出':!f.detected?'行人露出':
   f.person.r<-(1.8+.26)?'行人已离开本车道':'已确认行人';
  dot(429,41,f.blind?amber:mint,6);
  txt(mode,448,50,26);
  txt(state,W-27,50,22,mist,500,'right');
  for(const [k,label,color,n] of [['gas','油门',mint,0],['brake','制动',amber,1]]){
   const y=99+n*45,v=f[k],pct=Math.round(100*v);
   txt(label,422,y,22,mist,500);
   rect(495,y-15,299,9,'#2c4557',5);
   if(pct>0)rect(495,y-15,v*299,9,color,5);
   txt(pct+'%',W-27,y,24,pct>0?color:ink,600,'right');
  }
  rect(422,162,469,1,line);
  const live=f.blind||f.checking;
  const margin=live?f.reserve:runs[j].stats.minReserve;
  txt(live?'预计停车余量':'遮挡时最小停车余量',422,204,23,mist,500);
  const text=Number.isFinite(margin)?(margin>=0?'+':'')+margin.toFixed(2)+' m':'—';
  txt(text,W-27,206,29,margin<0?amber:mint,600,'right');
  g.restore();
 }
 function story(f){
  const t=f.t;
  let words,sub;
  if(t<seen){
   words='货车遮住了横道。两次试验中，智驾都先松油备刹。';
   sub='下方俯视图显示完整场景，条纹表示看不见的区域。';
  }else if(t<release){
   words='右侧出现行人，左侧横道无人。两车都已减速。';
   sub='确认行人前，两次试验的油门和制动输入逐帧一致。';
  }else{
   words='视野打开，确认车道畅通，低速通过横道。';
   sub='仅凭松开油门，无法判断驾驶员的脚是否已移到刹车上。';
  }
  txt(words,37,971,34,ink,600);txt(sub,38,1025,24,mist,500);
  rect(1055,933,1,95,line);
  txt('两车首次制动',1110,959,23,mist,500);
  txt(f.t<free.stats.firstBrake?'—':free.stats.firstBrake.toFixed(2)+' s',1108,1025,45,mint);
  txt('行人首次露出',1406,959,23,mist,500);
  txt(f.t<seen?'—':seen.toFixed(2)+' s',1404,1025,45,amber);
  txt('智驾仿真',1877,959,23,mist,500,'right');
  txt('同步回放',1877,1021,27,ink,500,'right');
 }
 window.renderFrame=n=>{
  const i=Math.min(last,n<slow?n:slow+2*(n-slow)),f=ped.frames[i];
  rect(0,0,1920,1080,bg);header(f,n<slow);
  for(const [j,r] of runs.entries()){
   g.save();g.translate(31+939*j,baseY);photo(r.frames[i],j);dashboard(r.frames[i],j);g.restore();
  }
  rect(31,906,1858,3,line);rect(31,906,1858*i/last,3,mint);
  story(f);
  return output.toDataURL('image/jpeg',.964).split(',')[1];
 };
 return {count,poster,open,seen,confirmed,stats:runs.map(r=>r.stats)};
}"""


def render(preview):
    OUT.mkdir(parents=True, exist_ok=True)
    dest = OUT / 'cover.mp4'
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        page = browser.new_page(viewport={'width': 1920, 'height': 1080},
                                device_scale_factor=1.25, service_workers='block')
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('console', lambda msg: errors.append(msg.text[:240]) if msg.type == 'error' else None)
        page.route('**/*', route)
        page.goto(ORIGIN)
        meta = page.evaluate(SCENE)
        print(meta, flush=True)

        def frame(i):
            data = b64decode(page.evaluate('i=>renderFrame(i)', i))
            if errors:
                raise RuntimeError(errors)
            return data

        if preview:
            dest.with_suffix('.jpg').write_bytes(frame(meta['poster']))
        else:
            cmd = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe',
                   '-framerate',str(FPS),'-vcodec','mjpeg','-i','-','-an','-c:v','libx264',
                   '-preset','veryfast','-crf','16','-maxrate','24M','-bufsize','24M',
                   '-pix_fmt','yuv420p','-movflags','+faststart',str(dest)]
            start = monotonic()
            with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
                for i in range(meta['count']):
                    data = frame(i)
                    proc.stdin.write(data)
                    if i == meta['poster']:
                        dest.with_suffix('.jpg').write_bytes(data)
                    if i % 60 == 0:
                        print(i, round(monotonic()-start, 2), flush=True)
                proc.stdin.close()
            if proc.returncode:
                raise RuntimeError('Encoding failed')
            print(dest, dest.stat().st_size, flush=True)
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', action='store_true')
    render(**vars(parser.parse_args()))
