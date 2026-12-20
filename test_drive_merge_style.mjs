// Closed-loop trials. All braking, collisions and takeovers go through RoadTrip.
import assert from 'node:assert/strict';
import {axes,makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {chassisSpec,selectChassis} from './web/drive_dynamics.js';
import {createTrial,manualLead,personalLead,hz,seconds} from './web/drive_merge.js';
import {createObserver} from './web/drive_prediction.js';

const net=makeNet(),road=net.express,dt=1/hz;
function run({caseId='decisive',mode='human',mergeLead=0,start=2.35,end=start+3,gas=0,takeover=false}={}){
 const trip=new RoadTrip(net,34,'highway');
 const trial=createTrial(trip,{caseId,mode,gap:44,profile:{mergeLead}});
 let first=null;
 for(let i=0;i<hz*seconds;i++){
  if(takeover&&i===hz*5)assert.equal(trip.toggle(!trip.auto),true);
  const c=trip.car,actors=trial.update(dt,trip.time,c);
  // Only steer the manual test driver toward its own lane. The pedal script
  // gets no NPC data, and never assigns any vehicle positions or speeds.
  const q=axes({...c,yaw:c.yaw+(c.slipRatio||0)},road.at(c.roadS+20,2.45));
  const steer=Math.atan2(2*chassisSpec.wheelbase*q.r,q.s*q.s+q.r*q.r)/.62;
  const braking=i/hz>=start&&i/hz<end;
  trip.tick(dt,actors,{steer,brake:braking?.3:0,gas:braking?0:gas},trial.config.profile);
  if(trip.intent?.yielding&&!first)first={time:(i+1)*dt,...trip.intent};
  assert.equal(trial.after(),i===hz*seconds-1);
 }
 return {...trial.finish(),first,delay:trial.scenario.delay};
}

function manual(){
 const samples=[1.3,2.35,2.55,3.15].map(start=>{
  const result=run({start}),[actual,ref]=result.runs;
  assert.equal(actual.mode,'human');
  assert.equal(ref.mode,'predict');
  assert.ok(actual.stats.merging&&!actual.stats.contact&&actual.stats.minGap>=4);
  assert.ok(actual.stats.firstYield>=start&&actual.stats.firstYield<start+.1);
  assert.ok(actual.stats.firstYield<actual.stats.crossing);
  const lead=manualLead(result);
  assert.ok(Number.isFinite(lead));
  const expected=Math.min(.5,Math.max(-.5,ref.stats.firstYield-actual.stats.firstYield));
  assert.ok(Math.abs(lead-expected)<.001);
  return lead;
 });
 assert.equal(samples[0],.5);
 assert.ok(samples[1]>samples[2]&&samples[2]>0&&samples[3]<0);
 assert.equal(personalLead(samples.slice(0,2)),null);
 assert.equal(personalLead(samples.slice(0,3)),samples[1]);
 assert.equal(personalLead(samples),(samples[1]+samples[2])/2);
 // Wrong time, wrong source, insufficient braking and no actual merge.
 assert.equal(manualLead(run({start:.5})),null);
 assert.equal(manualLead(run({caseId:'silent',start:2.4})),null);
 assert.ok(manualLead(run({caseId:'silent',start:2.95}))>0);
 assert.equal(manualLead(run({caseId:'parallel'})),null);
 assert.equal(manualLead(run({mergeLead:.5})),null);
 const collision=run({end:2.7,gas:.15});
 assert.ok(collision.runs[0].stats.contact&&collision.runs[0].stats.firstYield!=null);
 assert.equal(manualLead(collision),null);
 for(const mode of ['predict','human']){
  const mixed=run({mode,takeover:true});
  assert.equal(mixed.mode,'mixed');
  assert.ok(!mixed.runs[0].stats.contact&&mixed.runs[0].stats.minGap>=4);
  assert.equal(manualLead(mixed),null);
 }
 return samples;
}

function compare(caseId){
 const trial=(mergeLead,mode='predict')=>run({caseId,mode,mergeLead});
 const base=trial(0),early=trial(.5);
 const [before,after]=[base,early].map(r=>r.runs[0].stats);
 assert.equal(manualLead(early),null);
 assert.ok(!after.contact);
 if(caseId==='parallel'||caseId==='patient'){
  // Neither a silent parallel car nor a stationary indication is a cut-in.
  assert.equal(base.first,null);assert.equal(early.first,null);
  assert.equal(before.firstYield,null);assert.equal(after.firstYield,null);
  assert.equal(after.merging,false);
  assert.ok(after.peakBrake<.1);
  return null;
 }
 assert.ok(base.first&&early.first&&before.firstYield!=null&&after.firstYield!=null);
 assert.ok(early.first.time<=base.first.time-dt/2);
 assert.ok(early.first.cap>=-.55&&early.first.cap<0);
 assert.ok(early.first.rate>0&&!early.first.entered);
 const advance=before.firstYield-after.firstYield;
 assert.ok(advance>0&&advance<=.5,caseId+' should yield slightly earlier');
 if(caseId==='silent'){
  assert.equal(early.first.signal,false);
  assert.ok(early.first.time>early.delay,'response before lateral motion');
  assert.ok(early.runs[0].frames.every(f=>!f.signal));
 }
 if(after.merging){
  assert.ok(after.firstYield<after.crossing&&after.minGap>=before.minGap-.05);
  const reactive=trial(.5,'react');
  assert.ok(reactive.first?.entered,'style must not enable anticipation in reactive mode');
 }
 return +advance.toFixed(3);
}

// Feed precisely the same observations to two independent observers. The
// style setting cannot wait longer than baseline, even with reverse stationing.
function replay(dir,lit){
 const regular=createObserver(),early=createObserver();
 let leadTicks=0;
 for(let i=0;i<240;i++){
  const time=i*dt,s=road.entry+1800+dir*30*time;
  const c={roadS:s,dir,v:30,width:1.84};
  const r=3.65-Math.min(3.65,Math.max(0,time-1)**2);
  const o={id:'adjacent',type:'car',express:true,dir,roadS:s+dir*(42-5*time),
   roadR:dir*(2.45+r),width:1.86,indicator:lit?-1:0};
  const observe=(tracker,bias)=>tracker.observe(road,c,[{o,s:42-5*time,r,along:25,clear:37-5*time}],time,1.65,true,bias);
  const a=observe(regular,0),b=observe(early,.5);
  if(i<=hz)assert.ok(!b?.yielding);
  if(a?.yielding)assert.ok(b?.yielding);
  if(b?.yielding&&!a?.yielding)leadTicks++;
  if(a?.entered)assert.deepEqual(b,a);
 }
 assert.ok(leadTicks>0&&leadTicks<=hz*.5);
}

assert.equal(personalLead([-.4,-.2,.1]),0);
assert.equal(personalLead([.1,.2,NaN,Infinity,null,'0.2',.51,-.53]),null);
assert.equal(personalLead([...Array(20).fill(.5),...Array(15).fill(.1)]),.1);
for(const dir of [1,-1])for(const signal of [false,true])replay(dir,signal);
for(const model of ['2025','2027']){
 selectChassis(model);
 const samples=manual();
 const advances=Object.fromEntries(['decisive','silent','unsure','patient','parallel'].map(id=>[id,compare(id)]));
 console.log(model,{samples,advances});
}
