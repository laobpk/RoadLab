// Identical road and scripted traffic, two independent RoadTrip instances.
// Only this harness can see the future branch. RoadTrip receives current actors.
import {RoadTrip,standard} from './drive_sim.js';
import {resetDynamics} from './drive_dynamics.js';
import {makePassTraffic} from './drive_passing.js';
import {stopRoom} from './drive_pace.js';

export const hz=60, dip=2, fork=3, duration=19;
const dt=1/hz;
function leadAcceleration(kind,step,wet,u){
 if(step<dip*hz||kind==='steady')return 0;
 if(step<fork*hz)return -2;
 if(kind==='stop')return u>0?(wet?-5.8:-9.5):0;
 if(kind==='sustained'&&step<7*hz)return -2;
 if(kind==='sustained'&&step<10*hz)return 0;
 return 1.5;
}

export function runPace(net,{kind='recover',gap=55,wet=false}={},enabled=true){
 const trip=new RoadTrip(net,34,'highway'),road=net.express,c=trip.car;
 const start=road.entry+1275,r=6.1,q=road.at(start,r);
 const v=30,profile={...standard,cruise:v/(120/3.6)};
 Object.assign(c,{roadS:start,roadR:r,x:q.x,y:q.y,z:q.z,yaw:q.yaw,dir:1,
  grade:q.grade/(1-q.k*r),gear:1,v,steer:0,accel:0});
 resetDynamics(c);
 trip.passingEnabled=false;trip.paceEnabled=enabled;
 trip.navigate(34);trip.wet=wet;
 const length=(c.length+4.5)/2+c.centerForward;
 const flow=makePassTraffic(road,c,false,gap+length),lead=flow(0,0,c)[0];
 lead.v=v;
 const frames=[];
 let minGap=Infinity,minReserve=Infinity,lowest=v,peak=0,brakeTime=0,
  firstBrake=null,coastTime=0,variation=0,coasts=0,firstCoast=null,brakes=0;
 function record(i){
  const time=i*dt,clear=lead.roadS-c.roadS-length,room=stopRoom(clear,c.v,lead.v,wet);
  const throttle=c.throttle,brake=c.braking,coast=i>0&&c.v>1&&throttle<1e-6&&brake<1e-6;
  const last=frames.at(-1);
  if(i>0){
   variation+=Math.abs(c.v-last.v);
   peak=Math.max(peak,brake);
   lowest=Math.min(lowest,c.v);
   if(brake>.001){
    firstBrake??=time;brakeTime+=dt;
    if(last.brake<=.001)brakes++;
   }
   if(coast){
    firstCoast??=time;coastTime+=dt;
    if(!last.coast)coasts++;
   }
  }
  minGap=Math.min(minGap,clear);minReserve=Math.min(minReserve,room);
  frames.push({time,v:c.v,u:lead.v,leadBrake:!!last&&lead.v<last.u,clear,room,throttle,brake,coast,s:c.roadS-start,
   action:i?trip.action:'巡航',mode:trip.pace?.mode});
 }
 record(0);
 for(let i=0;i<duration*hz;i++){
  trip.tick(dt,[lead],{},profile);
  const a=leadAcceleration(kind,i,wet,lead.v);
  const next=Math.min(v,Math.max(0,lead.v+a*dt));
  lead.v=(lead.v+next)*.5;
  flow(dt,i*dt,c);
  lead.v=next;
  record(i+1);
  if(trip.contacts)break;
 }
 return {frames,stats:{minGap,minReserve,peak,lowest,brakeTime,brakes,coastTime,coasts,firstCoast,firstBrake,
  variation,metres:frames.at(-1).s,contacts:trip.contacts}};
}
