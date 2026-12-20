import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet,pavementAt,locate} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {resetDynamics,selectChassis} from './web/drive_dynamics.js';

const n=makeNet(),road=n.express;
test('White Sail left turn, last pre-stop sample and a manual restart with no actors',()=>{
 for(const model of ['2025','2027'])for(const stopped of [false,true]){
  selectChassis(model);
  const t=new RoadTrip(n),c=t.car;
  Object.assign(c,n.on(4,5,n.length(4,5)-80,1.8));
  t.navigate(33);t.toggle(false);
  // At 539.367s the 5 Hz record has 9.685 m/s and 32.4% throttle.
  // Reconstruct the heading from the last displacement (no yaw column).
  Object.assign(c,stopped?{x:570.859,z:-464.934,v:0}:{x:570.44,z:-464.684,v:9.685},{yaw:1.05});
  resetDynamics(c);
  for(let step=0;step<(stopped?120:80);step++){
   t.tick(1/60,[],{gas:stopped?1:.324,steer:stopped?0:-.16});
   assert.ok(!t.action.includes('路缘'));
   if(!stopped)assert.ok(c.v>9);
   if(step===10)assert.equal(c.roadS,null);
  }
  assert.equal(t.contacts,0);
  assert.ok(c.x>575&&c.z< -467&&c.v>6);
  if(!stopped)assert.ok(c.roadS>road.length-12&&c.dir===-1);
 }
});
test('city pavement at both mouths, independent of heading and travel direction',()=>{
 for(const [a,b] of [[1,0],[4,5]])for(const r of [-5.4,-1.8,0,1.8,5.4]){
  for(const sign of [-1,1])for(let i=0;i<=100;i++){
   const d=3+i*.25,p=n.on(a,b,n.length(a,b)-d,r);
   p.yaw+=sign*1.4;
   const loc=pavementAt(n,p);
   assert.ok(!loc.outside);
   if(d>9){assert.equal(loc.surface,null);assert.ok(!locate(n,p).dir)}
  }
 }
});
test('replanning on an outer turn lane does not add a second lane width',()=>{
 const trip=new RoadTrip(n);
 Object.assign(trip.car,n.on(34,5,n.length(34,5)-30,5.4));
 trip.navigate(4);
 assert.ok(Math.abs(trip.route.points[0].roadR-5.4)<.01);
});
test('keep city kerb, actual shoulder and express median closed to manual drivers',()=>{
 for(const p of [n.on(4,5,105,8),n.on(1,0,120,-8),road.at(120,7.8),road.at(road.length-70,-11),
                  road.at(road.bridge,.5),road.at(road.bridge,-.2),road.at(road.bridge,10)]){
  assert.ok(pavementAt(n,p).outside,JSON.stringify(p));
 }
 for(const r of [-6.1,2.45])assert.ok(!pavementAt(n,road.at(road.bridge,r)).outside);
});
