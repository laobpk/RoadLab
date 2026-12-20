import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet,dist} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {chassisSpec,selectChassis} from './web/drive_dynamics.js';
import {fitShadow,legacyTrack,shadowRecorder,shadowTrial,validTrack} from './web/drive_shadow.js';

const net=makeNet(),road=net.express,dt=1/60;
function point(s,v,r=1.85){
 return {...road.at(s,r),v,gear:1,dir:1,roadS:s,roadR:r,steer:0};
}
function sample(begin=60,brake=false){
 const rec=shadowRecorder(road);
 let s=begin,v=brake?15:8;
 for(let i=0;i<=130;i++){
  const slow=brake&&i>40&&i<=60;
  const prev=v;
  if(slow)v-=.45;
  if(i)s+=.05*(prev+v);
  assert.ok(rec.push(i/10,point(s,v),slow?.6:0));
 }
 return rec.finish();
}
function legacy(begin=60,count=60,dir=1){
 return Array.from({length:count},(_,i)=>{
  const p=point(begin+i*2*dir,10);
  return [i*.2,p.x,p.z,10,0,0,.25,0,null,60/3.6,0,0,0];
 });
}
test('manual drive records a usable first 40 metres and trims waiting before departure',()=>{
 const trip=new RoadTrip(net,23,'mountain'),rec=shadowRecorder(road);
 trip.toggle(false);
 for(let i=0;i<60*11&&rec.distance<46;i++){
  trip.tick(dt,[],{gas:i>=120?.75:0});
  assert.ok(rec.push(trip.time,trip.car,0,trip.collision));
  if(rec.distance<40)assert.equal(rec.finish(),null);
 }
 const data=rec.finish();
 assert.ok(validTrack(road,data));
 assert.ok(data.rows.at(-1)[0]<trip.time-2);
 assert.ok(Math.abs(data.rows[0][1]-60)<.1);
 assert.ok(rec.distance>=40);
});
test('partial tracks are aligned by time for the ghost and by position for all errors',()=>{
 const fit=fitShadow(road,sample(1234));
 assert.ok(fit);
 const pose=fit.pose(5.55),ref=point(1234+8*5.55,8);
 assert.ok(dist(pose,ref)<1e-6&&Math.abs(pose.y-ref.y)<1e-6);
 assert.equal(fit.pose(1000).v,0);
 assert.equal(fit.pose(1000).roadS,fit.last);
 const trial=shadowTrial(fit,false,10);
 trial.measure(point(1234,8),10);
 const result=trial.measure(point(1274,8,2.1),14);
 assert.equal(result.delta,1);
 assert.equal(result.lateral,.25);
 assert.equal(result.done,false);
 assert.equal(trial.measure(point(fit.last+.05,8),23).done,true);
});
test('hard braking leads to an earlier reduction with no constraints outside the recorded ascent',()=>{
 const fit=fitShadow(road,sample(60,true));
 assert.ok(fit.decel===3&&fit.brakes>=3);
 // The recorded brake starts at 120 m. The learned target is already lower 8 m earlier.
 assert.ok(fit.teacher(112,15)<fit.at(112)[3]-1);
 for(const bad of [null,NaN,fit.first-1,fit.last+.01])assert.equal(fit.teacher(bad,8),null);
 for(const v of fit.caps)assert.ok(v>=3&&v<=60/3.6);
});
test('collision, reversal, jumps, invalid inputs, wrong road and truncated data are rejected',()=>{
 const data=sample(1660);
 for(const mutate of [
  x=>x.crest++,x=>x.route='reverse',x=>x.rows.splice(8),x=>x.rows[10][0]=40,
  x=>x.rows[20][1]+=25,x=>x.rows[0][2]=-.5,x=>x.rows[0][8]=Infinity,
  x=>x.rows[0][3]=NaN,x=>x.rows[0].push('extra')
 ]){
  const d=structuredClone(data);mutate(d);
  assert.equal(fitShadow(road,d),null);
 }
 const rec=shadowRecorder(road);
 for(let i=0;i<=60;i++)rec.push(i/10,point(60+i,10));
 assert.ok(rec.finish());
 assert.equal(rec.push(6.01,point(120.1,10),0,true),false);
 assert.equal(rec.finish(),null);
});
test('1.2 conversion isolates longest forward clean segment, rejecting city, contacts and gaps',()=>{
 const city=legacy().map(r=>{r[1]=10;r[2]=0;return r});
 const contact=legacy(1200,200);contact[100][12]=1;
 const reverse=legacy(1200,160,-1);
 assert.equal(legacyTrack(road,city),null);
 assert.equal(legacyTrack(road,reverse),null);
 assert.equal(legacyTrack(road,contact),null);
 assert.equal(legacyTrack(road,[...legacy(60,17),...legacy(94,17)]),null);
 const mixed=[...city,...legacy(60,50),...contact,...reverse,...legacy(1500,85)];
 const data=legacyTrack(road,mixed),fit=fitShadow(road,data);
 assert.ok(data.legacy&&Math.abs(fit.first-1500)<.02&&Math.abs(fit.last-1668)<.02);
 assert.ok(dist(fit.pose(6),point(1560,10))<.01);
});
test('the ascent importer never joins different cars or selects a longer run from another car',()=>{
 const current=chassisSpec.id,other=current==='2025'?'2027':'2025';
 const rows=legacy(100,36),ids=Array(18).fill(current);
 for(const boundary of [other,null]){
  assert.equal(legacyTrack(road,rows,[...ids,...Array(18).fill(boundary)]),null);
 }
 assert.equal(legacyTrack(road,rows,Array(36).fill(other)),null);
 assert.equal(legacyTrack(road,rows,[current]),null);
 const track=legacyTrack(road,[...legacy(100,75),...legacy(600,30),...legacy(1000,90)],
  [...Array(75).fill(null),...Array(30).fill(current),...Array(90).fill(other)]);
 assert.equal(track.modelId,current);
 assert.ok(Math.abs(track.rows[0][1]-600)<.01);
 assert.equal(legacyTrack(road,rows).modelId,null);
 assert.equal(validTrack(road,{...track,modelId:'unknown'}),false);
});

