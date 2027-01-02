import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './web/three.js';
import {makeNet} from './web/drive_net.js';
import {makeTraffic} from './web/drive_traffic.js';
import {RoadTrip} from './web/drive_sim.js';
import {createPassTrial} from './web/drive_overtake.js';
import {selectChassis} from './web/drive_dynamics.js';

const net=makeNet(),dt=1/60;
test('faults affect both rear lights and the centre stop lamp in the actual instance buffers',()=>{
 const scene=new T.Scene(),traffic=makeTraffic(scene,net);
 const car={x:0,z:0,yaw:0,type:'car',v:20};
 traffic.setEncounter(()=>[car],[car],car);
 function lamps(braking,brakeLamp,time=0){
  Object.assign(car,{braking,brakeLamp});
  traffic.render(time);
  const colors=[],rgb=new T.Color();
  scene.traverse(b=>{
   if(!b.isInstancedMesh||!b.instanceColor||!b.material.isMeshBasicMaterial)return;
   for(let i=0;i<b.count;i++){
    b.getColorAt(i,rgb);
    if(rgb.r>rgb.g*2)colors.push(rgb.getHex());
   }
  });
  assert.equal(car.braking,braking);
  return colors;
 }
 const dim=lamps(false),lit=lamps(true);
 assert.equal(dim.length,2);
 assert.equal(lit.length,3);
 assert.ok(dim.every(c=>!lit.includes(c)));
 assert.deepEqual(lamps(false,'stuck-on'),lit);
 assert.deepEqual(lamps(true,'failed'),dim);
 assert.deepEqual(lamps(false,'flicker',.1),lit);
 assert.deepEqual(lamps(true,'flicker',.3),dim);
 assert.deepEqual(lamps(false,'flicker',.1),lit);
});

function run(wet,stop,brakeLamp,wrongCommand=false){
 const trip=new RoadTrip(net,34,'highway'),car=trip.car;
 const trial=createPassTrial(trip,{reaction:'follow',front:82,wet}),lead=trial.initial[0];
 lead.v=120/3.6;lead.brakeLamp=brakeLamp;
 const frames=[];
 let peak=0;
 for(let i=0;i<(stop?18:5)*60;i++){
  const slowing=stop&&i>=30;
  if(slowing)lead.v=Math.max(0,lead.v-dt*(wet?5.8:9.5));
  // Also contradict the underlying command, catching any direct planner read.
  lead.braking=wrongCommand?!slowing:slowing;
  trip.tick(dt,trial.update(dt,trip.time,car),{},trial.config.profile);
  const gap=lead.roadS-car.roadS-(lead.length+car.length)/2-car.centerForward;
  assert.ok(gap>0);
  peak=Math.max(peak,car.braking);
  frames.push([lead.roadS,lead.v,car.roadS,car.roadR,car.v,car.throttle,car.braking,trip.action]);
 }
 assert.equal(trip.contacts,0);
 if(stop)assert.ok(peak>.15&&car.v<.1);
 else assert.ok(peak<1e-6);
 return frames;
}

for(const stop of [false,true]){
 test('identical 60 Hz control with normal, stuck, failed and flickering stop lamps, lead '+(stop?'stops':'cruises'),()=>{
  for(const model of ['2025','2027'])for(const wet of [false,true]){
   selectChassis(model);
   const reference=run(wet,stop);
   for(const mode of ['stuck-on','failed','flicker']){
    assert.deepEqual(run(wet,stop,mode),reference);
   }
   assert.deepEqual(run(wet,stop,undefined,true),reference);
  }
 });
}
