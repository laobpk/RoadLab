import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {selectChassis,resetDynamics} from './web/drive_dynamics.js';
import {makePassTraffic} from './web/drive_passing.js';

const net=makeNet(),road=net.express,dt=1/60;
function launch({model='2025',dir=1,wet=false,profile=standard}={}){
 selectChassis(model);
 const trip=new RoadTrip(net,34,'highway'),car=trip.car;
 const s=dir>0?road.entry+1275:road.exit-1275,p=road.at(s,6.1*dir);
 Object.assign(car,{x:p.x,y:p.y,z:p.z,roadS:s,roadR:p.r,dir,yaw:p.yaw+(dir<0?Math.PI:0),
  grade:dir*p.grade/(1-p.k*p.r),v:31,gear:1});
 resetDynamics(car);
 trip.wet=wet;
 trip.navigate(dir>0?34:32);
 const flow=makePassTraffic(road,car,true,82),actors=flow(0,0,car),[lead,rear]=actors;
 Object.assign(rear,{roadS:s-dir*100,v:27});
 flow(0,0,car);
 function insert(lane,distance,speed){
  const o={...lead,id:'intruder',roadS:car.roadS+dir*distance,roadR:dir*lane,v:speed,braking:false};
  actors.push(o);
  return o;
 }
 function step(){
  trip.tick(dt,flow(dt,trip.time,car),{},profile);
  assert.equal(trip.contacts,0,`${model}, dir=${dir}, wet=${wet}, t=${trip.time.toFixed(2)}`);
  if(trip.auto){
   assert.ok(trip.target<=trip.limit+1e-6,'a power request must respect the posted speed');
   assert.ok(car.v<=trip.limit+.05,'actual speed above the limit');
  }
 }
 const state=trip.passing;
 function until(phase,progress=0){
  for(let i=0;i<35*60;i++){
   if(state.phase===phase&&state.progress>=progress)return;
   step();
  }
  assert.fail('did not reach '+phase);
 }
 return {trip,car,state,lead,insert,step,until};
}

// 100 m to a slower left follower permits a positive start. Alternate the
// travel direction so the tests cannot depend on world-left or roadS sign.
function everyRoad(check){
 for(const model of ['2025','2027'])for(const wet of [false,true])for(const dir of [1,-1])
  check({model,wet,dir});
}

test('accelerate into open space without overriding speed limits or stabbing the brakes on return',()=>{
 everyRoad(options=>{
  const {car,state,step,trip}=launch({...options,profile:{...standard,cruise:1.1}});
  let givingGas=false,returning=false,peakBrake=0;
  for(let i=0;i<30*60&&!state.completed;i++){
   step();
   if(state.approach){
    assert.ok(state.approach.speed<=trip.limit+1e-6);
    givingGas||=car.throttle>.35&&car.v>31.3;
   }
   if(state.phase==='right'){
    returning=true;
    peakBrake=Math.max(peakBrake,car.braking);
   }
  }
  assert.ok(givingGas&&returning&&state.completed===1);
  assert.ok(peakBrake<.01,'brake lamps on during an unobstructed return');
  assert.ok(Math.abs(car.roadR*options.dir-6.1)<.42);
 });
});

test('a newly occupied destination cancels the signal and removes the extra power request',()=>{
 everyRoad(options=>{
  const {trip,state,car,insert,step}=launch(options);
  for(let i=0;i<60;i++)step();
  assert.equal(state.phase,'signalLeft');
  assert.ok(state.approach);
  insert(2.45,30,17);
  step();
  assert.equal(state.phase,'waiting');
  assert.equal(state.indicator,0);
  assert.equal(state.approach,null);
  let brake=0;
  for(let i=0;i<120;i++){
   step();
   assert.equal(trip.shifts,0);
   assert.ok(car.roadR*options.dir>5.65);
   brake=Math.max(brake,car.braking);
  }
  assert.ok(brake>.05,'resume normal following before trying to pass again');
 });
});

for(const phase of ['left','right']){
 test('an obstacle in the destination lane after commitment still triggers real braking on '+phase,()=>{
  everyRoad(options=>{
   const {state,trip,car,until,step,insert}=launch(options);
   until(phase,.40);
   assert.equal(state.indicator,phase==='right'?1:-1);
   if(phase==='left')assert.ok(state.approach);
   // The 30% recovery point is behind us. A new car in the destination
   // corridor must be followed even before our centre reaches the lane.
   const obstacle=insert(phase==='right'?6.1:2.45,53,21);
   const before=car.v;
   step();
   assert.equal(state.phase,phase);
   assert.ok(trip.target<before);
   let peak=0;
   for(let i=0;i<6*60;i++){
    step();
    if(i<30)peak=Math.max(peak,car.braking);
    assert.ok((obstacle.roadS-car.roadS)*options.dir>7);
   }
   assert.ok(peak>.1&&car.v<before-4);
   assert.ok(Math.abs(car.roadR-obstacle.roadR)<.5);
  });
 });
}

test('hard braking by the original lead interrupts acceleration and leaves room to stop',()=>{
 everyRoad(options=>{
  const {state,car,lead,step}=launch(options);
  const decel=options.wet?4.8:7;
  for(let i=0;i<(options.wet?96:60);i++)step();
  assert.equal(state.phase,'signalLeft');
  assert.ok(state.approach);
  lead.braking=true;
  let peak=0;
  // Include the final low-speed settling of the gap after the emergency.
  for(let i=0;i<16*60;i++){
   lead.v=Math.max(0,lead.v-decel*dt);
   step();
   if(!i){
    assert.equal(state.approach,null);
    assert.equal(state.indicator,0);
   }
   if(i<60)peak=Math.max(peak,car.braking);
   assert.ok(car.roadR*options.dir>5.6);
  }
  assert.ok(peak>.15&&car.v<.05);
  assert.ok((lead.roadS-car.roadS)*options.dir>(car.length+lead.length)/2);
 });
});

// Dense samples straddle the first steering input. In the full sweep a
// left-lane car is still coming at 27 m/s if we brake across its path.
test('urgent lead stops before, during and after the initial steering input',()=>{
 const full=process.argv.includes('--stress');
 const starts=full?[12,30,60,80,90,96,102,104,106,108,110,
  ...Array.from({length:29},(_,i)=>112+i),150,160,165,175,180,190,195,205,225,240,246]:
  [108,113,126,133,145];
 let runs=0;
 for(const extreme of [false,true])for(const start of starts)everyRoad(options=>{
  const {car,lead,step}=launch(options);
  const decel=options.wet?(extreme?5.8:4.8):(extreme?9.5:7);
  for(let i=0;i<start;i++)step();
  lead.braking=true;
  for(let i=0;i<16*60;i++){
   lead.v=Math.max(0,lead.v-decel*dt);
   step();
   if(i>360&&car.v===0)break;
  }
  runs++;
 });
 assert.equal(runs,full?816:80);
});

test('taking over while accelerating or transferring clears all passing commands',()=>{
 everyRoad(options=>{
  for(const phase of ['signalLeft','left','right']){
   const {state,trip,car,until,step}=launch(options);
   until(phase);
   if(phase!=='right')assert.ok(state.approach);
   assert.ok(trip.toggle(false));
   assert.equal(state.phase,'idle');
   assert.equal(state.indicator,0);
   assert.equal(state.approach,null);
   assert.equal(state.trend,null);
   assert.equal(trip.laneMove,null);
   step();
   assert.equal(trip.action,'人工驾驶');
   assert.equal(car.throttle,0);
  }
 });
});
