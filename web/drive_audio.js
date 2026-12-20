// Voice samples are embedded. Optional recording taps the game output only.
import {voice} from './drive_soundbank.js';
import {createAcousticField,createMarker} from './drive_acoustics.js';
const {abs,min,max,sin,cos,PI,sqrt,exp}=Math;
const unit=x=>min(1,max(0,x));
const finite=(x,otherwise=0)=>Number.isFinite(x)?x:otherwise;
const fade=(x,a,b)=>.5-.5*cos(PI*unit((x-a)/(b-a)));

function unpack(ctx,bank){
 const bytes=atob(bank.pcm),buffer=ctx.createBuffer(1,bytes.length/2,bank.rate);
 const out=buffer.getChannelData(0);
 for(let i=0;i<out.length;i++){
  const n=bytes.charCodeAt(2*i)+256*bytes.charCodeAt(2*i+1);
  out[i]=(n>=32768?n-65536:n)/32768;
 }
 return buffer;
}
export async function createAudio(ctx=new AudioContext(),world=null){
 const offline=typeof ctx.startRendering==='function';
 const resume=()=>offline?Promise.resolve():ctx.resume();
 const close=()=>offline?Promise.resolve():ctx.close();
 // Resume while still inside the user gesture, before decoding buffers.
 const ready=resume();
 const gain=value=>{const g=ctx.createGain();g.gain.value=value;return g};
 const filter=(type,hz,q,db=0)=>{
  const f=ctx.createBiquadFilter();
  f.type=type;f.frequency.value=hz;f.Q.value=q;f.gain.value=db;
  return f;
 };
 let seed=243301;
 function noise(channels,seconds){
  const b=ctx.createBuffer(channels,Math.round(ctx.sampleRate*seconds),ctx.sampleRate);
  const scale=sqrt(ctx.sampleRate/48000);
  for(let c=0;c<channels;c++){
   const a=b.getChannelData(c);
   for(let i=0;i<a.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    a[i]=(seed/2147483648-1)*scale;
   }
  }
  const s=ctx.createBufferSource();s.buffer=b;s.loop=true;s.start();return s;
 }
 const target=(p,x,t,tau=.035)=>p.setTargetAtTime(x,t,tau);
 const master=gain(0),volume=gain(1),motor=gain(0),road=gain(0);
 motor.connect(master);road.connect(master);master.connect(volume).connect(ctx.destination);
 let marker,balance=65,volumeSetting=75;
 // Marking is an optional local output tap. A blocked worklet should never
 // affect driving, playback or the standalone offline audio renderer.
 if(!offline)createMarker(ctx,volume).then(m=>{marker=m}).catch(()=>{marker=null});
 const saveMark=()=>marker?.save()??'当前浏览器暂不支持声音回放';
 // Sample the two output channels after the user volume, never the microphone.
 const meters=[];
 if(world&&!offline){
  const split=ctx.createChannelSplitter(2);
  volume.connect(split);
  for(const i of [0,1]){
   const node=ctx.createAnalyser();node.fftSize=1024;
   split.connect(node,i);meters.push([node,new Float32Array(node.fftSize)]);
  }
 }
 function levels(){
  return meters.map(([node,x])=>{
   node.getFloatTimeDomainData(x);
   let p=0;for(const v of x)p+=v*v;
   return unit((10*Math.log10(p/x.length+1e-12)+62)/48);
  });
 }
 const generated=gain(0),recorded=gain(0),engine=gain(1);
 generated.connect(engine);recorded.connect(engine);
 const glass=filter('highshelf',440,.7,-6),perspective=gain(1);
 engine.connect(filter('highpass',30,-3)).connect(glass).connect(perspective).connect(motor);
 // A small, fixed early reflection, no trailing hall effect in the cabin.
 const walls=ctx.createChannelMerger(2);
 for(const [channel,lag] of [[0,.0069],[1,.0102]]){
  const delay=ctx.createDelay(.02);delay.delayTime.value=lag;
  perspective.connect(delay).connect(filter('lowpass',530,-3)).connect(gain(.095)).connect(walls,0,channel);
 }
 walls.connect(motor);
 const variation=noise(1,4.1);
 const drift=gain(0);
 variation.connect(filter('lowpass',9,-3)).connect(drift);
 // The three idle recordings fade away as revs rise. The running layer is
 // phase-normalized to crank angle, with the same four firings per 720°.
 function loop(bank,to){
  const source=ctx.createBufferSource(),level=gain(0);
  source.buffer=unpack(ctx,bank);source.loop=true;
  source.playbackRate.value=820/bank.rpm;
  drift.connect(source.detune);
  source.connect(level).connect(to);source.start();
  const drive=(rpm,amount,t)=>{
   target(source.playbackRate,min(rpm,bank===voice.run?7400:2850)/bank.rpm,t,.027);
   target(level.gain,bank.scale*amount,t,.068);
  };
  drive.source=source;
  return drive;
 }
 const exhaust=filter('lowpass',540,-3),body=filter('peaking',118,1.1,1.7);
 exhaust.connect(body).connect(generated);
 const idleTone=filter('lowpass',2300,-3);
 idleTone.connect(generated);
 const warm=loop(voice.warm,idleTone),shut=loop(voice.shut,idleTone);
 const open=loop(voice.open,idleTone),run=loop(voice.run,exhaust);
 // Flow and induction are broadband components tied to load. Their resonances
 // stay in Hz, unlike the firing harmonics which follow the crank.
 const intake=gain(0),inlet=filter('bandpass',370,.87),pulsation=gain(1);
 run.source.connect(gain(.74)).connect(pulsation.gain);
 variation.connect(inlet).connect(pulsation).connect(filter('lowpass',820,-3)).connect(intake).connect(generated);
 const growl=gain(0);
 variation.connect(filter('bandpass',146,1.24)).connect(filter('lowpass',350,-4)).connect(growl).connect(generated);
 const surface=noise(2,5.7),rumble=gain(0),spray=gain(0);
 const damping=filter('lowpass',410,-4);
 surface.connect(filter('highpass',58,-4)).connect(damping).connect(rumble).connect(road);
 surface.connect(filter('bandpass',1450,.8)).connect(spray).connect(road);
 // The stationary garage and standalone engine comparison have no roadway.
 const field=world?createAcousticField(world,{ctx,noise,gain,filter,target,road,motor,master}):null;
 function setBalance(amount,t=ctx.currentTime){
  balance=amount;
  const a=unit(finite(amount,65)/100)*PI*.5;
  target(motor.gain,sin(a),t);target(road.gain,cos(a),t);
 }
 function setVolume(amount,t=ctx.currentTime){
  volumeSetting=amount;
  const level=(unit(finite(amount,75)/100)/.75)**1.65;
  // Apply a saved mute before even the first frame of ignition.
  if(!running)volume.gain.setValueAtTime(level,t);
  else target(volume.gain,level,t,.025);
 }
 setBalance(65);
 let ignitionBuffer,starter;
 function ignite(t=ctx.currentTime){
  if(starter)starter.stop(t);
  ignitionBuffer??=unpack(ctx,voice.ignition);
  starter=ctx.createBufferSource();starter.buffer=ignitionBuffer;
  starter.connect(recorded);starter.start(t);
 }
 let running=false,stage=0,lastCar=null,wasOutside=null;
 function update(car,active,wet=false,t=ctx.currentTime,options={}){
  if(running!==active){
   running=active;
   target(master.gain,active?1:0,t,active?.036:.012);
   if(!active&&starter){starter.stop(t+.1);starter=null}
  }
  const scene=field?.(car,active,wet,t,options);
  if(!active){marker?.sample(false);return}
  const outside=!!options.exterior;
  if(outside!==wasOutside){
   target(glass.gain,outside?-1.8:-7.4,t,.085);
   target(perspective.gain,outside?1.11:1,t,.085);
   wasOutside=outside;
  }
  const v=min(65,abs(finite(car.v))),gas=unit(finite(car.throttle,finite(car.accel)/4));
  if(lastCar!==car||car.gear<0)stage=0;
  lastCar=car;
  const thresholds=[10,17,25,34];
  while(stage<4&&v>thresholds[stage])stage++;
  while(stage>0&&v<thresholds[stage-1]-2)stage--;
  const estimate=30*(28+v*[10,6.1,4.2,3.2,2.5][stage]+7*unit(finite(car.accel)/4));
  const fromDct=car.modelId==='2025'&&Number.isFinite(car.rpm)&&car.rpm>0;
  const rpm=max(680,min(7400,fromDct?car.rpm:estimate));
  const rev=unit((rpm-810)/5100);
  const shift=fromDct?sin(PI*unit(finite(car.shiftPhase))):0;
  const load=gas*(1-.48*shift);
  const valve=unit(finite(options.valve,fade(load,.4,.87)*fade(rpm,1650,3300)));
  const take=unit(finite(options.recorded));
  marker?.sample(true,t,car,scene,options,rpm,gas,wet,valve,balance,volumeSetting);
  target(recorded.gain,.039*voice.ignition.scale*sin(take*PI*.5),t,.025);
  target(generated.gain,cos(take*PI*.5)*(1-.16*shift),t,.025);
  const low=fade(rpm,900,1180);
  const experimental=!field||options.engine==='full';
  // The recording has no high-load sweep. In normal driving, transition out
  // of the usable idle range instead of stretching the garage up to redline.
  const idle=experimental?1-fade(rpm,1270,2460):options.engine==='off'?0:1-fade(rpm,1270,2180);
  const pitch=experimental?rpm:min(1460,rpm);
  const voiceLevel=(.022+.006*low)+.01*rev+.013*load;
  const band=voiceLevel*idle;
  warm(pitch,band*(1-low)*(1-.85*valve),t);
  shut(pitch,band*low*(1-.88*valve),t);
  open(pitch,band*valve*1.48,t);
  run(rpm,experimental?(.024+.008*rev+.015*load)*(1-idle*(.61+.23*low))*(1+.08*valve):0,t);
  target(drift.gain,530-260*rev,t,.1);
  target(exhaust.frequency,440+160*rev+110*load+75*valve,t,.085);
  target(idleTone.frequency,560+1720*(1-fade(rpm,1250,2000)),t,.045);
  target(inlet.frequency,275+160*rev,t,.07);
  target(intake.gain,experimental?.019+.151*load+.023*rev:0,t,.127);
  target(growl.gain,experimental?.034+.267*load+.055*rev:0,t,.118);
  const pace=v/(v+26);
  target(damping.frequency,318+345*pace,t,.12);
  target(rumble.gain,pace*(field?.324:.414),t,.16);
  target(spray.gain,pace*pace*(wet?.244:.108)*(field?.5-.37*scene.tunnel:1),t,.12);
  return scene;
 }
 try{await ready}catch(e){await close();throw e}
 return {update,setBalance,setVolume,ignite,resume,close,levels,saveMark,now:()=>ctx.currentTime};
}

