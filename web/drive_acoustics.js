// The renderer, the tyres and these listeners all use centreline metres.
// No microphone, streamed assets, or additions to the physics clock.
const {abs,cos,sin,min,max,sqrt,exp,PI}=Math;
const clip=x=>min(1,max(0,x));
const fade=(x,a,b)=>{const t=clip((x-a)/(b-a));return t*t*(3-2*t)};
const number=(n,d=0)=>Number.isFinite(n)?n:d;
const interval=(s,[a,b],edge)=>fade(s,a-edge,a+edge)*(1-fade(s,b-edge,b+edge));

export function roadScene(road,car,terrain='normal',traffic=[]){
 const s=car.roadS,dir=car.dir===-1?-1:1,v=abs(number(car.v));
 const onRoad=Number.isFinite(s)&&abs(number(car.roadR))<=road.at(s).width+1;
 const tunnel=onRoad?max(...road.portals.map(q=>interval(s,q,5))):0;
 const deck=onRoad?interval(s,road.deck,6):0;
 const wall=onRoad?road.rockSide(s)*dir*(1-tunnel):0;
 const mountain=onRoad&&s<road.entry-200;
 const roadType=tunnel>.5?'隧道':deck>.5?'桥面':!onRoad?'市区':mountain?'山道':'公路';
 const texture=terrain==='broken'?1:terrain==='flat'?0:mountain?.45:onRoad?.18:.32;
 const rub=[0,0],stone=[0,0],pass=[0,0];
 for(let i=0;i<4;i++){
  const side=i%2,load=clip(number(car.wheelLoad?.[i])/4000);
  // Friction utilisation alone also peaks under straight acceleration. Require
  // lateral sliding work at an actual contact before adding tyre scrub.
  const angle=min(.45,abs(number(car.slipAngle?.[i])));
  const work=abs(number(car.wheelFy?.[i]))*Math.tan(angle)*v;
  const scrub=fade(number(car.wheelSlip?.[i]),.48,.98)*fade(angle,.018,.105);
  rub[side]+=load*scrub*sqrt(clip(work/6500))*.64;
  stone[side]+=load*fade(abs(number(car.wheelRate?.[i])),.055,.49)*.5;
 }
 // Only local, moving vehicles contribute. A close pass pans naturally
 // across the listening position; a stopped queue cannot create a rush.
 const yaw=number(car.yaw),cx=cos(yaw),sz=sin(yaw);
 for(const a of traffic){
  if(a===car||a.type!=='car'||a.active===false||a.visible===false||a.collidable===false)continue;
  const dx=a.x-car.x,dz=a.z-car.z,dy=number(a.y)-number(car.y);
  const distance2=dx*dx+dz*dz+dy*dy;
  if(!(distance2<38*38)||abs(dy)>5)continue;
  const distance=sqrt(distance2),r=dx*cx+dz*sz;
  const velocity=number(a.v),closing=abs(velocity*cos(number(a.yaw)-yaw)-number(car.v));
  const pressure=fade(abs(velocity),.3,3)*(.23*clip(abs(velocity)/24)+.82*clip(closing/41))*fade(distance,38,7)/(1+distance2/75);
  const pan=clip(.5+r/(4+distance));
  pass[0]+=pressure*sqrt(1-pan);pass[1]+=pressure*sqrt(pan);
 }
 return {s:onRoad?s:null,dir,tunnel,wall,deck,roadType,texture,rub:rub.map(clip),
  pass:pass.map(clip),stone,flat:terrain==='flat'};
}

// Each axle is tested independently, including in reverse. Ignore teleports,
// tab changes and pauses. Fractions retain the spacing of two hits in one frame.
export function jointCrossings(road,a,b,axleSpan=2.73){
 if(!a||a.s==null||b.s==null||a.dir!==b.dir||a.flat||b.flat)return [];
 const ds=b.s-a.s;
 if(!ds||abs(ds)>42||min(a.s,b.s)>road.deck[1]+2||max(a.s,b.s)<road.deck[0]-2)return [];
 const hits=[];
 for(const axle of [1,-1]){
  const start=a.s+axle*a.dir*axleSpan*.5;
  for(const u of road.joints){
   const fraction=(u-start)/ds;
   if(fraction>0&&fraction<=1)hits.push({u,axle,fraction});
  }
 }
 return hits.sort((a,b)=>a.fraction-b.fraction);
}