test('a garage change between the last manual tick and save preserves the recorded model',()=>{
 const model=chassisSpec.id,rec=shadowRecorder(road);
 for(let i=0;i<=60;i++)rec.push(i/10,point(60+i,10));
 try{
  selectChassis(model==='2025'?'2027':'2025');
  assert.equal(rec.finish().modelId,model);
 }finally{selectChassis(model)}
});

test('spatial alignment survives the hairpins and stops before the summit parking point',()=>{
 // Exercise the recorder directly with deterministic simulator motion. There
 // is no manual input in this test and no track is stored in the browser.
 const rec=shadowRecorder(road),trip=new RoadTrip(net,23,'mountain'),rows=[];
 for(let i=0;i<60*500&&trip.car.roadS<road.crest-25&&!trip.arrived;i++){
  const c=trip.car,brake=c.accel<-.75?.35:0;
  assert.ok(rec.push(trip.time,c,brake,trip.collision));
  if(i%12===0)rows.push([trip.time,c.x,c.z,c.v,c.accel,0,.2,brake,null,16.67,c.yawRate,0,0]);
  trip.tick(dt,[]);
 }
 for(const data of [rec.finish(),legacyTrack(road,rows)]){
  const fit=fitShadow(road,data);
  assert.ok(fit&&fit.last>road.crest-32&&fit.last<road.crest-22);
  for(const s of [250,770,1290,1880,2640,3300]){
   const p=fit.pose(fit.at(s)[0]);
   assert.ok(Math.abs(p.roadS-s)<.01&&Math.abs(p.y-road.at(s).y)<.01);
  }
 }
});
test('same route with the opt-in speed cap reduces the spatial speed error for an 8 m/s example',()=>{
 const original=structuredClone(standard),fit=fitShadow(road,sample());
 function run(learned){
  const trip=new RoadTrip(net,23,'mountain'),trial=shadowTrial(fit,learned,0);
  trip.car.v=fit.raw[0];
  let r=trial.measure(trip.car,0);
  for(let i=0;i<60*30&&!r.done;i++){
   const ctrl=learned?{teacher:fit.teacher(trip.car.roadS,trip.car.v)}:{};
   trip.tick(dt,[],ctrl,standard);
   r=trial.measure(trip.car,trip.time);
  }
  assert.ok(r.done&&!trip.contacts);
  return r.speedError*3.6;
 }
 const base=run(false),learned=run(true);
 console.log('104 m test, same-position MAE in km/h',{base,learned});
 assert.ok(learned<base*.4);
 assert.deepEqual(standard,original);
});
