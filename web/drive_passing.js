// Highway decisions use the observed traffic snapshot, never NPC route plans.
// Positions are measured along the centreline. Lane offsets are travel-relative.
import {clamp,heading} from './drive_net.js';
import {annotate} from './drive_guidance.js';
import {rearNeed,createRearObserver} from './drive_rear.js';

const left=2.45,right=6.10;
const {min,max,abs}=Math;
const abortProgress=.30,unwindSpan=42,observeTime=.48,signalTime=1.4;
const moveSpan=(v,wet)=>clamp(v*(wet?4.8:4.1),100,155);
const ease=x=>x*x*x*(10+x*(-15+6*x));
const labels={
 idle:'',waiting:'跟车观察',signalLeft:'打灯准备超车',left:'向左变道',passing:'超越前车',
 signalRight:'打灯准备回归',right:'回到右道',done:'完成超车',cancel:'取消超车'
};

// An opt-in demonstration uses exactly the same planner as ordinary traffic.
// Only the two independent vehicles below know their future cruise speed.
export function makePassTraffic(road,car,fastRear=true,front=82){
 return scriptedCars(road,car,false,fastRear,front);
}

// The lone car starts behind the ego on the inside lane. As the ego eases
// off in the rain, its tyre spray enters both camera views.
export function rainPasser(road,car){
 return scriptedCars(road,car,true);
}
function scriptedCars(road,car,passingRain,fastRear,front){
 const dir=car.dir||1;
 const fleet=[];
 function add(id,lane,delta,v,tint){
  fleet.push({id,zone:'highway',type:'car',express:true,dir,tint,width:1.86,length:4.5,
   braking:false,indicator:0,v,roadS:car.roadS+dir*delta,roadR:dir*lane});
 }
 if(passingRain)add('rain-car',left,-30,118/3.6,0xffbd41);
 else{
  add('pass-lead',right,front,20,0xf3ca49);
  if(fastRear)add('pass-rear',left,-38,39,0x2a96ff);
 }
 return (dt,time,ego)=>{
  if(passingRain&&fleet[0].roadS>road.exit-20)return [];
  for(const a of fleet){
   const q=road.at(a.roadS,a.roadR);
   a.roadS+=dir*dt*a.v/Math.hypot(1-q.k*q.r,q.grade);
   const p=road.at(a.roadS,a.roadR);
   a.x=p.x;a.y=p.y;a.z=p.z;a.yaw=p.yaw+(dir<0?Math.PI:0);
   a.grade=dir*p.grade/(1-p.k*p.r);
  }
  return fleet;
 };
}

// Keep route chainage and junction indices stable. Rewrite the actual guide
// ribbon and curvature preview together when a manoeuvre is committed.
function shape(trip,lane,span,until,abort=false){
 const {route,car:c,net:{express:road}}=trip,points=route.points;
 const origin=points[trip.i],next=points[trip.i+1];
 const slope=(next.roadR-origin.roadR)/max(.01,next.s-origin.s);
 let end=trip.i;
 for(let i=trip.i;i<points.length;i++){
  const p=points[i],distance=p.s-trip.s;
  if(p.roadS==null||p.dir!==c.dir||distance>until)break;
  const k=ease(clamp(distance/span,0,1));
  const returnPath=ease(clamp((distance-until+145)/145,0,1));
  const goal=lane+(right-lane)*returnPath;
  // The old path keeps bending towards the blocked lane. On cancellation
  // preserve only its initial tangent, then unwind that lateral velocity.
  const from=abort&&distance>0?c.roadR+slope*1.5*(1-Math.exp(-distance/1.5)):p.roadR;
  const r=from+(goal*c.dir-from)*k;
  const q=road.at(p.roadS,r);
  // The preview must distinguish the road bend from the short steering
  // transient. Never tag the ramp, the fallback path or an abort.
  p.passCurve=trip.passing.proactive&&(lane===right||trip.passing.approach||trip.passing.glide)&&!abort&&distance<=span?
   abs(q.k/(1-q.k*r)):null;
  p.roadR=r;p.x=q.x;p.z=q.z;
  end=i;
 }
 for(let j=trip.i;j<end;j++)points[j].yaw=heading(points[j],points[j+1]);
 annotate(route,road);
}

