// Run the complete production routes, including the lane change before the
// exit and the auxiliary lane taper beyond it. No synthetic vehicles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {selectChassis} from './web/drive_dynamics.js';
import {RoadTrip} from './web/drive_sim.js';
import {makeTraffic} from './web/drive_traffic.js';
import {selectWeather} from './web/drive_weather.js';

const net=makeNet(),dt=1/60;
function traverse(key,density,model){
 selectChassis(model);
 const trip=new RoadTrip(net,34,key),car=trip.car,traffic=makeTraffic(null,net);
 traffic.reset(density,key);
 selectWeather(trip,'water');
 const tag=[key,density,model].join('/');
 let closest=Infinity,responded=false,peakSpeed=0;
 for(let i=0;i<360*60&&!trip.arrived;i++){
  traffic.update(dt,trip.time,car);
  trip.tick(dt,traffic.actors);
  if(trip.contacts)assert.fail(tag+' hit '+trip.lastContact.id+' at '+trip.lastContact.time);
  peakSpeed=Math.max(peakSpeed,car.v);
  const fromExit=car.roadS-net.express.exit;
  if(fromExit< -650)continue;
  for(const a of traffic.actors){
   if(!a.express||a.dir!==car.dir)continue;
   const lateral=Math.abs(a.roadR-car.roadR);
   const gap=car.roadS+car.centerForward-a.roadS;
   if(lateral<2.1)closest=Math.min(closest,Math.abs(gap)-(a.length+car.length)/2);
   // In the sparse bridge run the fast follower closes as we leave the
   // inner lane. In the other runs the hazard is at the narrowing ramp.
   const approaching=key==='bridge'&&density===.5?fromExit< -485:fromExit>=0;
   if(approaching&&gap>0&&gap<90&&lateral>=2.1&&a.braking&&a.yielding)responded=true;
  }
 }
 assert.ok(trip.arrived&&trip.reds===0,tag+' route incomplete');
 assert.ok(peakSpeed*3.6>79&&peakSpeed*3.6<81,tag+' expected standing-water speed');
 assert.ok(responded,tag+' follower did not respond before lane overlap');
 assert.ok(Number.isFinite(closest)&&closest>1,tag+' closest longitudinal clearance '+closest);
}

for(const key of ['bridge','highway'])for(const density of [.5,1])
 test('standing water, '+key+' at density '+density+' allows a fast follower to slow ahead of the merge',()=>{
  for(const model of ['2025','2027'])traverse(key,density,model);
 });

test('damp S7: keep the growing return slot instead of stopping in the passing lane',()=>{
 for(const model of ['2025','2027']){
  selectChassis(model);
  const trip=new RoadTrip(net,34,'highway'),traffic=makeTraffic(null,net);
  traffic.reset(1,'highway');
  selectWeather(trip,'damp');
  let lowest=Infinity;
  for(let i=0;i<230*60&&trip.car.roadS<net.express.exit-250;i++){
   traffic.update(dt,trip.time,trip.car);
   trip.tick(dt,traffic.actors);
   if(['passing','signalRight','right'].includes(trip.passing.phase))lowest=Math.min(lowest,trip.car.v);
  }
  assert.ok(lowest>20&&Number.isFinite(lowest),model+' minimum return speed '+lowest);
  assert.ok(trip.passing.completed>0&&trip.car.roadR>5.5&&!trip.contacts);
 }
});
