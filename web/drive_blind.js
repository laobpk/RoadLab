import {obscured,crossingActors,getCrossing} from './drive_sight.js';
export {obscured,crossingActors};
// Isolated mid-block crossing on the live city graph. Distances are in m,
// s along the driving lane, r to its right, origin at the zebra centre.
import {axes,shift,wrap} from './drive_net.js';
import {resetDynamics} from './drive_dynamics.js';
import {RoadTrip,standard} from './drive_sim.js';
import {pedalTrace} from './drive_pedal_trace.js';

const hz=60,dt=1/hz,maxSteps=hz*14;
export const crossingDefaults={kind:'ped',speed:50,wet:false,delay:0,mode:'cautious',openView:false};
const sightDelay=.2,entry=4.25,edge=1.3,verify=.35;
const front=c=>c.centerForward+c.length*.5;
const eye=c=>shift(c,.6,-.26);
const blocked=(c,origin,truck)=>!!truck&&obscured(eye(c),shift(origin,0,entry),truck);
// Counterfactual stop at the near stripe, evaluated on the same terms for
// every run. These are lab assumptions, not a measurement of driver latency.
export const stopAssumptions=wet=>({delay:sightDelay+.25,decel:wet?4:5.5,edge});
export function stopReserve(room,speed,wet){
 const {delay,decel}=stopAssumptions(wet),v=Math.max(0,speed);
 return room<edge?null:room-edge-delay*v-v*v/(2*decel);
}

function inSight(c,van,actor){
 if(!actor)return false;
 if(!van)return true;
 const from=eye(c);
 // Leading edge, centre and trailing edge at eye level. A partially
 // revealed bike can be observed before its centre leaves the shadow.
 return [-.5,0,.5].some(f=>!obscured(from,shift(actor,f*actor.length),van));
}

