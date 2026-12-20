import test from 'node:test';
import assert from 'node:assert/strict';
import {styleTrial} from './web/drive_style_bench.js';
import {makeNet} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {selectChassis,chassisSpec} from './web/drive_dynamics.js';

function check(run,length){
 assert.equal(run.arrived,true);
 assert.equal(run.contacts,0);
 assert.equal(run.reds,0);
 assert.ok(Math.abs(run.distance-length)<5);
 assert.ok(run.braking>0);
 assert.equal(run.speed.length,1+Math.floor(run.time*5+1e-7));
 assert.ok(run.speed.every(k=>k>=0&&k<=run.peakSpeed));
}

test('city retains the park route and does not advance the live driver',async()=>{
 selectChassis('2025');
 const live=new RoadTrip(makeNet(),23,'mountain');
 live.tick(1/60,[],{});
 const snapshot=JSON.stringify([live.time,live.car,live.events,live.route.ids]);
 const run=await styleTrial(Object.freeze({...standard}));
 check(run,789);
 assert.equal(run.speed[0],0);
 assert.ok(run.minimumGap>0);
 assert.equal(chassisSpec.id,'2025');
 assert.equal(JSON.stringify([live.time,live.car,live.events,live.route.ids]),snapshot);
});

test('mountain preview responds to cornering style and wet grip',async()=>{
 for(const id of ['2025','2027']){
  selectChassis(id);
  const mountain=(corner,wet=false)=>styleTrial({...standard,corner},undefined,'mountain',wet);
  const base=await mountain(1),cautious=await mountain(.8),wet=await mountain(1,true);
  for(const run of [base,cautious,wet]){
   check(run,1600);
   assert.equal(run.minimumGap,null);
   assert.ok(run.peakSpeed<=60.1);
  }
  assert.ok(cautious.time>base.time+1);
  assert.ok(wet.time>base.time+1);
 }
});

test('S7 fixed lead gives comparable traces and headway changes following clearance',async()=>{
 for(const id of ['2025','2027']){
  selectChassis(id);
  const highway=headway=>styleTrial({...standard,headway},undefined,'highway',true);
  const base=await highway(1.65),more=await highway(2.25);
  assert.deepEqual(base,await highway(1.65));
  for(const run of [base,more]){
   check(run,1080);
   assert.equal(run.speed[0],70);
   assert.ok(run.minimumGap>0&&run.peakSpeed<=120.1);
  }
  assert.ok(more.minimumGap>base.minimumGap+5);
 }
});

test('cancel before creation or partway through without publishing partial telemetry',async()=>{
 assert.equal(await styleTrial(standard,()=>true),null);
 let count=0;
 assert.equal(await styleTrial(standard,()=>++count>1,'highway'),null);
 assert.equal(count,2);
 await assert.rejects(styleTrial(standard,undefined,'unknown'),/未知/);
});
