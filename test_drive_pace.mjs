// Test actual pedal outputs, not just the planner's intended mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {createPassTrial} from './web/drive_overtake.js';
import {selectChassis} from './web/drive_dynamics.js';
import {pacePlan,stopRoom} from './web/drive_pace.js';
import {runPace,hz,dip,fork,duration} from './web/drive_pace_trial.js';

const net=makeNet(),dt=1/hz;
const models=['2025','2027'],surfaces=[false,true];
const kinds=['recover','sustained','stop'];

for(const model of models)for(const wet of surfaces){
 test(`identical approach, then recovery, sustained slowdown or stop · ${model} wet=${wet}`,()=>{
  selectChassis(model);
  function run(kind,enabled=true){
   const {frames,stats}=runPace(net,{kind,wet},enabled);
   assert.equal(frames.length,hz*duration+1);
   assert.equal(stats.contacts,0);
   assert.ok(stats.minGap>0);
   assert.ok(Math.abs(frames[0].clear-55)<1e-6);
   if(enabled)assert.ok(stats.minReserve>0);
   return {frames,stats};
  }
  const steady=run('steady'),reference=run('recover',false);
  const [pulse,slow,stop]=kinds.map(k=>run(k));
  assert.deepEqual(steady.frames.slice(0,dip*hz+1),pulse.frames.slice(0,dip*hz+1));
  assert.equal(steady.stats.firstBrake,null);
  assert.equal(steady.stats.coasts,0);
  assert.ok(steady.stats.lowest>29.9);
  // Same observations through t=fork. The next lead sample differs, but
  // the ego's controls during that first interval cannot see it yet.
  const end=fork*hz+1;
  for(const branch of [slow,stop]){
   assert.deepEqual(branch.frames.slice(0,end),pulse.frames.slice(0,end));
   assert.notEqual(branch.frames[end].u,pulse.frames[end].u);
   for(const key of ['brake','throttle','v','mode'])assert.equal(branch.frames[end][key],pulse.frames[end][key]);
  }
  assert.deepEqual(reference.frames.map(f=>f.u),pulse.frames.map(f=>f.u));
  assert.ok(reference.stats.peak>.02&&reference.stats.brakeTime>.2);
  assert.ok(pulse.stats.peak<1e-6&&pulse.stats.coastTime>.2&&pulse.stats.coasts===1);
  assert.ok(pulse.stats.variation<reference.stats.variation&&pulse.stats.metres>=reference.stats.metres);
  assert.ok(slow.stats.firstBrake>fork&&slow.stats.firstBrake<fork+1);
  assert.ok(slow.stats.lowest<23&&slow.frames.at(-1).v>28);
  assert.ok(stop.stats.firstBrake>fork&&stop.stats.firstBrake<fork+.2);
  assert.ok(stop.stats.peak>.3&&stop.frames.at(-1).v<.05&&stop.frames.at(-1).u===0);
 });
}

// Reach an actual coast, then interrupt it at the next physics tick.
function following(){
 selectChassis('2025');
 const trip=new RoadTrip(net,34,'highway'),c=trip.car;
 const scene=createPassTrial(trip,{reaction:'classic',fast:false,wet:false});
 trip.passingEnabled=false;trip.paceEnabled=true;trip.navigate(34);
 const lead=scene.initial[0],profile={...standard,cruise:c.v/(120/3.6)};
 lead.v=c.v;lead.roadS=c.roadS+56+(lead.length+c.length)/2+c.centerForward;
 scene.update(0,0,c);
 const step=(actors=[lead],input={})=>trip.tick(dt,actors,input,profile);
 for(let i=0;i<4*hz;i++){
  step();
  if(i>=2*hz)lead.v-=2*dt;
  scene.update(dt,trip.time,c);
  if(trip.pace?.mode==='coast')return {trip,c,lead,step,scene};
 }
 assert.fail('fixture never entered coast');
}

