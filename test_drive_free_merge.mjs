// No scenarios or injected actors. This exercises an ordinary motorway drive.
import assert from 'node:assert/strict';
import {selectChassis} from './web/drive_dynamics.js';
import {makeNet} from './web/drive_net.js';
import {makeTraffic} from './web/drive_traffic.js';
import {RoadTrip} from './web/drive_sim.js';

const dt=1/60,net=makeNet();
for(const model of ['2025','2027']){
 selectChassis(model);
 const t=new RoadTrip(net,23,'highway'),traffic=makeTraffic(null,net);
 let first,signal,entry,id;
 for(let i=0;i<111*60;i++){
  traffic.update(dt,t.time,t.car);
  t.tick(dt,traffic.actors);
  const a=t.intent;
  assert.equal(t.contacts,0);
  if(!a)continue;
  if(a.stage==='亮灯'&&!signal){
   signal=t.time;
   assert.notEqual(t.action,'预判让行');
  }
  if(t.action==='预判让行'&&!first){
   id=a.id;first=t.time;
   // A separate challenge can be run from a moving motorway at this instant.
   const actors=traffic.actors.slice(),poses=structuredClone(actors);
   traffic.setEncounter(()=>[],[],{x:0,z:0});
   for(let j=0;j<60;j++)traffic.update(dt,j*dt,t.car);
   assert.equal(traffic.actors.length,0);
   traffic.setEncounter(null);
   assert.deepEqual(traffic.actors,poses);
   assert.ok(actors.every((o,k)=>o===traffic.actors[k]));
  }
  if(first&&a.id===id&&!entry){
   if(a.entered)entry=t.time;
   else{
    assert.equal(t.action,'预判让行','do not reapply throttle in the middle of a cut-in');
    assert.ok(t.car.accel<=.05);
   }
  }
 }
 assert.ok(signal>0&&first>signal&&entry>first+.4);
 console.log({model,signal,first,entry});
}