// The starter, flare, and the first valve closure follow the recording.
// Neutral revs and the return to warm idle are a separate audition model.
// They never write to the vehicle, driver controls, or training samples.
function referenceRpm(t){
 const curve=voice.contour;
 for(let i=1;i<curve.length;i++){
  const [b,y]=curve[i];
  if(b>=t){
   const [a,x]=curve[i-1];
   return x+(y-x)*unit((t-a)/(b-a));
  }
 }
 return curve.at(-1)[1];
}
export function ignitionModel(){
 let rpm=0,last=0,blendStart=8.34,valve=1,gas=0;
 return (seconds,demand=0,mode='auto')=>{
  const t=max(last,finite(seconds,last)),dt=min(t-last,.12);
  last=t;
  const input=unit(finite(demand));
  if(t>=1.05&&(input>.02||mode!=='auto'))blendStart=min(blendStart,t);
  const original=1-fade(t,blendStart,min(8.89,blendStart+.36));
  const track=referenceRpm(t);
  // Smooth accelerator and free-rev inertia independently. The parked
  // limiter is deliberately below the driving shift point.
  gas+=((t<1.05?0:input)-gas)*(1-exp(-dt/.065));
  const base=t<9?track:1194-374*fade(t,43,55);
  if(t<=blendStart)rpm=base;
  else{
   const target=base+(4650-base)*gas**.78;
   const rise=target>rpm;
   const delta=(target-rpm)*(1-exp(-dt/(rise?.38:.46)));
   rpm+=max(-dt*3450,min(dt*4900,delta));
  }
  const initial=1-fade(t,voice.valveTime-.10,voice.valveTime+.12);
  const forced=mode==='open'?1:mode==='closed'?0:null;
  const desired=t<1.05?initial:forced??max(initial,fade(gas,.34,.8)*fade(rpm,1500,2700));
  valve+=(desired-valve)*(1-exp(-dt/.071));
  return {rpm,gas,valve,recorded:original>.01,blend:original,elapsed:t};
 };
}

