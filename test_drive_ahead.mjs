import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {selectChassis} from './web/drive_dynamics.js';
import {measuredRange,inView,scanAhead} from './web/drive_ahead.js';
import {runAhead,hz,seconds} from './web/drive_ahead_trial.js';

const net=makeNet(),models=['2025','2027'],surfaces=[false,true];
const lead=f=>f.vehicles[0];

function replay(options){
 const {frames,stats}=runAhead(net,options);
 const label=JSON.stringify(options);
 assert.equal(stats.contacts,0,label);
 assert.ok(stats.minGap>0,label);
 assert.equal(frames.length,seconds*hz+1,label);
 return {frames,stats};
}

// The viewer knows about hidden cars. Only compare the observer, motion,
// signals and actual pedals. Input at frame i controls the NEXT tick.
function sameOutput(a,b,through=seconds){
 const output=f=>[f.s,f.r,f.v,f.throttle,f.brake,f.indicator,f.phase,f.reason,f.action,f.ahead];
 for(let i=0;i<=Math.round(through*hz);i++)
  assert.deepEqual(output(a.frames[i]),output(b.frames[i]),'diverged at '+i/hz+' s');
}

function stayedRight(run){
 assert.equal(run.stats.left,null);
 assert.ok(run.frames.every(f=>f.r>5.7));
}

test('visibility requires evidence, respects direction and resets when a track changes',()=>{
 const c={dir:-1,roadS:400,v:30};
 const view=measuredRange({front:145,rear:120,verified:true});
 const actor=s=>({express:true,roadS:400-s});
 assert.ok(inView(c,actor(145),view)&&!inView(c,actor(146),view));
 assert.ok(inView(c,actor(-120),view)&&!inView(c,actor(-121),view));
 assert.deepEqual(measuredRange({front:NaN,rear:-1}),{front:0,rear:0,verified:false});
 const car=(id,r,s)=>({o:{id,dir:-1,express:true,type:'car',roadR:-r,v:25},s,along:25});
 const front=car('lead',6.1,90);
 const scan=(near,prior,coverage=view)=>scanAhead(c,near,coverage,1/hz,prior,30,1.65);
 let state;
 for(let i=0;i<hz;i++)state=scan([front],state);
 assert.equal(state.hold,false);
 assert.ok(scan([],state).hold);
 assert.ok(scan([front],state,{...view,verified:false}).hold);
 assert.ok(scan([front],state,{...view,rear:0}).hold);
 assert.ok(scan([car('replacement',6.1,90)],state).hold);
 const far=car('far',6.1,131),left=car('left',2.45,120);
 for(let i=0;i<hz;i++)state=scan([left,far,front],state);
 assert.ok(state.hold&&state.lift);
 assert.ok(!scan([front,left,car('other',6.1,131)],state).lift);
});

test('distant pulse only lifts, short dip cannot be identified ahead of the recovery',()=>{
 selectChassis('2025');
 for(const gap of [55,75,98]){
  const run=recoverAt=>replay({kind:'queue',gap,recoverAt});
  const distant=run(1.5),brief=run(3),sustained=run(Infinity);
  for(const r of [distant,brief,sustained])stayedRight(r);
  sameOutput(sustained,distant,1.5);
  sameOutput(sustained,brief,3);
  assert.ok(distant.frames.every(f=>lead(f).v===30&&!f.ahead?.demand));
  assert.ok(distant.stats.firstLift<1.5&&distant.stats.firstLift>0);
  assert.equal(distant.stats.firstBrake,null);
  assert.ok(distant.frames.at(-1).v>29.9);
  const obscured=replay({kind:'masked',gap});
  assert.ok(sustained.stats.peak<obscured.stats.peak);
  assert.ok(sustained.stats.minReserve>=obscured.stats.minReserve);
  assert.ok(Math.abs(sustained.stats.metres-obscured.stats.metres)<.1);
  assert.ok(sustained.frames.some(f=>f.ahead?.demand>0));
  assert.ok(sustained.frames.slice(0,2*hz).every(f=>!f.ahead?.demand));
  if(gap===55){
   // Keep the counterexample visible. A short dip can still incur braking.
   assert.ok(brief.stats.brakeTime<.4);
  }else assert.equal(brief.stats.firstBrake,null);
 }
});

test('a confirmed multi-lane slowdown cannot borrow motion from a replaced lead',()=>{
 const c={v:30,dir:1},view=measuredRange({front:145,rear:120,verified:true});
 const car=(id,r,s,v)=>({s,clear:s-5,along:v,decel:2,slowing:true,
  o:{id,express:true,type:'car',dir:1,roadR:r,v}});
 const tracks=[car('lead',6.1,60,27),car('far',6.1,94,24),car('outer',2.45,90,24)];
 let state;
 const scan=items=>scanAhead(c,items,view,1/hz,state,30,1.65);
 for(let i=0;i<2*hz;i++)state=scan(tracks);
 assert.ok(state.demand>0);
 for(const index of [0,1,2]){
  const changed=tracks.map((n,i)=>i===index?{...n,o:{...n.o,id:'other'}}:n);
  const reset=scan(changed);
  assert.ok(reset.hold&&!reset.demand&&!reset.lift);
 }
 assert.ok(!scan(tracks.slice(0,2)).demand);
 assert.ok(!scan([tracks[0],tracks[2]]).demand);
});