// Every long-lived branch has a private gain. Silence is applied at the
// common output, including delayed reflections and wind, on blur / pause.
export function createAcousticField(world,{ctx,noise,gain,filter,target,road,motor,master}){
 const sr=ctx.sampleRate;
 let seed=70421;
 const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const bus=gain(1);
 bus.connect(road);
 const layer=(src,...nodes)=>{
  for(const n of nodes)src=src.connect(n);
  const out=gain(0);src.connect(out).connect(bus);
  return (level,t,time=.075)=>target(out.gain,level,t,time);
 };
 // Use independent stereo air, contact and spray signals, and a slow
 // aperiodic gust envelope, to avoid a pitched loop at highway speed.
 const air=noise(2,6.73),ground=noise(2,4.77);
 const flow=filter('lowpass',790,-4),wind=layer(air,filter('highpass',64,-3),flow);
 const flutter=layer(air,filter('bandpass',68,.84),filter('lowpass',161,-2));
 const hiss=layer(ground,filter('highpass',730,-4),filter('lowpass',3350,-2));
 const treadTone=filter('bandpass',214,.77);
 const tread=layer(ground,treadTone,filter('lowpass',1180,-2));
 const hollow=layer(ground,filter('bandpass',108,2.0));
 // Distribute short, damped, irregular ticks over both roof channels.
 const drops=ctx.createBuffer(2,Math.round(sr*7.13),sr);
 for(let c=0;c<2;c++){
  const x=drops.getChannelData(c);
  for(let i=0;i<3400;i++){
   const at=Math.floor(rnd()*(x.length-.036*sr)),f=(420+2600*rnd())*2*PI;
   const level=.014+.29*rnd()**6,rate=175+680*rnd();
   for(let j=0;j<.035*sr;j++){
    const t=j/sr;
    x[at+j]+=level*exp(-t*rate)*(1.35*(rnd()-.5)+.19*sin(f*t)+.13*sin(f*1.49*t));
   }
  }
 }
 const drizzle=ctx.createBufferSource();drizzle.buffer=drops;drizzle.loop=true;drizzle.start();
 const rain=layer(drizzle,filter('lowpass',3300,-3));
 const sides=[-1,1].map(side=>{
  const texture=noise(1,side<0?3.47:4.13),panner=()=>{
   const p=ctx.createStereoPanner();p.pan.value=.72*side;return p;
  };
  const friction=filter('bandpass',729,3.4);
  const rub=layer(texture,friction,filter('lowpass',1580,-2.5),panner());
  const stones=layer(texture,filter('bandpass',107,.75),panner());
  const pass=layer(texture,filter('highpass',91,-2),filter('lowpass',1160,-2),panner());
  return {rub,stones,pass,friction};
 });
 // Short, unsustained tyre thud plus a lower body response. Two variants
 // avoid identical front and rear impacts. No interval timer is used.
 const knocks=[1,.86].map(scale=>{
  const buffer=ctx.createBuffer(1,Math.ceil(sr*.18),sr);
  const x=buffer.getChannelData(0);
  let y=0;
  for(let i=0;i<x.length;i++){
   const t=i/sr;y+=min(1,4400/sr)*(rnd()-.5-y);
   x[i]=(1-exp(-t*1100))*(exp(-t*79)*(1.95*y+.16*sin(1170*scale*t))
     +.54*exp(-t*33)*sin(2*PI*scale*(83-80*t)*t)+.16*exp(-t*22)*sin(330*scale*t));
  }
  return buffer;
 });
 function strike(hit,t,v){
  const source=ctx.createBufferSource(),front=hit.axle===1;
  source.buffer=knocks[front?0:1];
  source.playbackRate.value=.89+.26*clip(v/38);
  source.connect(gain((front?.19:.151)*sqrt(clip(v/28)))).connect(bus);
  source.start(t);
 }
 // Stereo tunnel impulse, with separate wall arrivals and a diffuse late tail.
 // Excite the impulse on entry and let the accumulated energy decay on exit.
 const reflection=gain(1);
 motor.connect(reflection);road.connect(reflection);
 const ir=ctx.createBuffer(2,Math.round(.72*sr),sr);
 for(let side=0;side<2;side++){
  const ch=ir.getChannelData(side);
  for(const [i,t] of [.009,.017,.029,.047,.073,.107].entries())
   ch[Math.round(sr*(t+side*(i%2?.002:-.0014)))]=.59*exp(-15*t);
  for(let i=Math.round(sr*.019);i<ch.length;i++)
   ch[i]+=(rnd()-.5)*.058*sqrt(48000/sr)*exp(-i/sr*9.3);
 }
 const tunnelSend=gain(0),irNode=ctx.createConvolver();
 irNode.normalize=false;irNode.buffer=ir;
 reflection.connect(tunnelSend).connect(filter('lowpass',1920,-4)).connect(irNode).connect(master);
 const rocks=[-1,1].map(side=>{
  const send=gain(0),pan=ctx.createStereoPanner(),echo=ctx.createDelay(.2);
  pan.pan.value=.83*side;echo.delayTime.value=side<0?.046:.053;
  reflection.connect(send).connect(echo).connect(filter('lowpass',1200,-3)).connect(pan).connect(master);
  return send;
 });
 let previous,lastTime=0,lastCar;
 function update(c,active,wet,t,o){
  if(!active){previous=null;return null}
  const a=roadScene(world,c,o.terrain,o.traffic),v=min(65,abs(number(c.v)));
  const win=o.exterior?1:clip(number(o.window)),moving=fade(v,0,4);
  const open=1-a.tunnel,drive=clip(v/38),speed=v/(v+23);
  const rate=1+.12*sin(t*2.3)+.054*sin(t*6.1)+.05*sin(t*.89);
  const exposure=(o.exterior?.46:win)*(.87+.18*a.deck);
  target(flow.frequency,380+360*drive+win*1360,t,.16);
  wind((.033+.176*exposure)*drive**1.65*rate*(.52+.48*open),t,.13);
  flutter(.23*exposure*drive**1.33*rate*(.68+.32*open),t,.12);
  rain(wet?(.273+.136*drive+.073*win)*open*(o.rainIntensity??1):0,t,.042);
  hiss((wet?.156*(.31+.69*open):.026)*speed**1.5*(.54+.79*win),t);
  target(treadTone.frequency,133+216*drive+46*a.texture,t,.15);
  tread(speed*(.29+.2*a.texture+.14*win)*(1-.37*a.deck),t);
  hollow(speed*(.44*a.deck+.18*a.tunnel),t);
  for(let i=0;i<2;i++){
   const side=sides[i];
   target(side.friction.frequency,635+290*drive+145*a.rub[i],t,.072);
   side.rub(a.rub[i]*moving*(wet?.106:.235)*(.65+.35*win),t,.037);
   side.stones(a.stone[i]*moving*(.22+.26*a.texture),t,.025);
   side.pass(a.pass[i]*(.102+.123*win),t,.045);
   target(rocks[i].gain,.48*max(0,a.wall*(i?1:-1))*(.77+.23*win),t,.075);
  }
  target(tunnelSend.gain,a.tunnel*(.92+.14*win),t,.033);
  const dt=t-lastTime;
  const hits=lastCar===c&&dt>=0&&dt<.25&&v>.5?jointCrossings(world,previous,a,o.wheelbase):[];
  for(const h of hits)strike(h,t+dt*(h.fraction-hits[0].fraction),v);
  previous=a;lastCar=c;lastTime=t;
  return {...a,hits};
 }
 return update;
}

