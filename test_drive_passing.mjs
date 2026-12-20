// Exercise the production steering, observer, traffic and collision checks at 60 Hz.
import assert from 'node:assert/strict';
import {makeNet,axes} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {makeTraffic} from './web/drive_traffic.js';
import {selectChassis,resetDynamics} from './web/drive_dynamics.js';
import {makePassTraffic} from './web/drive_passing.js';

const net=makeNet(),road=net.express,dt=1/60;
function launch({dir=1,wet=false,fast=false,enabled=true,
                 s=dir===1?road.entry+1275:road.exit-1275,goal=dir===1?34:32}={}){
 const trip=new RoadTrip(net,34,'highway'),p=road.at(s,dir*6.1);
 const car=trip.car;
 Object.assign(car,{x:p.x,y:p.y,z:p.z,roadS:s,roadR:p.r,dir,
  yaw:p.yaw+(dir===1?0:Math.PI),grade:p.grade*dir,v:31,gear:1});
 resetDynamics(car);
 trip.wet=wet;trip.passingEnabled=enabled;trip.navigate(goal);
 const flow=makePassTraffic(road,car,fast),actors=flow(0,0,car);
 const step=(edit=all=>all)=>trip.tick(dt,edit(flow(dt,trip.time,car)));
 return {trip,car,actors,step};
}

function run(dir,wet,fast){
 const {trip,car,actors,step}=launch({dir,wet,fast});
 const [lead,rear]=actors;
 assert.equal((lead.roadS-car.roadS)*dir,82);
 if(fast)assert.equal((rear.roadS-car.roadS)*dir,-38);
 const times={};
 let minGap=Infinity,maxError=0;
 for(let i=0;i<32*60&&!trip.passing.completed;i++){
  step();
  const {phase,indicator,progress}=trip.passing;
  times[phase]??=trip.time;
  assert.ok(progress>=0&&progress<=1);
  assert.equal(indicator,['signalLeft','left'].includes(phase)?-1:['signalRight','right'].includes(phase)?1:0);
  assert.equal(trip.laneMove,indicator<0?'left':indicator>0?'right':null);
  if(phase==='waiting'||phase==='signalLeft')assert.ok(car.roadR*dir>5.65);
  if(phase==='left'&&fast){
   const gap=(rear.roadS-car.roadS)*dir-(rear.length+car.length)/2-Math.abs(car.centerForward);
   // The first steering command now tracks a receding tail. Check real
   // clearance there and the full front margin from first body overlap.
   const angle=car.yaw-road.at(car.roadS).yaw;
   const edge=dir*car.roadR-car.width/2-(car.length/2+Math.abs(car.centerForward))*Math.abs(Math.sin(angle));
   assert.ok(gap>18);
   if(edge<=4.275)assert.ok(gap>=Math.max(30,car.v*(wet?1.5:1.15)));
  }
  if(phase==='right'||phase==='signalRight')assert.ok((car.roadS-lead.roadS)*dir>29);
  if(phase==='passing')assert.ok(car.roadR*dir<2.95);
  for(const a of actors){
   if(Math.abs(car.roadR-a.roadR)>2.1)continue;
   minGap=Math.min(minGap,Math.abs(a.roadS-car.roadS)-(a.length+car.length)/2);
  }
  maxError=Math.max(maxError,Math.abs(axes(trip.route.points[trip.i],car).r));
 }
 assert.deepEqual(Object.keys(times),['waiting','signalLeft','left','passing','signalRight','right','done']);
 assert.ok(fast?times.signalLeft>4:times.signalLeft<1);
 assert.ok(times.left-times.signalLeft>1.38&&times.right-times.signalRight>1.38);
 assert.equal(trip.contacts,0);assert.equal(trip.passing.completed,1);
 assert.ok(Math.abs(dir*car.roadR-6.10)<.42&&minGap>18&&maxError<.65);
 return +times.done.toFixed(2);
}

