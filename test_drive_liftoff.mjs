// Closed-throttle regression. Run with node --test test_drive_liftoff*.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {writeFileSync,mkdirSync} from 'node:fs';
import {advanceVehicle,resetDynamics,selectChassis,runLiftOff,overrunTorqueAt} from './web/drive_dynamics.js';
const hz=60,make=kmh=>resetDynamics({v:kmh/3.6,x:0,y:0,z:0,yaw:0,steer:0,gear:1,accel:0});
const step=(c,gas=0,brake=0,cmd=null)=>advanceVehicle(c,1/hz,0,gas,brake,cmd,false,'road','flat');
const near=(actual,want,eps=1e-7)=>assert.ok(Math.abs(actual-want)<=eps,actual+' != '+want);
selectChassis('2025');

test('wind stays quadratic, lift is a front-axle load and fades at idle',()=>{
 const slow=make(85),fast=make(170);
 for(const c of [slow,fast])step(c);
 near(fast.aeroN,4*slow.aeroN);
 near(fast.rollingN,slow.rollingN);near(fast.rollingN,.16*1560);
 near(overrunTorqueAt(900),0);
 assert.ok(overrunTorqueAt(1500)<overrunTorqueAt(3500)&&overrunTorqueAt(3500)<overrunTorqueAt(5300));
 for(let i=0;i<hz;i++)step(fast);
 const rpm=fast.rpm;step(fast);
 near(fast.overrunN,overrunTorqueAt(rpm)*fast.transferRatio/(.32705*.91));
 near(fast.wheelFx[0],-fast.overrunN/2);near(fast.wheelFx[1],fast.wheelFx[0]);
 near(fast.wheelFx[2],0);near(fast.wheelFx[3],0);
 near(-fast.accel*1560,fast.aeroN+fast.rollingN+fast.overrunN,1);
 const crawl=make(6);
 for(let i=0;i<15*hz;i++){step(crawl);near(crawl.overrunN,0);assert.ok(crawl.v>=0)}
 near(crawl.v,0);near(crawl.rpm,820);
});

test('getting back on the gas after a lift does not create rear braking',()=>{
 for(const kmh of [60,120,170]){
  const c=make(kmh);
  for(let i=0;i<hz;i++)step(c);
  assert.ok(c.overrunN>0);
  for(let i=0;i<hz;i++){
   step(c,.5);
   near(c.wheelFx[2],0);near(c.wheelFx[3],0);near(c.braking,0);
  }
  // In D7 half throttle may still be short of the road load at 170.
  near(c.overrunN,0);assert.ok(c.wheelTorque>0&&c.wheelFx[0]>0);
  near(c.accel*1560,c.wheelTorque/.32705-c.aeroN-c.rollingN,1);
  for(let i=0;i<hz/2;i++)step(c,0,.25);
  assert.ok(c.overrunN>0&&c.wheelFx.every(x=>x<0));
  near(c.braking,.25);
  resetDynamics(c);near(c.overrunN,0);near(c.liftHold,0);
 }
});

test('speed control budgets engine braking within the requested deceleration',()=>{
 const c=make(170);
 for(let i=0;i<hz;i++)step(c,0,0,0);
 near(c.v,170/3.6);near(c.overrunN,0);
 for(let i=0;i<20;i++)step(c,0,0,-.80);
 near(c.accel,-.80);near(c.braking,0);assert.ok(c.overrunN>0);
 for(let i=0;i<20;i++)step(c,0,0,-2);
 near(c.accel,-2);assert.ok(c.overrunN>0&&c.braking>0);
});

test('measured crossings use the WOT gear history and grade, without a brake pedal',()=>{
 const runs=[];
 for(const speed of [170,120]){
  const group=[.03,0,-.03].map(grade=>runLiftOff({grade,speed}));
  const [up,level,down]=group.map(t=>t.crossing.time);
  assert.ok(up<level&&level<down);
  assert.ok(speed===170?level>20&&level<20.5:level>10&&level<10.6);
  for(const {grade,frames,target,crossing} of group){
   const first=frames[0],i=Math.round(crossing.time*hz);
   assert.equal(frames.length,2401);near(first.v*3.6,speed);
   assert.ok(first.throttle===1&&first.driveGear===(speed===170?5:4));
   assert.ok(frames[60].driveGear===first.driveGear&&frames[180].driveGear===7);
   assert.ok(frames[i-1].v*3.6>target&&frames[i].v*3.6<=target);
   near(crossing.distance,frames[i].bodyDistance);
   for(let j=1;j<frames.length;j++){
    const f=frames[j];near(f.braking,0);near(f.throttle,0);
    near(f.gradeN,grade*9.81*1560/Math.hypot(1,grade));
    assert.ok(f.v<frames[j-1].v&&f.overrunN>=0&&f.bodyDistance>frames[j-1].bodyDistance);
   }
   runs.push({speed,target,grade,crossing,columns:['s','kmh','gear','rpm','aeroN','rollingN','gradeN','overrunN','mps2'],
    trace:frames.filter((_,j)=>j%6===0).map(f=>[f.time,f.v*3.6,f.driveGear,f.rpm,f.aeroN,f.rollingN,f.gradeN,f.overrunN,f.accel].map(x=>+x.toFixed(4)))});
  }
 }
 mkdirSync(new URL('build/',import.meta.url),{recursive:true});
 writeFileSync(new URL('build/drive-liftoff-2025.json',import.meta.url),JSON.stringify({model:'2025',simHz:hz,traceHz:10,runs},null,1));
});

