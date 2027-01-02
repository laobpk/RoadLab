// Simulator experiment. A positive observation of free pavement must come
// from the sensor model. An empty detection list alone never licenses a pass.
import {stopRoom,reserveRate} from './drive_pace.js';
const {min,max,abs}=Math;
const range=(v,limit)=>Number.isFinite(v)?max(0,min(v,limit)):0;
export function measuredRange(input){
 return {front:range(input?.front,145),rear:range(input?.rear,120),
  verified:input?.verified===true};
}
export function inView(c,o,view){
 if(!o.express||c.roadS==null)return true;
 const s=(o.roadS-c.roadS)*c.dir;
 return s>=-view.rear&&s<=view.front;
}

// Until the vehicle has actually cleared a lane, keep the option to
// stop in it. Limit the rate of spending stopRoom, including under power.
export function aheadBound(c,n,wet){
 const v=c.v,u=n.along;
 const room=stopRoom(n.clear,v,u,wet);
 const {spent,cap}=reserveRate(v,u,n.decel,wet,room);
 return {cap,lift:spent>0&&room-2<spent*1.5};
}

// Examine the outer travel lane beyond its nearest leader, and the
// neighbouring lane independently. No script, brake switch or future speed.
export function scanAhead(c,near,view,dt,previous,cruise,headway){
 const cars=near.filter(n=>n.o.express&&n.o.type==='car'&&n.o.dir===c.dir)
  .sort((a,b)=>a.s-b.s);
 const right=cars.filter(n=>n.s>0&&abs(n.o.roadR*c.dir-6.10)<1.6);
 const left=cars.filter(n=>abs(n.o.roadR*c.dir-2.45)<1.6);
 const lead=right[0],second=right[1];
 const state={view,leader:lead?.o.id,second:second?.o.id,hold:true,lift:false,
  leftRear:left.filter(n=>n.s<=0).at(-1)?.s??null,
  leftFront:left.find(n=>n.s>0)?.s??null,age:0,ids:[]};
 function set(kind,reason){
  state.kind=kind;state.reason=reason;return state;
 }
 if(!lead)return set('unknown','本车道没有可跟踪的前车');
 const v=max(0,c.v);
 const closing=v-lead.along;
 if(lead.decel>3){
  state.lift=true;
  return set('urgent','前车急减速，暂停超车准备');
 }
 const forward=view.verified&&view.front>=max(lead.s+28,v*4);
 const rear=view.rear>=max(65,2.6*v);
 const slowing=n=>n.slowing||n.o.v<cruise-3;
 const neighbour=left.find(n=>n.s>lead.s*.65&&slowing(n));
 const wave=second&&slowing(second)&&neighbour;
 const sample=wave?'wave':!forward?'limited':!rear?'rear':second||neighbour?'occupied':'clear';
 state.ids=wave?[lead.o.id,second.o.id,neighbour.o.id]:[lead.o.id];
 state.sample=sample;
 const continuous=dt>0&&dt<=.1&&previous?.sample===sample&&
  state.ids.every((id,i)=>id!=null&&previous.ids[i]===id);
 state.age=continuous?previous.age+dt:0;
 if(wave){
  if(state.age<.45)return set('observe','核对两车道减速是否持续');
  const u=max(second.along,neighbour.along);
  state.packSpeed=u;
  state.lift=v>u+.65;
  // A distant slowdown alone can only request a lift. Once the immediate
  // leader is also losing speed, project its observed deceleration no
  // further than the faster of the two distant vehicles. Solve the existing
  // following target at horizon h for a constant ego deceleration.
  state.confirm=continuous&&lead.slowing?(previous.confirm||0)+dt:0;
  state.speed=lead.along;
  const recovering=continuous&&lead.along>previous.speed+.5*dt;
  state.follow=state.lift&&closing>0&&!recovering&&(state.confirm>=.45||continuous&&previous.follow===true);
  if(state.follow&&Number.isFinite(lead.clear+lead.decel+headway)){
   const h=1.5,gain=.48;
   const end=min(lead.along,max(u,lead.along-h*lead.decel));
   // If the leader reaches the observed traffic speed partway through
   // the horizon, integrate the remaining time at that speed.
   const slowingFor=lead.decel>0?min(h,(lead.along-end)/lead.decel):0;
   const travel=h*end+slowingFor*(lead.along-end)/2;
   const spare=lead.clear-2.6-headway*v+travel-h*v;
   const target=(v-end-gain*spare)/(h*(1+gain*(headway+h/2)));
   // Keep projecting the now-constant speed when the leader eases
   // off the brake. Dropping the bound abruptly caused a second tap.
   const prior=previous.demand||0;
   // Do not ease the preview brake solely because the extrapolation
   // reached its speed floor while the measured closing rate is rising.
   state.closing=closing;
   const keep=lead.slowing&&closing>previous.closing?min(prior,lead.decel):max(0,prior-dt*1.5);
   state.demand=max(keep,min(2,prior+dt*1.5,target));
  }
  return set('queue','前车以外，两车道均有持续慢行或减速');
 }
 if(!forward){
  // Maintain the ordinary follow and hard-stop bounds. Never infer a
  // hidden queue. Ease off only with support from the immediate leader.
  state.lift=closing>.65&&(lead.slowing||continuous&&previous.lift===true);
  return set('limited','前车以远视野不足，留在原车道');
 }
 if(!rear)return set('rear','左后方观测范围不足，暂缓变道');
 if(second)return set('occupied','前车以远仍有车辆，暂不按单辆慢车处理');
 if(neighbour)return set('occupied','左道前方也有慢车，先看车流变化');
 if(state.age<.5)return set('observe','连续核对前方路面和侧后方');
 state.hold=false;
 // An established view permits earlier preparation only. The original
 // gap, signal duration, abort and return checks still apply.
 state.slowTime=lead.slowing&&continuous?(previous.slowTime||0)+dt:0;
 state.prepare=state.slowTime>=.45&&closing>1.5;
 return set('clear','前方可见范围内未见车队，另查左道间隙');
}
