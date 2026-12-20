// Instrumented, isolated motorway encounters. The NPC makes its choice from
// the live opening. Counterfactual runs then reuse the observed 60 Hz poses.
import {RoadTrip,standard} from './drive_sim.js';
import {resetDynamics,chassisSpec} from './drive_dynamics.js';
import {clamp} from './drive_net.js';

export const seconds=14, hz=60;
export const cases=[
 {id:'decisive',title:'果断并入',tag:'提前打灯',why:'右前车想进快车道。它愿意接受较小的后方空隙。',delay:2.18,span:2.86,signal:.86,room:6,patience:.45},
 {id:'silent',title:'突然切入',tag:'没有打灯',why:'没有转向灯提示。观察黄车横移，判断它何时会压线。',delay:2.52,span:2.48,signal:null,room:4,patience:.35},
 {id:'unsure',title:'试探回撤',tag:'先靠线再决定',why:'黄车先向左试探。空隙够大时它会继续并入，否则会退回右道。',delay:1.78,span:3.3,signal:.94,room:15,patience:1.25,probe:.70},
 {id:'patient',title:'谨慎等待',tag:'大间距偏好',why:'黄车会打灯等机会。若间距不足，它将留在原车道。',delay:2.35,span:3.85,signal:.9,room:23,patience:1.45},
 {id:'parallel',title:'并行对照',tag:'无变道意图',why:'黄车保持原车道。观察自车从左侧超过它时，有没有多余的制动。',delay:Infinity,span:3.2,signal:null}
];
export const driveModes={predict:'预判让行',react:'入道响应',human:'人工驾驶',mixed:'人机接管'};
const dt=1/hz,round=(x,n=3)=>+x.toFixed(n);
const ease=p=>p*p*p*(10+p*(-15+6*p));
const speed=120/3.6,otherSpeed=93/3.6;
function placement(road,s,r,rate=0){
 const p=road.at(s,r),forward=Math.sqrt(Math.max(.01,otherSpeed**2-rate**2));
 const tangent=1-p.k*r,slope=p.grade/tangent;
 const yaw=p.yaw+Math.atan2(rate,forward/Math.hypot(1,slope));
 return {x:p.x,y:p.y,z:p.z,grade:slope*Math.cos(yaw-p.yaw),yaw,roadS:s,roadR:r,dir:1};
}
function begin(trip,mode,config){
 trip.passingEnabled=false;
 const road=trip.net.express,s=road.entry+1275;
 const c=trip.car;
 Object.assign(c,placement(road,s,2.45),{v:speed,gear:1,steer:0,accel:0});
 resetDynamics(c);
 trip.wet=config.wet;trip.weather=config.wet?'rain':'sunset';
 trip.setup=config.setup;trip.terrain=config.terrain;
 trip.auto=mode!=='human';trip.anticipate=mode!=='react';
 trip.navigate(34);trip.events.length=0;trip.log('并线试验 · '+driveModes[mode]);
}
function neighbour(road,c,config){
 const spec=cases.find(x=>x.id===config.caseId);
 const dims=(c.length+4.5)*.5+c.centerForward;
 let s=c.roadS+dims+config.gap;
 const a={id:'encounter',zone:'highway',express:true,type:'car',v:otherSpeed,braking:false,
  tint:0xf3ca49,length:4.5,width:1.86,...placement(road,s,6.10),indicator:0};
 let decided=false,commit=false,from=6.10,start=0;
 // The trial uses the same constant longitudinal speed in both reference runs.
 // Lateral position and its first two derivatives match at each segment seam.
 function advance(t,ego){
  const probe=spec.probe||0,duration=probe?1.48:0;
  if(!decided&&t>=spec.delay+duration){
   const gap=s-ego.roadS-dims,closing=Math.max(0,ego.v-otherSpeed);
   const after=gap-closing*spec.span*.5;
   commit=after>spec.room+spec.patience*closing;
   decided=true;start=t;from=6.10-probe;
  }
  const end=commit?2.45:decided?6.10:6.10-probe;
  const span=decided?(commit?spec.span:1.56):duration||1;
  const f=clamp((t-(decided?start:spec.delay))/span,0,1);
  const r=from+(end-from)*ease(f),rate=(end-from)*30*f*f*(1-f)**2/span;
  const p=road.at(s,r);
  s+=dt*Math.sqrt(otherSpeed**2-rate**2)/Math.hypot(1-p.k*r,p.grade);
  const lit=spec.signal!=null&&t>=spec.signal&&(!decided||t<start+(commit?span:.39));
  Object.assign(a,placement(road,s,r,rate),{indicator:lit?-1:0});
  return a;
 }
 return {a,advance};
}