function occupies(o,dir,lane){
 const offset=o.roadR*dir-lane;
 return abs(offset)<=2.15||abs(offset)<4.35&&Math.sign(offset)===-o.indicator;
}

// Only a car actually observed coming from behind can open a moving gap.
// Re-check on every tick. Once the car starts braking, turns towards us or
// disappears we lose the opening. Never extrapolate through another car.
function passingCar(traffic,c,prior,wet,dt){
 let tracked=null,closing=null;
 for(const n of traffic){
  const {o,s}=n;
  if(o.id==null||abs(o.roadR*c.dir-left)>.8||o.indicator||n.slowing||n.decel>.6||o.v<c.v+2)continue;
  if(s<0&&-s<rearNeed(c.v,o.v,wet)&&(!closing||s>closing.s))closing=n;
  if(o.id===prior?.id&&dt>0&&dt<=.1&&abs(o.v-prior.v)<.2+9*dt&&
     abs(s-prior.s-(o.v-c.v)*dt)<.8)tracked=n;
 }
 const n=closing||tracked;
 if(!n)return null;
 return {id:n.o.id,v:n.o.v,s:n.s,seen:n===tracked?prior.seen+dt:0};
}

function laneGap(near,c,lane,wet,observe,passing=null,wait=0,preparing=false){
 let trend=null;
 let frontGap=Infinity,rearGap=Infinity,reason='';
 const speed=max(0,c.v);
 for(const {o,s,decel,slowing} of near){
  if(!o.express||o.dir!==c.dir||o.type!=='car')continue;
  if(!occupies(o,c.dir,lane))continue;
  const gap=abs(s)-(o.length+c.length)*.5-abs(c.centerForward||0);
  if(s>=0){
   frontGap=min(frontGap,gap);
   const need=max(24,speed*(wet?1.5:1.15))+max(0,speed-o.v)*4+(slowing?16:0);
   // Signal while the tail is pulling away. Require real bumper clearance
   // before steering, and the normal front gap by the first lane overlap.
   // Use less time than the quintic trajectory needs to reach the stripe.
   const gain=o.v-speed;
   const opening=passing&&o.id===passing.id&&passing.seen>=observeTime&&gain>3&&
    gap+gain*wait>=max(12,speed*(wet?.82:.6))&&
    gap+gain*(wait+(wet?1.25:1.05))>=need+2;
   if(preparing&&decel>2&&gap<speed*4)reason='前车急刹 · 暂缓并线';
   else if(gap<need&&!opening)
    reason='前方空隙不足';
  }else{
   rearGap=min(rearGap,gap);
   const catchUp=max(0,o.v-speed);
   if(observe)trend=observe(o.id,gap,o.v);
   if(gap<rearNeed(speed,o.v,wet))
    reason=catchUp>2?'后方快车接近':'侧后方有车';
  }
 }
 return {frontGap:Number.isFinite(frontGap)?frontGap:null,rearGap:Number.isFinite(rearGap)?rearGap:null,reason,trend};
}

