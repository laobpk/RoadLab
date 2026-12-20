// Both control strategies see the same street and time-indexed crossing.
// These constructed cases are regression tests, not exposure frequencies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {makeNet} from './web/drive_net.js';
import {selectChassis} from './web/drive_dynamics.js';
import {RoadTrip} from './web/drive_sim.js';
import {simulateCrossing,createBlindTrial} from './web/drive_blind.js';
const net=makeNet();
test('84 matched crossing scenarios, including costs on the 12 empty approaches',()=>{
 const pairs=[];
 for(const model of ['2025','2027'])for(const wet of [false,true])
 for(const speed of [40,50,60])for(const kind of ['ped','bike','empty'])
 for(const delay of kind==='empty'?[0]:[-.55,0,.55]){
  selectChassis(model);
  const options={model,wet,speed,kind,delay};
  const [a,b]=['cautious','reactive'].map(mode=>simulateCrossing(net,{...options,mode}));
  const describe=JSON.stringify(options);
  assert.ok(a.stats.passed&&a.stats.contacts===0,describe);
  for(const r of [a,b]){
   assert.equal(r.frames.at(-1).contact,!!r.stats.contacts);
   assert.equal(r.stats.manual,false);
   assert.equal(r.frames[0].visible,false);
   for(const [i,f] of r.frames.entries()){
    assert.ok(Number.isFinite(f.accel+f.s+f.v)&&f.t===i/60&&Math.abs(f.r)<.01,describe);
    assert.ok(f.v>=0&&f.brake>=0&&f.brake<=1);
   }
   if(r.stats.contacts)assert.ok(r.stats.impact>0&&r.stats.passed==null);
  }
  for(let j=0;j<Math.min(a.frames.length,b.frames.length);j++){
   assert.deepEqual(a.frames[j].person,b.frames[j].person);
  }
  if(kind==='empty'){
   assert.equal(b.stats.firstBrake,null);assert.equal(a.stats.detected,null);
   assert.ok(a.stats.firstBrake>0&&a.stats.passed>b.stats.passed,describe);
  }else{
   assert.ok(a.stats.firstBrake<a.stats.firstVisible,describe);
   if(b.stats.firstBrake!=null)assert.ok(b.stats.firstBrake>=b.stats.detected);
  }
  pairs.push({...options,cautious:a.stats,reactive:b.stats});
 }
 const contacts=key=>pairs.filter(p=>p[key].contacts>0).length;
 const report={hz:60,setup:'road',terrain:'normal',pairs:pairs.length,
  withTarget:pairs.filter(p=>p.kind!=='empty').length,
  contactCases:{cautious:contacts('cautious'),reactive:contacts('reactive')}};
 assert.equal(pairs.length,84);assert.ok(contacts('reactive')>0&&contacts('reactive')<72);
 console.log(report);
 mkdirSync(new URL('build/blind/',import.meta.url),{recursive:true});
 writeFileSync(new URL('build/blind/cases.json',import.meta.url),JSON.stringify({...report,results:pairs},null,1));
});
test('manual takeover and return preserve the occluder and the original trajectory',()=>{
 selectChassis('2025');
 const trip=new RoadTrip(net),test=createBlindTrial(trip,{kind:'bike'});
 const sensor=trip.crosswalk,ref=simulateCrossing(net,{kind:'bike'});
 for(let i=0;i<190;i++){
  if(i===30)trip.toggle(false);
  if(i===110)trip.toggle(true);
  trip.tick(1/60,test.update(),{});
  assert.equal(trip.crosswalk,sensor);
  assert.equal(test.after({}),false);
  const f=test.frames.at(-1);
  assert.equal(f.auto,i<30||i>=110);
  assert.deepEqual(f.person,ref.frames[i+1].person);
 }
 assert.ok(test.finish().stats.manual);
});
