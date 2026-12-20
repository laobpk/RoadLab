// Real highway controller, traffic motion, tyres and contact geometry at 60 Hz.
// Trigger by observed bumper clearance or manoeuvre phase, never a replay time.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {resetDynamics,selectChassis} from './web/drive_dynamics.js';
import {makePassTraffic} from './web/drive_passing.js';

const net=makeNet(),road=net.express,dt=1/60;
function launch({model,dir,wet},context){
 selectChassis(model);
 const trip=new RoadTrip(net,34,'highway'),car=trip.car,state=trip.passing;
 const s=dir>0?road.entry+1275:road.exit-1275,p=road.at(s,6.1*dir);
 Object.assign(car,{x:p.x,y:p.y,z:p.z,roadS:s,roadR:p.r,dir,yaw:p.yaw+(dir<0?Math.PI:0),
  grade:dir*p.grade/(1-p.k*p.r),v:31,gear:1});
 resetDynamics(car);
 trip.wet=wet;
 trip.navigate(dir>0?34:32);
 const flow=makePassTraffic(road,car,true,82),fleet=flow(0,0,car),[lead,fast]=fleet;
 const gap=o=>(o.roadS-car.roadS)*dir-(car.length+o.length)/2-car.centerForward;
 const tag=`${context} ${model} dir=${dir} wet=${wet}`;
 function step(){
  trip.tick(dt,flow(dt,trip.time,car));
  if(trip.contacts)assert.fail(`${tag} hit ${trip.lastContact.id} at ${trip.time.toFixed(2)} s`);
  assert.equal(car.dir,dir,tag);
 }
 return {trip,car,state,lead,fast,fleet,gap,step,tag};
}
function everyRoad(check){
 for(const model of ['2025','2027'])for(const dir of [1,-1])for(const wet of [false,true])
  check({model,dir,wet});
}

test('let both fast cars by, then follow the second with space regardless of actor order',()=>{
 for(const reverse of [false,true])everyRoad(options=>{
  const {trip,car,state,fast,fleet,gap,step,tag}=launch(options,'pair');
  const second={...fast,id:'next-fast',roadS:fast.roadS-options.dir*54};
  fleet.push(second);
  if(reverse)fleet.reverse();
  let between=0,entered=false;
  for(let i=0;i<36*60&&!state.completed;i++){
   step();
   if(gap(second)<=0){
    if(gap(fast)>0)between++;
    assert.equal(trip.shifts,0,tag);
    assert.ok(car.roadR*options.dir>5.65,tag);
   }
   // Check physical entry separately from the turn signal and first
   // steering input. A pass cannot succeed by simply waiting forever.
   if(Math.abs(car.roadR-second.roadR)<2.1){
    assert.ok(gap(second)>18,tag);
    entered=true;
   }
  }
  assert.ok(between>=60&&entered,tag);
  assert.equal(state.completed,1,tag);
 });
});

// In separate runs stop the fast car or the original slow leader. Vary
// the brake onset around the instant of clearance, then around the first
// steering input and the boundary where a turn can no longer be reversed.
function stopRun(options,who,trigger,delay){
 const {car,state,lead,fast,gap,step,tag}=launch(options,`${who} ${trigger}+${delay}`);
 const stopping=who==='fast'?fast:lead;
 const decel=options.wet?5.8:9.5;
 const ready=()=>trigger==='alongside'?gap(fast)>=-8:
  trigger==='clear'?gap(fast)>=0:trigger==='committed'?state.phase==='left'&&state.progress>=.35:
  state.phase===trigger;
 for(let i=0;i<15*60&&!ready();i++)step();
 assert.ok(ready(),tag);
 for(let i=0;i<delay;i++)step();
 const early=who==='lead'&&['waiting','signalLeft'].includes(state.phase);
 let peak=0;
 stopping.braking=true;
 for(let i=0;i<21*60;i++){
  stopping.v=Math.max(0,stopping.v-decel*dt);
  step();
  peak=Math.max(peak,car.braking);
  if(early){
   assert.ok(car.roadR*options.dir>5.6,tag);
   assert.ok(gap(lead)>0,tag);
  }
  // A braking car still alongside must not be treated as moving away.
  if(who==='fast'&&(trigger==='alongside'||trigger==='clear')&&Math.abs(fast.roadS-car.roadS)<15)
   assert.ok(car.roadR*options.dir>5.6,tag);
  if(i>8*60&&car.v===0&&stopping.v===0)break;
 }
 assert.equal(stopping.v,0,tag);
 if(early)assert.ok(peak>.15&&car.v<.1,tag);
 if(who==='fast'&&trigger==='committed')
  assert.ok(peak>.15&&car.v<.1&&gap(fast)>0,tag);
}

for(const who of ['fast','lead']){
 test(who+' brakes to a standstill during a yield or the subsequent merge',()=>{
  const delays=process.argv.includes('--stress')?
   Array.from({length:41},(_,i)=>i*3):[0,24,66];
  everyRoad(options=>{
   for(const trigger of ['alongside','clear','signalLeft','committed'])
    stopRun(options,who,trigger,trigger==='signalLeft'?15:0);
   for(const delay of delays)stopRun(options,who,'left',delay);
  });
 });
}