test('a lost or replaced track must re-establish continuity',()=>{
 for(const replace of [false,true]){
  const {trip,lead,step}=following();
  if(replace)lead.id='replacement';
  else {step([]);assert.equal(trip.pace,null)}
  step();
  assert.equal(trip.pace.age,0);
  assert.equal(trip.pace.effort,undefined);
 }
});

test('an approaching cut-in overrides a coast before entering the lane',()=>{
 const {trip,c,lead,step,scene}=following();
 const other={...lead,id:'cut-in',roadS:lead.roadS-26,roadR:2.45,v:20};
 for(let i=0;i<hz/3;i++){
  const {x,y,z,yaw}=net.express.at(other.roadS,other.roadR);
  Object.assign(other,{x,y,z,yaw});
  step([lead,other]);
  if(trip.intent?.yielding)assert.equal(trip.pace,null);
  other.roadS+=other.v*dt;other.roadR+=1.9*dt;
  scene.update(dt,trip.time,c);
 }
 assert.ok(trip.intent?.yielding&&!trip.intent.entered);
 assert.ok(c.braking>.1);
});

test('a second leader, passing or an external speed cap take priority',()=>{
 const {trip,c,lead,step}=following();
 const sample={o:lead,r:0,clear:55,along:lead.v,decel:2,intrusion:{entered:true}};
 assert.equal(pacePlan(c,sample,standard.headway,false,dt,trip.pace),null);
 const inserted={...lead,id:'cut-in',roadS:lead.roadS-28,v:12};
 step([lead,inserted]);
 assert.equal(trip.pace,null);
 assert.ok(c.braking>.01);
 const pass=following();
 pass.trip.passingEnabled=true;pass.step();
 assert.equal(pass.trip.pace,null);
 const capped=following();
 capped.step([capped.lead],{camera:{time:capped.trip.time,limit:5}});
 assert.ok(capped.trip.target<=5&&capped.c.braking>.01);
});

test('spacing sweep checks contact, stopping and modelled reserve separately',()=>{
 const gaps=process.argv.includes('--stress')?Array.from({length:49},(_,i)=>i+44):[50,52,60,75];
 const comparison=Object.fromEntries(kinds.map(k=>[k,{runs:0,before:0,after:0,removed:0,added:0,lower:0,higher:0}]));
 let n=0,worst=Infinity,worstCase='';
 for(const model of models)for(const wet of surfaces)for(const gap of gaps)for(const kind of kinds){
  selectChassis(model);
  const tag=`${model} wet=${wet} gap=${gap} ${kind}`;
  const {frames,stats}=runPace(net,{kind,wet,gap});
  n++;
  assert.equal(stats.contacts,0,tag);
  assert.ok(stats.minGap>0,tag);
  if(kind==='stop')assert.ok(frames.at(-1).v<.1,tag);
  const room=Math.min(...frames.map(f=>stopRoom(f.clear,f.v,f.u,wet)));
  assert.equal(room,stats.minReserve,tag);
  if(room<worst){worst=room;worstCase=tag}
  if(model==='2025'&&gap>=50&&gap<=75&&process.argv.includes('--stress')){
   const a=runPace(net,{kind,wet,gap},false).stats,b=stats,s=comparison[kind];
   s.runs++;
   if(a.brakes)s.before++;
   if(b.brakes)s.after++;
   if(a.brakes&&!b.brakes)s.removed++;
   if(!a.brakes&&b.brakes)s.added++;
   if(b.peak<a.peak-.001)s.lower++;
   if(b.peak>a.peak+.001)s.higher++;
  }
 }
 console.log(`${n} replays, minimum modelled reserve ${worst.toFixed(2)} m at ${worstCase}`);
 if(process.argv.includes('--stress'))console.log('2025, 50–75 m, brake counts and peak changes over 0.1 pp',JSON.stringify(comparison));
 assert.ok(worst>0,worstCase);
});