// A short original-lane rear margin is not automatically an argument
// for staying there. Compare the normal plan to remaining behind the lead,
// using one predicted ego trajectory until the body clears the lane. No
// extra throttle, abbreviated signal or promised braking from a follower.
function compareRear(traffic,c,wet,profile,wait){
 const lane=traffic.filter(n=>occupies(n.o,c.dir,right));
 const followers=lane.filter(n=>n.s<0),leaders=lane.filter(n=>n.s>0);
 const gap=(n,t,x)=>abs(n.s)-(n.o.length+c.length)*.5-abs(c.centerForward||0)+x-n.o.v*t;
 const dt=1/30;
 let v=c.v,x=0,exit=null,until=null,exitGap=Infinity;
 for(let i=0;i<300;i++){
  const t=i*dt;
  if(until==null){
   for(const n of followers)exitGap=min(exitGap,gap(n,t,x));
   // Progress 0.56 on the quintic moves the centre about 2.23 m, allowing
   // for both half-widths and a small heading error. Do not infer
   // clearance from this approximation for wider traffic.
   if(t>=wait&&exit==null)exit=x+.56*moveSpan(v,wet);
   if(exit!=null&&x>=exit)until=t+2.1;
  }else if(t>=until){
   const normal=followers.every(n=>n.o.width<=1.95)&&c.width<=1.95;
   const stayGap=min(...followers.map(n=>gap(n,t,x)));
   return {exitGap,stayGap,keepPlan:normal&&exitGap>1.4&&stayGap<0};
  }
  // Approximate the longitudinal follow law used by RoadTrip. This is a
  // short, flat-road prediction from public state, not a second autopilot.
  let target=v;
  for(const n of leaders){
   const u=max(0,n.o.v-(n.slowing?4:0)),room=n.clear+u*t-x-2.6;
   target=min(target,max(0,u+.48*(room-v*profile.headway)),
    Math.sqrt(max(0,u*u+2*profile.brake*room)));
  }
  const next=max(0,v+dt*max(-max(profile.brake+1,5.2),(target-v)*1.85));
  x+=dt*(v+next)*.5;v=next;
 }
 return null;
}

// Can we still abandon the pass and follow in the original lane? These
// are margins after a hypothetical recovery, not the destination gaps.
// Recompute up to the start of lateral travel. A closing source gap once
// underway is NOT an instruction to steer back into it.
function recoveryRoom(traffic,c,wet,profile,wait,targetOpen){
 const v=max(12,c.v),brake=clamp(profile.brake??4,.1,wet?3:4);
 const decision=wait+abortProgress*moveSpan(v,wet)/v;
 const unwind=unwindSpan/v,horizon=decision+unwind;
 // For rear traffic, include our observed slowing through the preparation
 // and reserve braking during the unwind. Never grant a follower a yield.
 // A lower wet-road comfort target must not reduce the rear allowance.
 const slowing=max(0,-(c.accel??0));
 const lost=slowing*decision*(decision*.5+unwind)+.5*max(4,slowing)*unwind*unwind;
 let front=Infinity,rear=Infinity;
 for(const {o,s,slowing:leadSlowing} of traffic){
  if(!occupies(o,c.dir,right))continue;
  const gap=abs(s)-(o.length+c.length)*.5-abs(c.centerForward||0);
  if(s>=0){
   // Budget another 4 m/s of lost lead speed when it is slowing down.
   // Coast until the abort boundary, then match speeds while unwinding.
   const closing=max(0,v-max(0,o.v-(leadSlowing?4:0)));
   front=min(front,gap-closing*decision-closing*closing/(2*brake)-2.6-.35*v);
  }else{
   rear=min(rear,gap-max(0,o.v-v)*horizon-lost-max(6,o.v*(wet?.6:.5)));
  }
 }
 const comparison=targetOpen&&front>=0&&rear<0?compareRear(traffic,c,wet,profile,wait):null;
 // Veto optional passing only when staying in lane is a viable fallback.
 // Where neither option has confirmed clearance, warn instead of forcing
 // the ego to stay in the path of a closing rear vehicle.
 const pressure=comparison&&comparison.stayGap<0;
 const reason=front<0?'原道前方余量不足':rear<0&&!pressure?'原道后方余量不足':'';
 return {front:Number.isFinite(front)?front:null,rear:Number.isFinite(rear)?rear:null,horizon,reason,comparison};
}

// Upper speed while still sharing the lead's lane. At that speed we must
// either clear its flank with space left, or be able to abandon the pass
// and match its speed. All other traffic still uses ordinary follow limits.
function approachSpeed(lead,c,cruise,wet,profile,wait,progress){
 const u=max(0,lead.o.v),brake=clamp(profile.brake,.1,wet?3:4);
 const duration=moveSpan(cruise,wet)/cruise;
 const clearTime=wait+max(0,.61-progress)*duration;
 // Use the same bumper convention as recoveryRoom plus a small
 // buffer for the actuator tail and discrete time steps.
 // On wet pavement reserve another tenth of a second of travel
 // for braking as the tyres begin to take lateral load.
 const buffer=1.25+(wet?.1*cruise:0);
 const room=lead.s-(c.length+lead.o.length)*.5-abs(c.centerForward||0)-2.6-buffer;
 const exitCap=u+max(0,room-.42*cruise)/max(.1,clearTime);
 // Charge the whole reaction interval at the proposed speed. Solve
 // room >= closing * t + closing²/(2*b) + .35*speed.
 const t=wait+max(0,abortProgress-progress)*duration+.35;
 const matchCap=u+brake*(Math.sqrt(t*t+2*max(0,room-.35*u)/brake)-t);
 return min(cruise,exitCap,progress<abortProgress?matchCap:Infinity);
}

