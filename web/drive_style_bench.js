// Recreate the route, dynamics and actors on every run. No live trip,
// recorder, input device, scene or profile selection is touched here.
import {makeNet} from './drive_net.js';
import {RoadTrip} from './drive_sim.js';
import {resetDynamics} from './drive_dynamics.js';
import {makeTraffic} from './drive_traffic.js';

const dt=1/60;
function bridgeTraffic(road,car){
 // One lead car on the same lane, independent of ego actions. Cruise at
 // 90 km/h, slow to 72, then recover to 99. Integrate along the lane arc.
 const lead={id:'style-lead',zone:'highway',type:'car',express:true,dir:1,
  width:1.86,length:4.5,roadS:car.roadS+78,roadR:car.roadR,v:25};
 const ramp=(t,start)=>Math.min(1,Math.max(0,(t-start)/6));
 return {actors:[lead],update(h,t){
  const v=25-5*ramp(t+h,12)+7.5*ramp(t+h,25);
  const prev=road.at(lead.roadS,lead.roadR);
  lead.roadS+=h*(lead.v+v)*.5/Math.hypot(1-prev.k*prev.r,prev.grade);
  const {x,y,z,yaw,grade,k,r}=road.at(lead.roadS,lead.roadR);
  Object.assign(lead,{x,y,z,yaw,grade:grade/(1-k*r),braking:v<lead.v,v});
 }};
}

// Five speed samples per second in km/h, with a sample at t=0. Mountain
// and bridge runs end at a station, without requesting a stop on the road.
export async function styleTrial(profile,canceled=()=>false,context='city',wet=false){
 if(canceled())return null;
 if(!['city','mountain','highway'].includes(context))throw Error('未知的试跑路段');
 const net=makeNet(),city=context==='city',highway=context==='highway';
 const trip=new RoadTrip(net,net.places.find(p=>p.kind==='park').node,highway?'bridge':context);
 const car=trip.car,finish=city?null:car.roadS+(highway?1080:1600);
 trip.wet=wet;
 if(highway){car.v=70/3.6;resetDynamics(car);trip.passingEnabled=false}
 const traffic=city?makeTraffic(null,net):highway?bridgeTraffic(net.express,car):null;
 const speed=[car.v*3.6],actors=traffic?.actors??[];
 let braking=0,peakSpeed=speed[0],arrived=false,minimumGap=null;
 const params={...profile};
 let slice=performance.now();
 for(let i=1;i<=240*60&&!arrived;i++){
  traffic?.update(dt,trip.time,car);
  trip.tick(dt,actors,{},params);
  braking=Math.max(braking,-car.accel);
  peakSpeed=Math.max(peakSpeed,car.v*3.6);
  if(trip.gap!=null)minimumGap=Math.min(minimumGap??Infinity,trip.gap);
  if(i%12===0)speed.push(car.v*3.6);
  arrived=city?trip.arrived:car.roadS>=finish;
  if(i%30===0&&(i%600===0||performance.now()-slice>=12)){
   await new Promise(resolve=>setTimeout(resolve,0));
   if(canceled())return null;
   slice=performance.now();
  }
 }
 return {time:trip.time,arrived,contacts:trip.contacts,reds:trip.reds,braking,speed,
  distance:trip.meters,peakSpeed,minimumGap};
}
