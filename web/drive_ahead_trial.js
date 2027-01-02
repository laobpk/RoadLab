// Fixed traffic replay. The choice of scene and all future velocities stay
// here. RoadTrip only sees actors inside the current sensor coverage.
import {RoadTrip,standard} from './drive_sim.js';
import {resetDynamics} from './drive_dynamics.js';
import {makePassTraffic} from './drive_passing.js';
import {stopRoom} from './drive_pace.js';
import {measuredRange,inView} from './drive_ahead.js';

export const hz=60,seconds=30;
const dt=1/hz;
const left=2.45,right=6.1;
export function runAhead(net,{gap=98,kind='open',wet=false,rear=true,
 masked=kind==='masked',stopAt=Infinity,shortAt=Infinity,recoverAt=Infinity}={}){
 const trip=new RoadTrip(net,34,'highway'),road=net.express,c=trip.car;
 const start=road.entry+1275,q=road.at(start,right);
 const cruise=30,profile={...standard,cruise:cruise/(120/3.6)};
 Object.assign(c,{roadS:start,roadR:right,x:q.x,y:q.y,z:q.z,yaw:q.yaw,dir:1,
  grade:q.grade/(1-q.k*right),gear:1,v:cruise,steer:0,accel:0});
 resetDynamics(c);
 trip.passingEnabled=true;trip.aheadEnabled=true;trip.navigate(34);trip.wet=wet;
 const length=(c.length+4.5)/2+c.centerForward;
 const flow=makePassTraffic(road,c,false,gap+length);
 const actors=flow(0,0,c),lead=actors[0];
 lead.v=cruise;
 function add(id,r,s,v){
  actors.push({...lead,id,roadR:r,roadS:start+s,v});
 }
 if(kind==='queue'||kind==='masked'){
  add('far',right,gap+length+42,30);
  add('outer',left,gap+length+28,30);
  add('tail',left,gap+length+68,30);
 }
 if(kind==='rear')add('fast',left,-66,39);
 flow(0,0,c);
 const frames=[],stats={peak:0,firstLift:null,firstBrake:null,signal:null,left:null,back:null,
  lowest:c.v,minGap:Infinity,contacts:0,brakeTime:0,minReserve:Infinity};
 function advance(time){
  const speeds=actors.map((o,i)=>{
   if(o.id==='fast')return o.v;
   const next=!i&&time>=stopAt?Math.max(0,o.v-(wet?5.8:9.5)*dt):
    time>=recoverAt?Math.min(cruise,o.v+2*dt):
    time>=(i ? .5 : 2)?Math.max(20,o.v-2*dt):o.v;
   o.v=(o.v+next)*.5;
   return next;
  });
  flow(dt,time,c);
  actors.forEach((o,i)=>o.v=speeds[i]);
 }
 for(let i=0;i<=hz*seconds;i++){
  const time=i/hz;
  const cutoff=masked||time>=shortAt;
  const coverage=measuredRange({front:cutoff?Math.min(145,Math.max(40,lead.roadS-c.roadS+4)):145,
   rear:rear?120:0,verified:true});
  const vehicles=actors.map(o=>({id:o.id,s:o.roadS-c.roadS,r:o.roadR,v:o.v,seen:inView(c,o,coverage)}));
  const here=vehicles.filter(o=>o.s>0&&Math.abs(o.r-c.roadR)<2.05);
  const closest=here.sort((a,b)=>a.s-b.s)[0];
  const clear=closest?closest.s-length:null;
  const phase=trip.passing.phase;
  const frame={time,vehicles,coverage,clear,s:c.roadS-start,v:c.v,r:c.roadR,
   throttle:c.throttle,brake:c.braking,action:i?trip.action:'巡航',phase,indicator:trip.passing.indicator,
   reason:trip.passing.reason,ahead:trip.ahead};
  frames.push(frame);
  if(closest){
   stats.minGap=Math.min(stats.minGap,clear);
   stats.minReserve=Math.min(stats.minReserve,stopRoom(clear,c.v,closest.v,wet));
  }
  if(i&&c.throttle<.001&&c.braking<=.001&&c.v>1)stats.firstLift??=time;
  if(c.braking>.001){stats.firstBrake??=time;stats.brakeTime+=dt}
  stats.peak=Math.max(stats.peak,c.braking);
  stats.lowest=Math.min(stats.lowest,c.v);
  if(phase==='signalLeft')stats.signal??=time;
  if(phase==='left')stats.left??=time;
  if(trip.passing.completed)stats.back??=time;
  if(trip.contacts||i===hz*seconds)break;
  trip.tick(dt,actors,{coverage},profile);
  advance(time);
 }
 return {frames,stats:{...stats,metres:c.roadS-start,contacts:trip.contacts}};
}