// Ease off before braking. Keep space to match the slow leader if no
// opening develops, then release the brake as we take the opening.
function yieldPlan(lead,c,wet,profile,cruise,wait,progress,opening){
 const u=lead.o.v,v=c.v,gap=lead.clear,delta=max(0,v-u);
 const room=gap-2.6-u*(wet?1.32:1.05);
 const need=delta*delta/(2*max(1,room));
 const braking=min(profile.brake,wet?1.42:1.46);
 const bound=-max(0,min(need*1.4,need+4*(need-braking)));
 // Retain a stop if the leader slams on its brakes while we can still
 // abort into this lane. The normal emergency controller stays active.
 const b=wet?5.35:8.15,t=.32;
 const stop=Math.sqrt((b*t)**2+2*b*max(0,gap-4+u*u/(wet?11.6:19)))-b*t;
 if(!opening){
  const settle=min(stop,u+.25*min(0,room));
  if(v<u+.35||room<0)return {id:lead.o.id,lift:false,speed:settle,bound:Infinity};
  return {id:lead.o.id,lift:true,speed:stop,bound};
 }
 const clearing=max(.1,wait+max(0,.57-progress)*moveSpan(v,wet)/max(12,v));
 // During signalling we are still losing speed. Budget a gentle
 // deceleration over the remaining signal instead of an abrupt step.
 const exit=u+max(0,gap-max(18.3,v*(wet?.78:.7)))/clearing+.32*wait;
 const speed=min(cruise,progress<.1?stop:Infinity,exit);
 return {id:lead.o.id,lift:wait>0&&v>u+.35,speed,bound:Infinity};
}