// Only measured tracks, mapped crossing geometry and ego state below.
// No spawn time, crossing type, future path or empty-scene flag.
export function crossingPolicy(c,origin,tracks,strategy,cruise,wet,clearTime=Infinity){
 const pose=axes(origin,c);
 const room=-pose.s-front(c)*Math.cos(c.yaw-origin.yaw);
 const truck=tracks.find(a=>a.van);
 const blind=room>0&&blocked(c,origin,truck);
 const cautious=strategy==='cautious';
 const checking=cautious&&room>0&&(blind||clearTime<verify);
 const subject=tracks.find(a=>a.type==='ped'||a.type==='bike');
 const speed=Math.max(0,c.v);
 let label='保持车速',cap=cruise,bound=Infinity,emergency=false,lift=false,cover=false;
 if(checking){
  // Release the accelerator on occlusion even if the speed target is high.
  // Keep enough motion to open the line of sight, then observe continuously.
  const creep=wet?1:1.2,margin=Math.max(0,room-3.1);
  const approach=Math.sqrt(creep**2+2*(wet?2.3:2.65)*margin);
  // An approach already in motion coasts. Only request crawl torque after
  // a near-stop (e.g. when taking back control from a stationary driver).
  cover=true;lift=speed>=.35;
  cap=Math.min(cruise,speed<=creep?creep:approach);
  label=blind?'收油备刹':'确认入口';
  if(speed>creep&&approach<speed+.85){
   label='提前减速';
   bound=-Math.min(4.6,(speed*speed-creep*creep)/(2*Math.max(.12,margin)));
  }
  if(speed<creep+.45){label=blind?'缓行探视':'确认入口';bound=Math.min(bound,.45)}
 }else if(cautious&&truck&&room>-edge){
  // Avoid a surge into the crossing as soon as the last ray clears.
  cap=Math.min(cap,3.3);bound=1.25;label='缓行通过';
 }
 if(subject&&room>-.7){
  const {r}=axes(origin,subject),lateral=r-pose.r;
  const inward=-subject.v*Math.sin(subject.yaw-origin.yaw);
  const half=c.width*.5+subject.length*.5+.55;
  // Do not chase a disappearing track across the opposing lanes.
  // A confirmed person waiting at the entrance may set off at any time.
  // Do not use their future motion or assume zero speed means a clear lane.
  const waiting=cautious&&r<=entry+.15&&Math.sin(subject.yaw-origin.yaw)<-.5;
  if(lateral>=-half&&(waiting||lateral<=half||inward>.2&&(lateral-half)/inward<Math.max(1.6,room/Math.max(speed,2)+.6))){
   if(cautious){cover=true;lift=true}
   const free=Math.max(0,room-2.1);
   const need=speed*speed/(2*Math.max(.15,free-.13*speed));
   cap=Math.min(cap,Math.sqrt(4.8*free),free*1.35);
   bound=Math.min(bound,-Math.min(5.2,need));
   if(waiting&&free<.3)bound=Math.min(bound,-.9);
   label=speed<.01?'停车等待':subject.type==='ped'?'礼让行人':'礼让骑行者';
   emergency=need>5.15&&speed>1;
  }
 }
 return {tracks,subject,cap,bound,label,blind,emergency,room,cover,lift,checking};
}
function makeSensor(origin,mode,speed,wet){
 let elapsed=0,clearTime=Infinity;
 return {
  observe(c,actors,h){
   const van=actors.find(a=>a.van);
   const raw=actors.find(a=>a.type==='ped'||a.type==='bike');
   const visible=inSight(c,van,raw);
   elapsed=visible?elapsed+h:0;
   const tracks=actors.filter(a=>a.type==='car'||a===raw&&elapsed>sightDelay+1e-8);
   clearTime=blocked(c,origin,van)?0:clearTime+h;
   const policy=crossingPolicy(c,origin,tracks,mode,speed,wet,clearTime);
   this.last={visible,detected:!!policy.subject,blind:policy.blind,label:policy.label,
    cover:policy.cover,checking:policy.checking};
   return policy;
  }
 };
}
// The same time-indexed trajectory is used in all runs, independent of the
// controller, vehicle position and whether the player has taken over.
function path(kind,t,delay){
 if(kind==='empty')return null;
 const ride=kind==='bike',pace=ride?3.45:2.25,start=ride?3.76:4.25,ramp=ride?1.28:.62;
 const elapsed=Math.max(0,t-(3.5+delay-start/pace-ramp/2));
 const d=elapsed<ramp?.5*pace*elapsed**2/ramp:pace*(elapsed-ramp/2);
 const r=start-d;
 return {r:Math.max(r,-9.5),type:kind,v:r<=-9.5?0:pace*Math.min(elapsed/ramp,1)};
}
function motion(c){
 const {x,y,z,yaw,pitch,roll,heave,steer,braking,gear,driveGear,rpm,modelId}=c;
 return {x,y,z,yaw,pitch,roll,heave,steer,braking,gear,driveGear,rpm,modelId,
  wheelSpin:c.wheelSpin.slice(),wheelHeight:c.wheelHeight.slice(),wheelRoad:c.wheelRoad.slice()};
}