// The application feeds this sink only its own post-fader signal. No input
// devices, system capture, persistent audio storage or server endpoint.
// Self-contained for the offline build, whose file URL cannot load a module.
function installRing(){
 class MixHistory extends AudioWorkletProcessor{
  constructor(){
   super();
   this.samples=new Int16Array(sampleRate*8*2);
   this.index=this.count=this.end=0;
   this.active=false;
   this.port.onmessage=({data})=>{
    if(data==='read'){
     const result=new Int16Array(this.count);
     const n=Math.min(this.index,this.count);
     if(n<this.count)result.set(this.samples.subarray(this.samples.length-this.count+n));
     result.set(this.samples.subarray(this.index-n,this.index),this.count-n);
     this.port.postMessage({pcm:result,end:this.end},[result.buffer]);
    }else{
     this.active=data==='begin';
     if(this.active)this.index=this.count=0;
    }
   };
  }
  process(inputs){
   if(!this.active||!inputs[0]?.length)return true;
   const l=inputs[0][0],r=inputs[0][1]||l,out=this.samples;
   let i=this.index;
   for(let j=0;j<l.length;j++){
    out[i++]=Math.round(Math.max(-1,Math.min(1,l[j]))*32767);
    out[i++]=Math.round(Math.max(-1,Math.min(1,r[j]))*32767);
    if(i===out.length)i=0;
   }
   this.end=currentFrame+l.length;this.index=i;
   this.count=Math.min(this.count+2*l.length,out.length);
   return true;
  }
 }
 registerProcessor('roadlab-mix-history',MixHistory);
}
if(typeof registerProcessor==='function')installRing();