function recorder(trip,mode){
 const frames=[],stats={minGap:null,peakBrake:0,firstYield:null,crossing:null,contact:false,merging:false};
 let auto=false,manual=false,peakJerk=0,lastAccel=0;
 function record(i,a){
  const c=trip.car,t=i/hz,info=trip.intent;
  const x=a.roadS-c.roadS,gap=x-(a.length+c.length)*.5-c.centerForward;
  const same=Math.abs(c.roadR-a.roadR)<(a.width+c.width)*.5;
  const overlap=same&&x>0;
  const reaction=trip.auto?['预判让行','并入跟车','紧急制动'].includes(trip.action):
   c.braking>.03;
  if(i){
   auto||=trip.auto;manual||=!trip.auto;
   stats.peakBrake=Math.max(stats.peakBrake,-c.accel);
   peakJerk=Math.max(peakJerk,Math.abs(c.accel-lastAccel)*hz);
   if(reaction&&c.accel<-.35&&stats.firstYield===null)stats.firstYield=t;
   if(overlap){
    stats.crossing??=t;
    stats.minGap=Math.min(stats.minGap??Infinity,gap);
   }
   stats.contact||=trip.collision;
   stats.merging||=a.roadR<4.275;
  }
  lastAccel=c.accel;
  if(i%6)return;
  frames.push({t:round(t),s:c.roadS,r:a.roadR,egoR:c.roadR,x,gap,v:c.v,u:a.v,
   yaw:c.yaw,targetYaw:a.yaw,steer:c.steer,roll:c.roll,pitch:c.pitch,heave:c.heave,
   rpm:Math.round(c.rpm),gear:c.driveGear,brake:c.braking,accel:c.accel,signal:a.indicator,
   action:trip.action,auto:trip.auto,prediction:info?.score??0,rate:info?.rate??0,
   stage:info?.stage??'观察',eta:info?.eta??null,contact:trip.collision});
 }
 function result(){
  stats.peakJerk=peakJerk;
  for(const key in stats)if(typeof stats[key]==='number')stats[key]=round(stats[key]);
  return {mode:auto&&manual?'mixed':manual?'human':mode==='human'?'predict':mode,frames,stats};
 }
 return {record,result};
}
export function createTrial(trip,options={}){
 const scenario=cases.find(o=>o.id===options.caseId)||cases[0];
 const mode=['react','human'].includes(options.mode)?options.mode:'predict';
 const config={caseId:scenario.id,blind:!!options.blind,wet:!!options.wet,gap:clamp(Number(options.gap)||44,24,74),
  model:chassisSpec.id,setup:trip.setup,terrain:trip.terrain,profile:{...standard,...options.profile}};
 begin(trip,mode,config);
 const npc=neighbour(trip.net.express,trip.car,config),log=recorder(trip,mode);
 const poses=[{...npc.a}],samples=[];
 log.record(0,npc.a);
 let step=0;
 function update(delta,time,ego){
  if(step>=seconds*hz)return [npc.a];
  const a=npc.advance((step+1)*dt,ego);poses.push({...a});
  return [a];
 }
 function after(input){
  log.record(++step,npc.a);
  if(!trip.auto&&input){
   const c=trip.car;
   const clear=npc.a.roadS-c.roadS-(c.length+npc.a.length)*.5-c.centerForward;
   samples.push([step,input.steer,input.gas,input.brake,c.handwheelDeg??null,c.steer,
    c.v,c.accel,c.roadS,c.roadR,clear,npc.a.roadR,npc.a.indicator,trip.collision]);
  }
  return step===seconds*hz;
 }
 function reference(style){
  const shadow=new RoadTrip(trip.net,34,'highway');
  begin(shadow,style,config);
  const log=recorder(shadow,style);
  log.record(0,poses[0]);
  for(let i=1;i<poses.length;i++){
   shadow.tick(dt,[poses[i]],{},config.profile);
   log.record(i,poses[i]);
  }
  return log.result();
 }
 function finish(){
  const actual=log.result(),runs=[actual];
  for(const style of ['predict','react'])if(style!==actual.mode)runs.push(reference(style));
  const result={schema:'roadlab.merge.1',title:scenario.title,mode:actual.mode,config,runs};
  if(samples.length)result.manual={hz,columns:['step','steerInput','gasInput','brakeInput','wheelDeg',
   'tyreRad','speedMps','accelMps2','s','roadR','gapM','targetR','targetIndicator','contact'],samples};
  return result;
 }
 return {config,mode,update,after,finish,actor:npc.a,scenario,get manualCount(){return samples.length}};
}

