"""Exercise the live road mixer and record one deterministic three-scene trip."""
from pathlib import Path
import json, wave, base64
import numpy as np
from scipy.signal import sosfilt
from playwright.sync_api import sync_playwright
from test_drive_audio import K, ORIGIN, ROOT, SR, serve

OUT=ROOT/'build'/'audio'
ISOLATE="""async rate=>{
 const {makeNet}=await import('./drive_net.js'), w=makeNet().express;
 const {createAudio}=await import('./drive_audio.js');
 const ctx=new OfflineAudioContext(2,rate*18,rate),bus=await createAudio(ctx,w);
 const c={v:0,gear:1,modelId:'2025',roadS:null,throttle:.8,rpm:1120};
 bus.setBalance(100,0);
 bus.update(c,true,false,0,{engine:'idle'});
 c.rpm=3940;bus.update(c,true,false,2,{engine:'idle'});
 bus.update(c,true,false,4,{engine:'full'});
 c.rpm=1120;bus.update(c,true,false,6,{engine:'off'});
 bus.setBalance(0,8);
 c.v=33;
 bus.update(c,true,false,8,{engine:'off',window:0});
 bus.update(c,true,false,10,{engine:'off',window:1});
 c.roadS=w.entry-50;
 bus.update(c,true,false,12,{engine:'off',window:0});
 c.v=58;c.wheelFy=[4000,4000,4000,4000];c.wheelSlip=[1,1,1,1];c.slipAngle=[.18,.18,.18,.18];
 c.wheelLoad=c.wheelFy;c.wheelRate=c.wheelSlip;
 bus.setVolume(100,14);
 bus.update(c,true,true,14,{engine:'off',window:1,terrain:'broken'});
 bus.update(c,false,false,16);
 const out=await ctx.startRendering(),levels=[];
 let peak=0;
 for(let t=1;t<18;t+=2){
  let power=0;
  for(let j=0;j<2;j++){
   const data=out.getChannelData(j);
   for(let k=(t-1)*rate;k<(t+1)*rate;k++){
    peak=Math.max(peak,Math.abs(data[k]));
    if(k>=t*rate)power+=data[k]**2;
   }
  }
  levels.push(+((10*Math.log10(power/(2*rate)+1e-14)).toFixed(1)));
 }
 return {peak,levels};
}"""
FILM="""async () => {
 const {makeNet}=await import('./drive_net.js'), net=makeNet(),world=net.express;
 const {selectChassis}=await import('./drive_dynamics.js');
 const {cueDrive,coastRoutes}=await import('./drive_coast.js');
 const {RoadTrip}=await import('./drive_sim.js');
 const {createAudio}=await import('./drive_audio.js');
 selectChassis('2025');
 const n=24,sr=48000,ctx=new OfflineAudioContext(2,n*sr,sr);
 const bus=await createAudio(ctx,world);
 bus.setBalance(65,0);bus.setVolume(75,0);
 const frames=[],joins=[],portals=[];
 let k=0;
 for(const [index,duration] of [[2,7],[0,8],[1,9]]){
  const route=coastRoutes[index],trip=cueDrive(new RoadTrip(net,23,route.journey),route);
  const c=trip.car;
  for(let i=0;i<duration*60;i++,k++){
   trip.tick(1/60,[]);
   const clock=i/60,t=k/60;
   const view=index===1&&clock<2?'chase':route.view;
   const win=index===1?Math.max(0,Math.min(1,(clock-4)/.8)):0;
   const a=bus.update(c,true,trip.wet,t,{terrain:trip.terrain,exterior:view==='chase',window:win});
   for(const h of a.hits)joins.push([t,h.u,h.axle]);
   if(a.tunnel>=.95)portals.push(t);
   if(!(i%2)){
    const {v,rpm,yaw,steer,roll,pitch,heave,accel,yawRate,braking,lateral,wheelSpin}=c;
    frames.push({s:c.roadS,r:c.roadR,v,rpm,yaw,steer,roll,pitch,heave,accel,yawRate,braking,lateral,
     wheelSpin:wheelSpin.slice(),gear:c.driveGear,chapter:route.chapter,wet:trip.wet,view,window:win,
     limit:trip.limit,tunnel:a.tunnel,deck:a.deck,wall:a.wall});
   }
  }
  bus.update(c,false,trip.wet,k/60-.075);
 }
 const b=await ctx.startRendering(),pcm=new Int16Array(b.length*2);let peak=0;
 for(let i=0;i<b.length;i++){
  const t=i/sr,edge=Math.min(...[0,7,15,24].map(x=>Math.abs(t-x))),fade=Math.min(1,edge/.045);
  for(let c=0;c<2;c++){
   const x=b.getChannelData(c)[i]*fade;peak=Math.max(peak,Math.abs(x));
   pcm[i*2+c]=Math.round(32767*x);
  }
 }
 let b64='';const data=new Uint8Array(pcm.buffer);
 for(let i=0;i<data.length;i+=24000)b64+=btoa(String.fromCharCode(...data.subarray(i,i+24000)));
 return {fps:30,frames,b64,peak,joins,tunnel:[portals[0],portals.at(-1)]};
}"""

def power(x):
    return round(float(10*np.log10(np.mean(x*x)+1e-14)),2)

def render(page):
    d=page.evaluate(FILM)
    pcm=base64.b64decode(d.pop('b64'))
    x=np.frombuffer(pcm,'<i2').astype(float).reshape(-1,2)/32768
    assert len(x)==SR*24 and len(d['frames'])==24*30
    print('peak',d['peak'],'tunnel',d['tunnel'],'joints',d['joins'][:4])
    assert 0<d['peak']<.65
    a,b=d['tunnel']
    assert 8<a<b<15 and b-a>1.9
    assert len(d['joins'])>=8
    for one,two in zip(d['joins'][::2],d['joins'][1::2]):
        assert one[1:]==[two[1],1] and two[2]==-1 and .06<two[0]-one[0]<.12
    w=sosfilt(K,x,axis=0)
    print('K levels per second', [power(sec) for sec in np.split(w,24)])
    print('rms', [power(sec) for sec in np.split(x,24)])
    with wave.open(str(OUT/'coast-drive.wav'),'wb') as f:
        f.setparams((2,2,SR,0,'NONE','NONE'));f.writeframes(pcm)
    (OUT/'coast-drive.json').write_text(json.dumps(d,ensure_ascii=False),encoding='utf-8')

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        p=b.new_page()
        p.route('**/*',serve)
        p.goto(ORIGIN+'test')
        for rate in (44100,48000):
            data=p.evaluate(ISOLATE,rate)
            print(rate,data)
            idle,high,experimental,off,shut,opened,tunnel,stress,pause=data['levels']
            assert idle>-55 and high<-95 and experimental>-50 and off<-95
            assert opened>shut+2 and tunnel>shut+1
            assert data['peak']<.98 and stress>-40 and pause<-100
        render(p)
        b.close()

if __name__=='__main__':
    main()