for(const model of models)for(const wet of surfaces){
 test(`same leader, different visibility and adjacent traffic · ${model} wet=${wet}`,()=>{
  selectChassis(model);
  const run=(kind,options)=>replay({wet,kind,...options});
  const open=run('open'),queue=run('queue'),rear=run('rear');
  const hidden=run('masked'),empty=run('open',{masked:true});
  const blind=run('rear',{rear:false});
  for(const r of [open,queue,hidden,rear,blind])assert.ok(r.stats.minReserve>0);
  assert.ok(open.stats.left<open.stats.firstLift||open.stats.firstLift==null);
  assert.ok(rear.stats.firstLift<rear.stats.left);
  for(const other of [queue,hidden,rear,blind]){
   for(const [i,f] of other.frames.entries()){
    assert.equal(lead(f).v,lead(open.frames[i]).v);
    assert.ok(Math.abs(f.s+lead(f).s-open.frames[i].s-lead(open.frames[i]).s)<1e-6);
   }
  }
  assert.ok(open.stats.signal>2&&open.stats.left>open.stats.signal&&open.stats.back>open.stats.left);
  assert.ok(open.frames.some(f=>f.r<3)&&open.frames.at(-1).r>5.7);
  assert.ok(rear.stats.left>open.stats.left&&rear.stats.back>rear.stats.left);
  const enter=rear.frames.find(f=>f.phase==='left');
  assert.ok(enter.vehicles.find(o=>o.id==='fast').s>5);
  for(const held of [queue,hidden,blind]){
   stayedRight(held);
   assert.equal(held.stats.signal,null);
  }
  assert.ok(queue.stats.firstLift>0.5&&queue.stats.firstLift<2);
  const lift=queue.frames.find(f=>f.time===queue.stats.firstLift);
  assert.equal(lead(lift).v,30);
  assert.ok(lift.ahead.lift&&lift.ahead.kind==='queue'&&lift.brake<.001);
  assert.ok(hidden.stats.firstLift>2&&hidden.frames.every(f=>f.coverage.verified&&f.vehicles.slice(1).every(o=>!o.seen)));
  sameOutput(hidden,empty);
  // A fast car behind the sensor boundary cannot influence the decision.
  const noRear=run('open',{rear:false});
  stayedRight(noRear);
  const visible=blind.frames.findIndex(f=>f.vehicles[1].seen);
  assert.ok(visible>0);
  sameOutput(blind,noRear,visible/hz);
 });

 test(`occlusion or hard braking during pass preparation · ${model} wet=${wet}`,()=>{
  selectChassis(model);
  const clean=replay({wet});
  for(const t of [3,4]){
   const mask=replay({wet,shortAt:t}),stop=replay({wet,stopAt:t});
   assert.equal(clean.frames[t*hz].phase,t===3?'waiting':'signalLeft');
   sameOutput(clean,mask,t);
   sameOutput(clean,stop,t+1/hz);
   stayedRight(mask);stayedRight(stop);
   const limit=mask.frames[t*hz+1];
   assert.ok(limit.ahead.hold&&limit.ahead.lift&&limit.phase==='cancel');
   assert.equal(mask.stats.firstLift,limit.time);
   const urgent=stop.frames.find(f=>f.ahead?.kind==='urgent');
   assert.ok(urgent.time>t&&urgent.time<t+.1&&urgent.phase==='cancel');
   assert.equal(stop.stats.firstLift,urgent.time);
   assert.ok(stop.stats.firstBrake>t&&stop.frames.at(-1).v<.1&&stop.stats.minGap>3.5);
  }
 });
}

if(process.argv.includes('--stress'))test('hard stop at different stages of a pass or held follow',()=>{
 let n=0,minGap=Infinity;
 for(const model of models)for(const wet of surfaces){
  selectChassis(model);
  for(const gap of [55,72,88,98,110])for(const kind of ['open','queue','masked','rear']){
   for(const stopAt of [1,2.8,3.5,4.5,5.2]){
    const {stats}=replay({gap,kind,wet,stopAt});
    minGap=Math.min(minGap,stats.minGap);n++;
   }
  }
 }
 console.log(`${n} hard stops, minimum bumper gap ${minGap.toFixed(2)} m`);
});

if(process.argv.includes('--stress'))test('matched visible and obscured queues, including short gaps',()=>{
 selectChassis('2025');
 let n=0,lower=0,worse=0,loss=0,margin=Infinity;
 for(const wet of surfaces)for(let gap=50;gap<=98;gap++){
  const full=replay({kind:'queue',gap,wet}).stats;
  const hidden=replay({kind:'masked',gap,wet}).stats;
  n++;
  lower+=full.peak<hidden.peak-.001;
  worse+=full.peak>hidden.peak+.001;
  loss=Math.max(loss,hidden.metres-full.metres);
  margin=Math.min(margin,full.minReserve-hidden.minReserve);
 }
 console.log({n,lower,worse,loss,margin});
 assert.equal(worse,0);assert.ok(loss<.1&&margin>=0);
});

if(process.argv.includes('--stress'))test('keep stopping room until the original lane is clear',()=>{
 let minReserve=Infinity,n=0,stops=0;
 for(const model of models)for(const wet of surfaces){
  selectChassis(model);
  for(const gap of [55,75,98]){
   for(const kind of ['open','queue','masked','rear'])for(const rear of [true,false]){
    const {stats}=replay({kind,gap,wet,rear});
    minReserve=Math.min(minReserve,stats.minReserve);n++;
    if(!rear)assert.equal(stats.left,null);
    if(rear&&kind==='rear')assert.ok(stats.back>stats.left&&stats.left>0);
   }
   for(const stopAt of [7,8,9,10,10.5,11,11.5,12,13]){
    replay({kind:'rear',gap,wet,stopAt});stops++;
   }
  }
 }
 console.log({n,minReserve,stops});
 assert.ok(minReserve>0);
});