export function simulate(net,options={}){
 const trip=new RoadTrip(net,34,'highway');
 trip.setup=options.setup??trip.setup;trip.terrain=options.terrain??trip.terrain;
 const trial=createTrial(trip,options);
 for(let i=0;i<hz*seconds;i++){
  const actors=trial.update(dt,trip.time,trip.car);
  trip.tick(dt,actors,{},trial.config.profile);
  if(trial.after())break;
 }
 return trial.finish();
}

// Store one bounded timing difference per accepted manual drive. Compare to
// the default predictor on the same observed traffic, never to a scripted cue.
export function assessLead(result){
 const {stats:s,frames,mode}=result.runs[0];
 const ref=result.runs.find(r=>r.mode==='predict')?.stats.firstYield;
 const skip=reason=>({lead:null,reason});
 if(mode!=='human'||frames.some(f=>f.auto))return skip('含智驾控制，学习需要全程人工');
 if(result.config.profile.mergeLead)return skip('对照已使用个人偏好');
 if(s.contact)return skip('本次发生接触');
 if(!s.merging||s.crossing==null)return skip('黄车未在前方并入');
 if(s.firstYield==null)return skip('未测到制动，滑行不计入让行');
 if(s.minGap==null||s.minGap<4)return skip('最小净距不足 4 米');
 if(s.firstYield>s.crossing+.6)return skip('切入 0.6 秒后才制动');
 if(frames.some(f=>!Number.isFinite(f.egoR)||Math.abs(f.egoR-2.45)>.85))return skip('偏离车道中心超过 0.85 米');
 if(frames.some(f=>f.v<16))return skip('车速曾低于 57.6 km/h');
 if(ref==null)return skip('预判对照未触发让行');
 const cue=frames.find(f=>f.signal||f.rate>.1);
 if(!cue||s.firstYield<cue.t-.05)return skip('在打灯或横移前已制动');
 if(frames.filter(f=>f.brake>.03).length<2)return skip('制动持续时间太短');
 return {lead:round(clamp(ref-s.firstYield,-.5,.5)),reason:''};
}
export const manualLead=result=>assessLead(result).lead;
export function personalLead(values){
 const v=values.filter(x=>Number.isFinite(x)&&Math.abs(x)<=.5).slice(-15).sort((a,b)=>a-b);
 if(v.length<3)return null;
 const i=Math.floor(v.length/2);
 return Math.max(0,(v[i]+v[v.length-1-i])*.5);
}