export function createBlindTrial(trip,options={}){
 const {kind,speed,mode,wet,delay,openView}={...crossingDefaults,...options};
 const config={kind,speed,mode,wet,delay,openView,stop:stopAssumptions(wet),
  quiz:!!options.quiz,profile:{...standard},model:trip.car.modelId,setup:trip.setup,terrain:trip.terrain};
 const origin=getCrossing(trip.net),c=trip.car,cruise=speed/3.6;
 Object.assign(c,shift(origin,-3.3*cruise-front(c)),{y:0,v:cruise,gear:1,steer:0,grade:0,accel:0,roadS:null,roadR:null,dir:null});
 resetDynamics(c);
 trip.auto=mode!=='human';trip.wet=wet;trip.weather=wet?'rain':'sunset';
 trip.passingEnabled=false;trip.navigate(14);
 const sensor=trip.crosswalk=makeSensor(origin,mode==='reactive'?mode:'cautious',cruise,wet);
 const frames=[],events=[];
 let index=0,person=path(kind,0,delay),actors=crossingActors(origin,person,openView);
 let firstBrake=null,seen=null,detected=null,passed=null,manual=false,peak=0,impact=null,previous='';
 let firstCover=null,minReserve=null,clearAt=null,clearKmh=null;
 const update=()=>{
  person=path(kind,(index+1)/hz,delay);
  actors=crossingActors(origin,person,openView);
  return actors;
 };
 function record(ctrl={}){
  const t=index/hz,{s,r}=axes(origin,c),look=axes(origin,eye(c));
  const room=-s-front(c)*Math.cos(c.yaw-origin.yaw);
  const truck=openView?null:actors[0];
  const visible=inSight(c,truck,actors[1]);
  const known=!!sensor.last?.detected;
  const atImpact=trip.contacts>0;
  const v=atImpact?trip.lastContact.ego.v:c.v;
  const blind=room>0&&blocked(c,origin,truck);
  const cover=trip.auto&&!!sensor.last?.cover;
  const reserve=stopReserve(room,v,wet);
  if(cover)firstCover??=t;
  if(blind)minReserve=Math.min(minReserve??Infinity,reserve??0);
  else if(frames.at(-1)?.blind&&clearAt==null){clearAt=t;clearKmh=v*3.6}
  const phase=atImpact?'发生接触':!trip.auto?'人工驾驶':trip.action==='紧急制动'?trip.action:
   passed!=null?'已通过':sensor.last?.label||'保持车速';
  if(previous!==phase){events.push({t,phase});previous=phase}
  if(visible)seen??=t;
  if(known)detected??=t;
  if(c.braking>.02)firstBrake??=t;
  if(s-(c.length/2-c.centerForward)>1.3&&Math.abs(r)<1.8)passed??=t;
  if(index>0)manual||=!trip.auto;
  if(atImpact)impact??=v*3.6;
  peak=Math.max(peak,-c.accel);
  const f={t,s,r,yaw:wrap(c.yaw-origin.yaw),v,wet,room,phase,auto:trip.auto,openView,
   blind,cover,reserve,checking:!!sensor.last?.checking,
   inputGas:!trip.auto&&index>0?ctrl.gas??0:null,inputBrake:!trip.auto&&index>0?ctrl.brake??0:null,
   eyeS:look.s,eyeR:look.r,width:c.width,length:c.length,centerForward:c.centerForward,
   contact:atImpact,visible,detected:known,person,accel:c.accel,brake:c.braking,gas:c.throttle,
   steer:ctrl.steer??0,handwheelDeg:c.handwheelDeg??null,pose:motion(c)};
  frames.push(f);
 }
 record();
 function after(ctrl){
  index++;record(ctrl);
  return index>=maxSteps||trip.contacts>0||passed!==null&&index/hz-passed>=1.25;
 }
 function finish(){
  return {config,events,frames,stats:{firstBrake,firstVisible:seen,detected,passed,impact,
   firstCover,minReserve,clearAt,clearKmh,pedals:manual?pedalTrace(frames.slice(1)):null,
   contacts:trip.contacts,peak,manual,elapsed:index/hz}};
 }
 return {blind:true,mode,config,initial:actors,update,after,finish,frames};
}
export function simulateCrossing(net,options={}){
 const trip=new RoadTrip(net);
 trip.setup=options.setup||'road';trip.terrain=options.terrain||'normal';
 const trial=createBlindTrial(trip,options);
 do{
  trip.tick(dt,trial.update(),{},standard);
 }while(!trial.after());
 return trial.finish();
}
export function sceneAt(net,f){
 return {trip:{car:{...f.pose,v:f.v,grade:0},time:f.t,weather:f.wet?'rain':'sunset',wet:f.wet},
  actors:crossingActors(getCrossing(net),f.person,f.openView)};
}