export function createSoundBench(volume=()=>75){
 const idle={running:false,rpm:0,valve:0,gas:0,elapsed:0,recorded:false};
 const config={exterior:true,valve:'auto',gas:0};
 const car={modelId:'2025',v:0,gear:1};
 let state=idle,session=0,bus,model,started,released;
 function stop(){
  session++;state=idle;config.gas=0;released=false;
  if(!bus)return;
  const old=bus;bus=null;
  old.update(car,false);
  // Allow the master gain to decay before releasing the audio thread.
  setTimeout(()=>old.close().catch(()=>{}),130);
 }
 async function start(){
  stop();
  const token=session,source=await createAudio();
  if(token!==session){await source.close();return}
  bus=source;started=source.now();model=ignitionModel();
  source.setVolume(volume(),started);
  source.setBalance(100,started);
  source.ignite(started);
  tick(null);
 }
 function tick(pad){
  if(!bus)return;
  const t=bus.now();
  const pedal=Number.isFinite(pad?.handwheelDeg)?unit(finite(pad.gas)):null;
  if(pedal!==null&&pedal<.03)released=true;
  if(pedal===null)released=false;
  const request=max(config.gas,released?pedal:0);
  state={...model(t-started,request,config.valve),running:true};
  car.rpm=max(680,state.rpm);car.throttle=state.gas;
  bus.update(car,true,false,t,{exterior:config.exterior,valve:state.valve,recorded:state.blend});
 }
 function set(values){
  if('gas' in values)config.gas=unit(finite(values.gas));
  if('exterior' in values)config.exterior=!!values.exterior;
  if(['auto','open','closed'].includes(values.valve))config.valve=values.valve;
 }
 return {start,stop,read:()=>state,set,tick,saveMark:()=>bus?.saveMark()};
}
