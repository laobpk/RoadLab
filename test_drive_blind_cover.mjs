// Deterministic occlusion checks. The event schedule is a stress test, not a
// frequency model. The controller sees the same street until a track confirms.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {makeNet} from './web/drive_net.js';
import {selectChassis} from './web/drive_dynamics.js';
import {RoadTrip} from './web/drive_sim.js';
import {simulateCrossing,createBlindTrial,stopAssumptions,stopReserve} from './web/drive_blind.js';

const net=makeNet(),hz=60,dt=1/hz;
const delays=[-.55,0,.55,2,3.7,4,4.8,5.5];
const minMargin=frames=>frames.length?Math.min(...frames.map(f=>f.reserve)):null;

test('408 matched approaches including stationary and late-starting crossing traffic',()=>{
 const results=[];
 for(const model of ['2025','2027'])for(const wet of [false,true])
 for(const speed of [40,50,60])for(const openView of [false,true]){
  selectChassis(model);
  const base={speed,openView,wet};
  const empty=simulateCrossing(net,{...base,kind:'empty'});
  for(const kind of ['empty','ped','bike'])for(const delay of kind==='empty'?[0]:delays){
   const options={...base,kind,delay},id=JSON.stringify({model,...options});
   const {config,frames,stats}=kind==='empty'?empty:simulateCrossing(net,options);
   assert.equal(config.model,model,id);
   assert.equal(config.mode,'cautious',id);
   assert.ok(stats.passed>0&&stats.contacts===0&&!frames.some(f=>f.contact),id);
   const hidden=frames.filter(f=>f.blind);
   const checking=frames.filter(f=>f.blind||f.checking);
   const firstClear=frames.find((f,i)=>!f.blind&&frames[i-1]?.blind);
   assert.equal(stats.clearAt,firstClear?.t??null,id);
   assert.equal(stats.clearKmh,firstClear?firstClear.v*3.6:null,id);
   assert.equal(stats.minReserve,minMargin(hidden),id);
   if(openView){
    assert.equal(checking.length,0,id);
    if(kind==='empty'){
     assert.equal(stats.firstCover,null,id);
     assert.ok(frames.every(f=>f.brake===0),id);
    }
   }else{
    assert.ok(hidden.length>0&&firstClear&&checking.at(-1).t-firstClear.t>=.35-dt-1e-8,id);
    assert.ok(stats.firstCover<=dt&&stats.firstCover<stats.firstBrake,id);
    assert.ok(checking.every(f=>f.gas===0&&f.reserve>0&&(!f.t||f.cover)),id);
   }
   if(kind!=='empty'){
    assert.ok(stats.detected>stats.firstVisible,id);
    for(const [i,f] of frames.entries()){
     if(f.detected)break;
     const ref=empty.frames[i];
     assert.ok(ref&&f.v===ref.v&&f.gas===ref.gas&&f.brake===ref.brake&&f.cover===ref.cover&&
      f.phase===ref.phase&&f.pose.steer===ref.pose.steer,id+' pre-confirmation tick '+i);
    }
   }
   let stopAt=null,clearance=null;
   if(delay===delays.at(-1)){
    // The target may begin moving at the far curb while the car slows.
    // Check the first wheel/foot entering the ego lane, not its centre.
    const halfLength=kind==='bike'?.9:.26;
    const entry=frames.find(f=>f.person.r-halfLength<=1.8);
    const occupied=frames.filter(f=>Math.abs(f.person.r)<=1.8+halfLength);
    const stopped=frames.find(f=>f.v<.01);
    assert.ok(stopped&&entry&&stopped.t<entry.t,id);
    assert.ok(frames.every(f=>f.t>occupied.at(-1).t||f.room>config.stop.edge),id);
    stopAt=stopped.t;
    clearance=Math.min(...occupied.map(f=>f.room))-config.stop.edge;
   }
   results.push({model,...options,passed:stats.passed,contacts:stats.contacts,firstBrake:stats.firstBrake,
    firstCover:stats.firstCover,detected:stats.detected,clearAt:stats.clearAt,clearKmh:stats.clearKmh,
    minReserve:stats.minReserve,minReserveIncludingCheck:minMargin(checking),stopAt,clearance});
  }
 }
 const blocked=results.filter(r=>!r.openView),late=results.filter(r=>r.stopAt!=null);
 const report={hz,cases:results.length,blocked:blocked.length,lateStops:late.length,
  passed:results.filter(r=>r.passed!=null).length,contacts:results.reduce((n,r)=>n+r.contacts,0),
  minReserve:Math.min(...blocked.map(r=>r.minReserve)),
  minReserveIncludingCheck:Math.min(...blocked.map(r=>r.minReserveIncludingCheck)),
  maxClearKmh:Math.max(...blocked.map(r=>r.clearKmh)),
  minLateClearance:Math.min(...late.map(r=>r.clearance))};
 assert.equal(report.cases,408);
 assert.equal(report.blocked,204);
 assert.equal(report.lateStops,48);
 const settings={dry:stopAssumptions(false),wet:stopAssumptions(true)};
 mkdirSync(new URL('build/blind/',import.meta.url),{recursive:true});
 writeFileSync(new URL('build/blind/cover-cases.json',import.meta.url),
  JSON.stringify({...report,units:'m, s, km/h',settings,results},null,1));
 console.log(report);
});

test('stop reserve is referenced to the near stripe and decreases on wet pavement',()=>{
 for(const wet of [false,true]){
  const {edge,delay,decel}=stopAssumptions(wet);
  assert.equal(stopReserve(edge,0,wet),0);
  assert.equal(stopReserve(edge-.01,5,wet),null);
  assert.ok(Math.abs(stopReserve(edge+delay*10+50/decel,10,wet))<1e-8);
  assert.ok(stopReserve(edge+.5,5,wet)<0);
 }
 assert.ok(stopReserve(25,10,true)<stopReserve(25,10,false));
});

test('a second obstruction restarts the uninterrupted clear-entrance check',()=>{
 selectChassis('2025');
 const trip=new RoadTrip(net),trial=createBlindTrial(trip,{kind:'empty'});
 const see=actors=>trip.crosswalk.observe(trip.car,actors,dt);
 for(let pass=0;pass<2;pass++){
  assert.ok(see(trial.initial).blind);
  for(let i=0;i<20;i++){
   const p=see([]);
   assert.ok(!p.blind&&p.checking&&p.cover&&p.lift);
  }
 }
 see([]);
 assert.equal(see([]).checking,false);
});

test('after a manual stop within the shadow, autopilot can creep out and resume',()=>{
 for(const model of ['2025','2027']){
  selectChassis(model);
  const trip=new RoadTrip(net),trial=createBlindTrial(trip,{kind:'empty'});
  let resumed=false;
  for(let i=0;i<15*hz;i++){
   if(i===4.75*hz)trip.toggle(false);
   if(!trip.auto&&trip.car.v<.01){
    assert.ok(trial.frames.at(-1).blind);
    assert.ok(trip.toggle(true));
    resumed=true;
   }
   const input=trip.auto?{}:{brake:1};
   trip.tick(dt,trial.update(),input);
   if(trial.after(input))break;
  }
  const {stats}=trial.finish();
  assert.ok(resumed&&stats.manual&&stats.passed>stats.clearAt&&stats.contacts===0);
 }
});
