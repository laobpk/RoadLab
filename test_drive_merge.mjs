// Run with node --test test_drive_merge.mjs. No renderer, browser or hardware.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {selectChassis} from './web/drive_dynamics.js';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {cases,createTrial,simulate} from './web/drive_merge.js';

const net=makeNet(),models=['2025','2027'],gaps=[24,35,40,44,50,60,70];
const scenarios=['parallel','patient','unsure','decisive','silent'];
const close=(a,b,context)=>assert.ok(Math.abs(a-b)<1e-7,context+' '+a+' != '+b);
const round=x=>+x.toFixed(3);
const fields=['s','x','gap','r','egoR','v','u','brake','accel','prediction'];
const isYield=f=>['预判让行','并入跟车','紧急制动'].includes(f.action);

function checkReplay(result,car){
 const {config,runs}=result,actual=runs[0].frames;
 const id=[car.id,config.wet?'wet':'dry',config.caseId,config.gap].join('/');
 assert.equal(config.model,car.id,id);
 assert.equal(result.mode,runs[0].mode,id);
 for(const {mode,frames,stats} of runs){
  const label=id+'/'+mode;
  assert.equal(frames.length,141,label);
  close(frames[0].gap,config.gap,label);
  let nearest=Infinity;
  for(const [i,f] of frames.entries()){
   const a=actual[i];
   close(f.t,i/10,label);
   assert.ok(fields.every(key=>Number.isFinite(f[key])),label+' nonfinite frame '+i);
   assert.ok(f.prediction>=0&&f.prediction<=1&&f.brake>=0&&f.brake<=1,label);
   // x alone changes when the ego yields. Recover world station before comparing.
   close(f.s+f.x,a.s+a.x,label+' NPC station');
   close(f.r,a.r,label+' NPC lateral');
   close(f.u,a.u,label+' NPC speed');
   assert.equal(f.signal,a.signal,label);
   if(f.x>0&&Math.abs(f.r-f.egoR)<(car.width+1.86)/2)nearest=Math.min(nearest,f.gap);
   if(f.contact)assert.ok(stats.contact,label);
  }
  // Statistics use 60 Hz data; the replay samples only every sixth tick.
  assert.ok(stats.peakBrake>=Math.max(0,...frames.map(f=>-f.accel))-.00051,label);
  assert.equal(stats.crossing==null,nearest===Infinity,label);
  if(nearest===Infinity)assert.equal(stats.minGap,null,label);
  else assert.ok(Number.isFinite(stats.minGap)&&stats.minGap<=nearest+.00051,label);
 }
}

function scan(car,wet){
 const rows=[],baseline=new Map();
 for(const caseId of scenarios)for(const gap of gaps){
  const result=simulate(net,{caseId,gap,wet,mode:'predict'});
  checkReplay(result,car);
  const [p,a]=result.runs,id=[car.id,wet,caseId,gap].join('/');
  assert.deepEqual(result.runs.map(r=>r.mode),['predict','react'],id);
  assert.equal(result.config.caseId,caseId,id);
  assert.equal(result.config.gap,gap,id);
  assert.equal(result.config.wet,wet,id);
  assert.ok(!p.stats.contact&&!a.stats.contact,id);
  assert.equal(p.stats.merging,a.stats.merging,id);
  assert.ok(p.frames.every(f=>f.auto)&&a.frames.every(f=>f.auto),id);
  assert.ok(!a.frames.some(f=>f.action==='预判让行'),id);
  const lit=p.frames.some(f=>f.signal===-1);
  const shift=Math.max(...p.frames.map(f=>p.frames[0].r-f.r));
  assert.equal(lit,caseId!=='silent'&&caseId!=='parallel',id);
  if(caseId==='parallel'){
   baseline.set(gap,a.frames);
   assert.ok(!p.stats.merging&&p.frames.every(f=>f.prediction===0),id);
  }
  if(!p.stats.merging&&caseId!=='unsure'){
   close(shift,0,id);
   // On wet bends the speed controller can decelerate without a cut-in.
   // Neither a parallel car nor an indicator alone should change that trace.
   for(const run of [p,a]){
    assert.equal(run.stats.firstYield,null,id);
    assert.equal(run.stats.minGap,null,id);
    assert.ok(!run.frames.some(isYield),id);
    for(const [i,f] of run.frames.entries()){
     close(f.brake,baseline.get(gap)[i].brake,id);
     close(f.v,baseline.get(gap)[i].v,id);
    }
   }
  }
  if(caseId==='unsure'&&!p.stats.merging){
   assert.ok(shift>.6&&shift<.8,id);
   close(p.frames.at(-1).r,p.frames[0].r,id);
   assert.ok(p.frames.some(f=>f.stage==='回撤'),id);
   assert.ok(p.stats.peakBrake<1.3&&p.stats.firstYield!=null,id);
   assert.ok(!p.frames.some(f=>f.t>4&&isYield(f)),id);
   assert.equal(p.stats.minGap,null,id);
  }
  const delta=p.stats.merging?{
   earlierS:round(a.stats.firstYield-p.stats.firstYield),
   softerMps2:round(a.stats.peakBrake-p.stats.peakBrake),
   fartherM:round(p.stats.minGap-a.stats.minGap)
  }:null;
  if(delta){
   for(const r of [p,a])assert.ok(r.stats.firstYield!=null&&r.stats.minGap>0,id);
  }
  if(car.id==='2025'&&gap===44){
   if(['decisive','silent'].includes(caseId)){
    assert.ok(p.stats.firstYield<p.stats.crossing,id);
    assert.ok(delta?.earlierS>.4&&delta.softerMps2>.5&&delta.fartherM>1,id);
   }else{
    assert.ok(!p.stats.merging,id);
    if(caseId==='unsure')assert.ok(p.stats.peakBrake<1,id);
   }
  }
  rows.push({model:car.id,wet,caseId,gap,lit,shift:round(shift),predict:p.stats,react:a.stats,delta});
 }
 return rows;
}