function guardChecks(){
 for(const options of [{s:road.exit-820},{s:road.bridge-715,goal:33},{enabled:false},{cruising:true}]){
  const {trip,car,actors,step}=launch(options);
  if(options.cruising)actors[0].v=32;
  for(let i=0;i<60*7;i++){
   step();assert.equal(trip.passing.phase,'idle');
   assert.ok(car.roadR>5.5);assert.equal(trip.contacts,0);
  }
 }
 // Recheck both ends of the gap even when the indicator is already on.
 for(const distance of [-16,19]){
  const {trip,car,step}=launch();
  for(let i=0;i<60;i++)step();
  assert.equal(trip.passing.phase,'signalLeft');
  const block=makePassTraffic(road,car,true)(0,trip.time,car)[1];
  block.roadS=car.roadS+distance;
  Object.assign(block,road.at(block.roadS,block.roadR));
  step(actors=>[...actors,block]);
  assert.equal(trip.passing.phase,'waiting');
  assert.equal(trip.passing.indicator,0);
  assert.ok((distance<0?trip.passing.rearGap:trip.passing.frontGap)<20);
 }
 // Losing the target early restores the right lane, never awards a pass.
 for(const duration of [1,2.7]){
  const {trip,car,step}=launch();
  for(let i=0;i<duration*60;i++)step();
  assert.equal(trip.passing.phase,duration===1?'signalLeft':'left');
  step(()=>[]);
  assert.equal(trip.passing.phase,'cancel');
  for(let i=0;i<6*60;i++){step(()=>[]);assert.ok(car.roadR>4.275)}
  assert.ok(car.roadR>5.7);assert.equal(trip.passing.completed,0);
 }
 // An abort near the decision boundary must bring the whole body back.
 for(const wet of [false,true]){
  const {trip,car,step}=launch({wet});
  for(let i=0;i<450&&trip.passing.progress<.29;i++)step();
  assert.equal(trip.passing.phase,'left');
  step(()=>[]);assert.equal(trip.passing.phase,'cancel');
  for(let i=0;i<310;i++){
   step(()=>[]);
   const da=car.yaw-road.at(car.roadS).yaw;
   const edge=car.roadR-car.width/2-(car.length/2+Math.abs(car.centerForward))*Math.abs(Math.sin(da));
   assert.ok(edge>4.275&&Math.abs(car.lateral)<5,'lateral recovery '+edge);
  }
 }
 // The original lead accelerates and overtakes us during the return. The
 // completion count must not rely on a clearance latched earlier in the run.
 {
  const {trip,car,actors,step}=launch();
  let tried=false,cancelled=false;
  for(let i=0;i<40*60;i++){
   if(actors[0].v>20||car.roadS-actors[0].roadS>25)actors[0].v=Math.min(40,actors[0].v+4*dt);
   step();
   tried||=trip.passing.phase==='right';
   cancelled||=tried&&trip.passing.phase==='cancel';
  }
  assert.ok(tried&&cancelled&&actors[0].roadS>car.roadS);
  assert.equal(trip.passing.completed,0);assert.equal(trip.contacts,0);
 }
 const {trip,step}=launch();
 for(let i=0;i<150;i++)step();
 assert.equal(trip.passing.phase,'left');
 assert.ok(trip.toggle(false));assert.equal(trip.laneMove,null);
 assert.equal(trip.passing.phase,'idle');assert.equal(trip.passing.indicator,0);
 step();assert.equal(trip.action,'人工驾驶');
}

function ordinaryDrive(){
 const trip=new RoadTrip(net,23,'highway'),traffic=makeTraffic(null,net);
 let yielded=false;
 for(let i=0;i<245*60&&!trip.arrived;i++){
  traffic.update(dt,trip.time,trip.car);
  trip.tick(dt,traffic.actors);
  if(trip.action==='预判让行')yielded=true;
 }
 assert.ok(yielded&&trip.arrived&&trip.passing.completed>0);
 assert.equal(trip.contacts,0);assert.equal(trip.reds,0);
 return trip.passing.completed;
}

for(const model of ['2025','2027']){
 selectChassis(model);
 const seconds=[];
 for(const dir of [1,-1])for(const wet of [false,true])for(const fast of [false,true])
  seconds.push(run(dir,wet,fast));
 guardChecks();
 console.log({model,seconds,ordinaryPasses:ordinaryDrive()});
}
