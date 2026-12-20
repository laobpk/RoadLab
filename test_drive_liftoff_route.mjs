// Exercise manual pedal input, road projection and pitch on real loop geometry.
import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {resetDynamics,selectChassis} from './web/drive_dynamics.js';

const net=makeNet(),hz=60;
function lift(s,initialKmh){
 const t=new RoadTrip(net,23,'loop'),c=t.car;
 const {x,y,z,yaw,grade}=net.express.at(s,5.4);
 Object.assign(c,{x,y,z,yaw,grade,roadS:s,roadR:5.4,dir:1,v:initialKmh/3.6});
 resetDynamics(c);t.toggle(false);t.navigate(t.goal);
 const tick=gas=>{
  t.tick(1/hz,[],{gas,brake:0,steer:0});
  assert.equal(t.auto,false);assert.equal(t.contacts,0);
  assert.equal(c.braking,0);assert.equal(c.throttle,gas);
  assert.ok(c.roadS>s&&Math.abs(c.roadR-5.4)<.05,'left the straight lane');
 };
 // The calibrated engine takes longer to reach the same lift-off speed.
 for(let i=0;i<10*hz&&c.v*3.6<170;i++)tick(1);
 const start=c.v*3.6,gear=c.driveGear,slope=c.grade;
 assert.ok(start>=170&&start<173);
 for(let i=1;i<=5*hz;i++){
  const prior=c.v;
  tick(0);
  // On the steep grade gravity can exceed unpowered rolling + aero
  // for a few frames while positive actuator effort runs down.
  if(c.v>=prior)assert.ok(i<=6&&slope<-.07&&c.v-prior<.001&&c.overrunN===0);
  assert.ok(c.v>0);
  if(i<=hz)assert.equal(c.driveGear,gear);
  if(i>=hz/2){
   assert.ok(c.overrunN>0);
   assert.ok(Math.abs(c.wheelFx[0]+c.wheelFx[1]+c.overrunN)<1e-5);
   assert.ok(Math.abs(c.wheelFx[2])+Math.abs(c.wheelFx[3])<1e-5);
  }
 }
 assert.equal(c.driveGear,7);
 return {start,gear,slope,end:c.v*3.6};
}

test('manual full-throttle lift on the bridge and downhill approach, 2025 03',()=>{
 selectChassis('2025');
 const bridge=lift(8050,147),descent=lift(4940,167);
 assert.equal(bridge.gear,5);
 assert.ok(Math.abs(bridge.slope)<.002&&descent.slope<-.07);
 // Flat-road speed loss should still match the equivalent studio run.
 // Allow tuning but reject both freewheeling and excessive braking.
 const flatLoss=bridge.start-bridge.end,hillLoss=descent.start-descent.end;
 assert.ok(flatLoss>14.6&&flatLoss<15.4,flatLoss);
 assert.ok(hillLoss>2.5&&hillLoss<3.4,hillLoss);
 console.log('Loop manual lift, km/h after 5 s',{bridge,descent});
});