test('two chassis, dry and wet, five merge policies and seven initial gaps',()=>{
 assert.deepEqual(cases.map(c=>c.id).sort(),[...scenarios].sort());
 const rows=models.flatMap(id=>[false,true].flatMap(wet=>scan(selectChassis(id),wet)));
 assert.equal(rows.length,140);
 const merged=rows.filter(r=>r.delta),probes=rows.filter(r=>!r.delta&&r.caseId==='unsure');
 const compare=field=>{
  const values=merged.map(r=>r.delta[field]);
  return {better:values.filter(x=>x>0).length,equal:values.filter(x=>x===0).length,
   worse:values.filter(x=>x<0).length,min:Math.min(...values),max:Math.max(...values),
   mean:round(values.reduce((sum,x)=>sum+x,0)/values.length)};
 };
 const summary={pairs:rows.length,merges:merged.length,withdrawals:probes.length,
  signalOnly:rows.filter(r=>r.lit&&!r.shift).length,parallel:rows.filter(r=>r.caseId==='parallel').length,
  silentNoMerge:rows.filter(r=>r.caseId==='silent'&&!r.delta).length,
  peakWithdrawalMps2:Math.max(...probes.map(r=>r.predict.peakBrake)),
  contacts:rows.filter(r=>r.predict.contact||r.react.contact).length,
  earlier:compare('earlierS'),softer:compare('softerMps2'),farther:compare('fartherM'),
  worstGapM:Object.fromEntries(['predict','react'].map(key=>[key,Math.min(...merged.map(r=>r[key].minGap))]))};
 const dir=new URL('build/merge/',import.meta.url);
 mkdirSync(dir,{recursive:true});
 selectChassis('2025');
 writeFileSync(new URL('cutin.json',dir),JSON.stringify(simulate(net,{caseId:'decisive',gap:44})));
 writeFileSync(new URL('results.json',dir),JSON.stringify({schema:'roadlab.merge.scan.1',
  hz:60,replayHz:10,durationS:14,actual:'predict',reference:'react',models,gaps,summary,rows},null,2)+'\n');
 console.log(summary);
});

test('manual takeover leaves the observer running without automatic pedal commands',()=>{
 const car=selectChassis('2025'),trip=new RoadTrip(net,34,'highway');
 const trial=createTrial(trip,{caseId:'decisive',gap:44}),dt=1/60;
 for(let i=0;i<14*60;i++){
  if(i===120)trip.toggle(false);
  const actors=trial.update(dt,trip.time,trip.car);
  trip.tick(dt,actors,{},trial.config.profile);
  assert.equal(trial.after(),i===14*60-1);
 }
 const result=trial.finish();
 checkReplay(result,car);
 assert.deepEqual(result.runs.map(r=>r.mode),['mixed','predict','react']);
 const [manual,predict]=result.runs;
 assert.ok(manual.frames.some(f=>f.auto));
 const coast=manual.frames.filter(f=>f.t>2);
 assert.ok(coast.some(f=>f.prediction>.5));
 assert.ok(coast.every(f=>!f.auto&&f.action==='人工驾驶'&&f.brake===0));
 assert.equal(manual.stats.firstYield,null);
 assert.ok(predict.stats.firstYield>2&&predict.frames.some(f=>f.brake>.1));
});