export function createPassing({rearPrediction=true,proactive=true,yieldFollow=proactive}={}){
 const rear=createRearObserver();
 let passer=null,fallBack=false;
 let elapsed=0,openTime=0,start=0,span=0,deadline=0,cleared=false,stillAhead=false,missing=0;
 const state={proactive,yieldFollow,approach:null,glide:null,phase:'idle',label:'',reason:'',indicator:0,targetId:null,frontGap:null,
  rearGap:null,trend:null,reserve:null,warning:'',progress:0,completed:0,cap:Infinity,to:null,unwind:0,update,reset};
 function phase(name,reason=''){
  if(!['signalLeft','left'].includes(name))state.approach=null;
  if(!['waiting','signalLeft','left'].includes(name)){passer=null;state.glide=null}
  state.phase=name;state.label=labels[name];state.reason=reason;
  state.indicator=name==='signalLeft'||name==='left'?-1:name==='signalRight'||name==='right'?1:0;
  state.to=name==='left'?left:name==='right'?right:null;
  if(name!=='waiting'&&name!=='signalLeft'){state.reserve=null;state.warning=''}
  if(['idle','cancel','done'].includes(name)||name==='passing'&&state.trend?.lane==='left'){
   if(name!=='passing')fallBack=false;
   rear.reset();
   // Keep the observation on the exact abort tick for the event log.
   if(name!=='cancel')state.trend=null;
  }
  state.progress=0;elapsed=0;openTime=0;
 }
 function reset(){
  phase('idle');
  state.targetId=state.frontGap=state.rearGap=null;
  state.cap=Infinity;state.unwind=0;cleared=stillAhead=false;missing=0;
 }
 function update(trip,dt,near,profile){
  const c=trip.car,road=trip.net.express;
  state.cap=Infinity;
  if(!trip.auto||!trip.passingEnabled||!road||!trip.route.keepRight||!c.dir||c.roadS==null||
     c.roadS<road.entry+260||c.roadS>road.exit-260||trip.arrived){
   if(state.phase!=='idle')reset();
   return;
  }
  elapsed+=dt;state.unwind=max(0,state.unwind-dt);
  if(state.phase==='cancel'||state.phase==='done'){
   state.trend=null;
   if(elapsed>=2.1)reset();
   return;
  }
  const dir=c.dir,r=dir*c.roadR;
  const remaining=dir===1?road.exit-c.roadS:c.roadS-road.entry;
  // Reserve pavement for reverting to the route before an exit or stop.
  const room=min(remaining-315,trip.remaining-185);
  const cruise=trip.limit*min(1,profile.cruise);
  const weather=trip.conditions;
  // Visibility may veto a discretionary pass. It cannot authorise one.
  // The normal return path and all lateral gap checks remain active.
  if(trip.ahead?.hold){
   if(state.phase==='idle')return;
   if(state.phase==='waiting'||state.phase==='signalLeft'){
    phase('cancel',trip.ahead.reason);return;
   }
  }
  // Do not erase a path that has already crossed the lane line. Only
  // cancel before steering. Committed changes keep both gap checks.
  if(weather?.hold||trip.margin?.hold){
   if(state.phase==='idle')return;
   if(state.phase==='waiting'||state.phase==='signalLeft'){
    phase('cancel',(weather?.hold?weather.reason:trip.margin.reason)+' · 暂缓超车');return;
   }
  }
  const traffic=near.filter(n=>n.o.express&&n.o.type==='car'&&n.o.dir===dir);
  let lead=traffic.find(n=>n.o.id===state.targetId);
  if(state.phase==='idle'){
   if(room<730||c.v<16||abs(r-right)>.48||trip.laneMove)return;
   for(const n of traffic){
    if(n.s>0&&abs(n.o.roadR*dir-right)<1.65&&(!lead||n.s<lead.s))lead=n;
   }
   if(!lead||lead.clear<10||lead.clear>139||lead.o.v<8||lead.o.indicator===-1||
      cruise-lead.o.v<(trip.ahead?.prepare?1.6:3.3)||room<280+cruise*(lead.clear+36)/(cruise-lead.o.v))return;
   state.targetId=lead.o.id;
   phase('waiting');
  }
  const outward=['waiting','signalLeft','left'].includes(state.phase);
  if(lead)stillAhead=lead.s<-(c.length+lead.o.length)*.5;
  // A second car moving back to the outside lane can close our return
  // slot near an exit. If that slot is growing, follow its front edge
  // instead of sprinting past another car and then braking at the taper.
  if(weather&&!outward&&lead&&deadline-trip.s<30*cruise&&lead.s<20){
   const front=traffic.filter(n=>n.s>max(12,lead.s+12)&&occupies(n.o,dir,right))
    .sort((a,b)=>a.s-b.s)[0];
   if(front&&front.o.v>lead.o.v+1&&front.clear<cruise*3.5){
    const desired=2.6+profile.headway*front.o.v;
    state.cap=min(state.cap,max(c.v-.8,front.o.v+.25*(front.clear-desired)));
   }
  }
  const observe=rearPrediction&&rear.begin(dt,c,outward?'left':'right',trip.wet);
  const wait=state.phase==='waiting'?max(0,observeTime-openTime)+signalTime:
   state.phase==='signalLeft'?max(0,signalTime-elapsed):0;
  const preparing=state.phase==='waiting'||state.phase==='signalLeft';
  const previous=passer;
  if(yieldFollow&&outward)passer=passingCar(traffic,c,passer,trip.wet,dt);
  const gaps=laneGap(traffic,c,outward?left:right,trip.wet,observe,passer,wait,yieldFollow&&preparing);
  if(state.phase==='left'&&trip.ahead?.hold)gaps.reason||=trip.ahead.reason;
  // A disappearing tail is not evidence that the driver has moved away.
  // Discard time credit for that opening, including any ongoing signal.
  if(previous&&!passer&&previous.s<2*c.v&&!traffic.some(n=>n.o.id===previous.id))
   gaps.reason||='快车观测中断';
  if(state.phase==='waiting'||state.phase==='signalLeft'){
   state.reserve=recoveryRoom(traffic,c,trip.wet,profile,wait,!gaps.reason);
   const cmp=state.reserve.comparison;
   state.warning=cmp&&cmp.stayGap<0&&!cmp.keepPlan?'后车逼近 · 退路紧张':'';
   gaps.reason||=state.reserve.reason;
  }
  // A forecast can only veto an otherwise open gap. During lateral
  // motion never steer back solely on a forecast into an occupied lane.
  if(!gaps.reason&&gaps.trend?.block){
   const moving=state.phase==='left'||state.phase==='right';
   // When moving left, an ordinary following distance to the slow lead
   // may be shorter than a fresh merge requires. Check the actual unwind.
   let conflict=false;
   if(moving&&outward){
    const room=recoveryRoom(traffic,c,trip.wet,profile,0,false);
    conflict=!!room.reason;
   }else if(moving)conflict=!!laneGap(traffic,c,left,trip.wet).reason;
   if(!conflict)gaps.reason='后车加速 · 空隙将收窄';
  }
  Object.assign(state,gaps);
  // When reduced visibility removes the speed advantage, leave the
  // overtaken car ahead and find a return gap behind it. A following car
  // in our lane vetoes optional slowing. Never waive right-lane checks.
  if(state.phase==='passing'&&lead&&weather&&abs(lead.o.roadR*dir-right)<1.6){
   // Let an existing speed difference finish opening a gap. Only fall
   // back after that advantage has faded and a return ahead is blocked.
   const abreast=c.v<=lead.o.v+.3&&(!cleared||!!gaps.reason);
   if(weather.ceiling<=lead.o.v+1.25&&abreast)fallBack=true;
   if(cleared&&stillAhead&&!gaps.reason&&lead.o.v<=weather.ceiling)fallBack=false;
  }
  if(fallBack&&lead){
   const rearClose=traffic.some(n=>n.s<0&&occupies(n.o,dir,left)&&-n.s<rearNeed(c.v,n.o.v,trip.wet));
   if(!rearClose&&lead.s<c.v*profile.headway+8)
    state.cap=max(c.v-.55,lead.o.v-4,0);
   if(lead.s>0&&lead.clear<c.v*profile.headway)state.reason||='等待右道跟车距离';
  }
  const ready=!state.reason;
  if(ready&&state.reserve?.comparison?.keepPlan)state.reason='后车逼近 · 保留左移';
  openTime=ready?openTime+dt:0;
  function startMove(to){
   start=trip.s;
   span=moveSpan(c.v,trip.wet)*(to===right&&proactive?1.15:1);
   if(to===left)deadline=trip.s+room;
   shape(trip,to,span,deadline-trip.s);
   phase(to===left?'left':'right');
   trip.shifts++;trip.log(state.label);
  }
  const changed=outward&&(!lead||lead.s<6||lead.o.indicator===-1||
   abs(lead.o.roadR*dir-right)>1.38||cruise-lead.o.v<(trip.ahead?.prepare?1.5:2.25));
  // Launch only into a generous opening, never as a reaction to pressure
  // from behind. A new veto cancels preparation and requires fresh evidence.
  if(proactive&&outward){
   const lateral=state.phase==='left';
   const progress=lateral?clamp((trip.s-start)/span,0,1):0;
   // Time-equivalent margins for an optional acceleration: 2.6 s
   // behind, at least 1.4 s above the instantaneous closing threshold.
   const openRear=(gaps.rearGap??Infinity)>=2.6*c.v&&(gaps.trend?.margin??Infinity)>=1.4*c.v;
   const begin=state.phase==='waiting'&&ready&&openRear&&(state.reserve?.rear??Infinity)>c.v*.5&&
    (gaps.frontGap??Infinity)>cruise*4&&c.v>16&&c.v<cruise;
   if(changed||lead.slowing||lead.decel>1||(!ready&&!lateral)||lateral&&abs(lead.o.roadR-c.roadR)>2.15)state.approach=null;
   else if(begin||state.approach){
    const speed=approachSpeed(lead,c,cruise,trip.wet,profile,wait,progress);
    state.approach=(state.approach||speed>=c.v+.45)?{id:lead.o.id,speed}:null;
   }
   const assess=preparing&&!openRear&&gaps.trend?.speed>=c.v-.5&&gaps.frontGap==null;
   const glide=yieldFollow&&!state.approach&&!changed&&!lead.slowing&&(lead.decel??0)<=.6&&
    (preparing&&passer||assess||state.glide)&&abs(lead.o.roadR-c.roadR)<=2.15;
   state.glide=glide?yieldPlan(lead,c,trip.wet,profile,cruise,wait,progress,
    ready&&(lateral||state.phase==='signalLeft'&&(passer?.s>0||gaps.trend?.status==='yield'))):null;
  }
  if(state.phase==='waiting'||state.phase==='signalLeft'){
   if(changed||c.v<12||room<max(650,210+cruise*(lead.clear+30)/max(2,cruise-lead.o.v))){
    phase('cancel',room<650?'临近出口':'前车状态改变');return;
   }
   if(state.phase==='waiting'){
    state.label=state.approach?'提速准备超车':state.glide?'收油观察':labels.waiting;
    if(ready&&openTime>observeTime)phase('signalLeft');
   }else if(!ready){
    phase('waiting',gaps.reason);
    if(gaps.trend?.block)trip.log('撤销左转灯 · '+gaps.reason,null,gaps.trend);
   }
   else if(elapsed>=signalTime)startMove(left);
   return;
  }
  if(state.phase==='left'||state.phase==='right'){
   state.progress=clamp((trip.s-start)/span,0,1);
   // A leader braking hard just as steering starts can leave us
   // stopped across the lane line. Hold the original lane only while
   // still centred and with a clear rear escape corridor.
   const holdLane=proactive&&outward&&state.progress<.08&&lead?.decel>3&&
    abs(r-right)<.1&&!traffic.some(n=>n.s<0&&occupies(n.o,dir,right)&&-n.s<n.o.v*2+10);
   if((!ready||changed||holdLane)&&state.progress<abortProgress){
    // Before reaching the lane line there is room to blend back. Later
    // an abrupt reversal would itself endanger both lanes.
    shape(trip,outward?right:left,unwindSpan,deadline-trip.s,true);
    state.unwind=1;
    if(gaps.trend?.block)trip.log('提前撤回 · '+gaps.reason,null,gaps.trend);
    phase(outward?'cancel':'passing',gaps.reason||(holdLane?'前车急刹':'前车状态改变'));
    return;
   }
   if(state.progress===1&&abs(r-state.to)<.42){
    if(outward)phase('passing');
    else{
     const passed=cleared&&stillAhead;
     if(passed)state.completed++;
     phase(passed?'done':'cancel',passed?'':'返回原车道');
     trip.log(state.label);
    }
   }
   return;
  }
  // Keep the left lane until the entire slower car is behind, then ask
  // for a fresh gap. A disappearing target never counts as an overtake.
  missing=lead?0:missing+dt;
  if(lead&&lead.s<-(c.length+lead.o.length)*.5-25)cleared=true;
  if(state.phase==='passing')state.label=fallBack?'降速寻找回归空隙':lead&&lead.s>0&&abs(lead.o.roadR*dir-left)<1.65?
   '内道跟车':cleared?'寻找回归空隙':labels.passing;
  const leftSpace=deadline-trip.s;
  const returnNow=(fallBack?lead?.s>0:cleared)||missing>1||leftSpace<400;
  if(leftSpace<300&&!ready)state.cap=Math.sqrt(4*max(0,leftSpace-176));
  if(state.phase==='signalRight'){
   if(!ready){
    phase('passing',gaps.reason);
    if(gaps.trend?.block)trip.log('撤销右转灯 · '+gaps.reason,null,gaps.trend);
   }
   else if(elapsed>=signalTime)startMove(right);
  }else if(returnNow&&ready&&openTime>.45)phase('signalRight');
 }
 return state;
}