function markedWav(pcm,rate,report){
 const json=new TextEncoder().encode(JSON.stringify(report));
 const total=44+pcm.byteLength+8+json.length+(json.length%2);
 const header=new DataView(new ArrayBuffer(44));
 function four(view,at,id){for(let i=0;i<4;i++)view.setUint8(at+i,id.charCodeAt(i))}
 const u32=(n,v)=>header.setUint32(n,v,true),u16=(n,v)=>header.setUint16(n,v,true);
 four(header,0,'RIFF');u32(4,total-8);four(header,8,'WAVE');four(header,12,'fmt ');
 u32(16,16);u16(20,1);u16(22,2);u32(24,rate);u32(28,rate*4);u16(32,4);u16(34,16);
 four(header,36,'data');u32(40,pcm.byteLength);
 const tag=new DataView(new ArrayBuffer(8));four(tag,0,'rlab');tag.setUint32(4,json.length,true);
 return new Blob([header,pcm,tag,json,new Uint8Array(json.length%2)],{type:'audio/wav'});
}

export async function createMarker(ctx,output){
 if(!ctx.audioWorklet)return null;
 const portable=location.protocol==='file:';
 // A blob created by a file:// document has an opaque origin. Embed the
 // self-contained processor directly for that case, keeping HTTP same-origin.
 const url=portable?'data:text/javascript;charset=utf-8,'+encodeURIComponent('('+installRing.toString()+')()'):
  '/drive_acoustics.js';
 await ctx.audioWorklet.addModule(url);
 if(ctx.state==='closed')return null;
 const sink=new AudioWorkletNode(ctx,'roadlab-mix-history',{numberOfOutputs:0,channelCount:2,channelCountMode:'explicit'});
 output.connect(sink);
 let live=false,last=-Infinity,frames=[],waiting;
 const round=n=>Math.round(n*1000)/1000;
 function sample(active,t,c,scene,o,rpm,gas,wet,valve,balance,volume){
  if(live!==active){
   sink.port.postMessage(active?'begin':'end');live=active;
   if(active){frames=[];last=-Infinity}
  }
  if(!active||t-last<.048)return;
  last=t;
  frames.push({time:t,model:c.modelId,speedKmh:round(c.v*3.6),rpm:Math.round(rpm),
   gear:scene?c.driveGear??c.gear:'P',throttle:round(gas),brake:round(c.braking||0),
   mode:o.engine||'garage',valve:round(valve),recording:round(o.recorded||0),
   view:o.view||(o.exterior?'exterior':'cabin'),window:o.window||0,wet,volume,balance,
   roadS:scene?.s==null?null:round(scene.s),terrain:o.terrain,zone:scene?.roadType||'车库',
   wall:round(scene?.wall||0),tunnel:round(scene?.tunnel||0),deck:round(scene?.deck||0),
   scrub:scene?.rub.map(round),passing:scene?.pass.map(round),rate:o.rate||1});
  while(frames.length&&frames[0].time<t-8.3)frames.shift();
 }
 sink.port.onmessage=({data:{pcm,end}})=>{
  const job=waiting;if(!job)return;
  waiting=null;clearTimeout(job.timer);
  const rate=ctx.sampleRate,seconds=pcm.length/(2*rate),start=end/rate-seconds;
  if(seconds<.1)return job.resolve('先听一小段，再按 J');
  const ticks=job.frames.filter(f=>f.time>=start-.06&&f.time<=end/rate+.01)
   .map(f=>({...f,time:round(max(0,f.time-start))}));
  const file=markedWav(pcm,rate,{schema:'roadlab.mix.1',seconds,rate,ticks});
  const a=document.createElement('a');a.href=URL.createObjectURL(file);
  a.download='RoadLab-sound-'+Date.now()+'.wav';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  job.resolve('已导出最近 '+seconds.toFixed(1)+' 秒 · WAV 含驾驶数据');
 };
 function save(){
  if(waiting)return '正在导出…';
  return new Promise(resolve=>{
   const timer=setTimeout(()=>{waiting=null;resolve('暂时无法读取回放，请恢复播放后重试')},1800);
   waiting={resolve,frames:frames.slice(),timer};sink.port.postMessage('read');
  });
 }
 return {sample,save};
}

