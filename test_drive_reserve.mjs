// Run from RoadLab with node --test test_drive_reserve.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {contactGeometry} from './web/drive_sim.js';
import {splitHz,splitSpec,lane,nose,reserveModel,brakeReserve,mergeReserve,runSplit,splitRuns} from './web/drive_split.js';

const speeds=[32,46.8,60],dt=1/splitHz;
const {soft,hard,buffer,look,observe}=reserveModel;
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const guard=opts=>runSplit(opts,'reserve');
const last=r=>r.frames.at(-1);
const median={x:0,z:-nose-50,yaw:0,length:100,width:lane};

test('the longitudinal reserve includes only the unfinished part of the check',()=>{
 const room=50;
 for(const v of [0,.1,...speeds.map(k=>k/3.6)]){
  for(const remaining of [0,look/2,look]){
   const b=brakeReserve(v,room,remaining);
   const after=Math.max(0,v-observe*remaining);
   const distance=(v*v-after*after)/(2*observe);
   near(b.normal,buffer+distance+after*after/(2*soft));
   near(b.firm,buffer+distance+after*after/(2*hard));
   near(b.margin,room-b.normal);
   near(b.hardMargin,room-b.firm);
   assert.ok(b.hardMargin>=b.margin);
   if(v===0)assert.equal(b.wait,null);
   else near(b.wait*v,Math.max(0,b.margin));
  }
 }
 const v=13,b=brakeReserve(v,room);
 assert.ok(brakeReserve(v,b.normal-.01).margin<0&&brakeReserve(v,b.normal+.01).margin>0);
 assert.ok(brakeReserve(v,b.firm-.01).hardMargin<0&&brakeReserve(v,b.firm+.01).hardMargin>0);
 assert.ok(b.normal>brakeReserve(v,room,0).normal);
});

test('unobserved, observed clear and occupied lanes stay distinct, including a potential rear surge',()=>{
 const ego={z:0,v:13,length:splitSpec.length};
 const rear={z:12,v:13,length:4.8},front={...rear,z:-12};
 assert.equal(mergeReserve(ego,null),null);
 assert.equal(mergeReserve(ego,[]),Infinity);
 assert.ok(mergeReserve(ego,[front])>0);
 assert.ok(mergeReserve(ego,[{...front,v:10}])<0);
 assert.ok(mergeReserve(ego,[rear])<0);
 assert.ok(mergeReserve(ego,[{...rear,z:20}])>0);
 near(mergeReserve(ego,[front,rear]),mergeReserve(ego,[rear]));
 near(mergeReserve(ego,[{...rear,right:'yield',assist:'early'}]),mergeReserve(ego,[rear]));
});

test('speed changes the intervention point, the projected margin is conserved during the check',()=>{
 let previous=0;
 for(const kmh of speeds){
  const r=guard({room:16,kmh}),f=r.frames[r.decision],v=kmh/3.6;
  near(f.ego.v,v);
  assert.ok(r.early&&r.decision<r.requested&&f.room>previous);
  previous=f.room;
  assert.equal(r.events.filter(e=>e.kind==='early').length,1);
  assert.equal(r.brake,r.decision);
  assert.ok(r.frames[r.decision-1].reserve.margin>v*dt);
  assert.ok(f.reserve.margin>=0&&f.reserve.margin<=v*dt);
  near((r.assessed-r.decision)*dt,look);
  for(let i=r.decision;i<=r.assessed;i++){
   const p=r.frames[i];
   near(p.reserve.looking,(r.assessed-i)*dt);
   near(p.ego.v,v-observe*(i-r.decision)*dt);
   near(p.reserve.margin,f.reserve.margin);
   near(p.reserve.hardMargin,f.reserve.hardMargin);
   near(p.room,nose+p.ego.z-p.ego.length/2);
  }
  assert.ok(r.peak<=soft+.001&&last(r).ego.v<.01&&!r.hit);
  near(last(r).room,buffer,.01);
 }
});

test('hidden traffic cannot influence either the stopping trigger or the pre-check controls',()=>{
 const base=guard({room:16});
 for(const options of [{right:'empty'},{right:'contest',lag:5.5},{right:'yield',lag:10},
                       {right:'close',assist:'early',lag:1},{assist:'late',lag:8}]){
  const r=guard({room:16,...options});
  assert.equal(r.decision,base.decision);
  assert.equal(r.assessed,base.assessed);
  for(let i=0;i<=r.assessed;i++){
   const f=r.frames[i],ref=base.frames[i];
   assert.deepEqual(f.ego,ref.ego);
   if(i===r.assessed)break;
   assert.equal(f.action,ref.action);
   assert.deepEqual(f.reserve,ref.reserve);
   assert.equal(f.reserve.right,null);
  }
  if(options.right==='empty'){
   assert.equal(r.choice.right,Infinity);
   assert.equal(r.frames[r.assessed].action,'right');
  }else assert.ok(Number.isFinite(r.choice.right));
 }
 assert.ok(base.choice.right<0&&base.frames[base.assessed].action==='brake');
});

test('an opening on the left changes the exit, no reliance on automatic braking or assigned intent',()=>{
 const [close,steady,yielding]=['close','steady','yield'].map(left=>guard({left}));
 assert.ok(close.choice.left<steady.choice.left&&steady.choice.left<0&&yielding.choice.left>0);
 assert.ok(last(close).ego.v<.01&&last(steady).ego.v<.01);
 near(last(yielding).ego.x,-lane);
 const opts={lag:5.5,right:'contest'};
 assert.equal(runSplit(opts,'direct').hit.id,'blue');
 const press=guard(opts),hold=guard({...opts,right:'steady',assist:'early'});
 assert.deepEqual(press.frames,hold.frames);
 assert.ok(!press.aeb&&!press.hit&&last(press).ego.v<.01);
});

test('a late request can hit the divider while an earlier check can still finish on the service road',()=>{
 const opts={kmh:60,room:16,right:'empty'};
 assert.deepEqual(splitRuns(opts).map(r=>r.policy),['direct','check','stop']);
 const runs=splitRuns(opts,true);
 assert.deepEqual(runs.map(r=>r.policy),['direct','check','stop','reserve']);
 const reserve=runs.at(-1);
 for(const r of runs.slice(0,3)){
  assert.equal(r.hit.id,'median');
  assert.ok(contactGeometry(last(r).ego,median));
  for(let i=0;i<reserve.decision;i++)assert.deepEqual(r.frames[i],reserve.frames[i]);
 }
 assert.ok(reserve.early&&reserve.choice.length>0&&!reserve.hit);
 near(last(reserve).ego.x,lane);
 const short=guard({room:16,kmh:32,right:'empty'});
 assert.ok(short.choice.length<0&&!short.hit&&last(short).ego.v<.01);
});

test('with 50 m and a clear exit, the guard proceeds and stops reporting in-lane budgets after commitment',()=>{
 for(const kmh of speeds){
  const r=guard({kmh,room:50,right:'empty'});
  assert.equal(r.early,brakeReserve(kmh/3.6,50).margin<0);
  assert.ok(r.choice.right>0&&r.choice.length>0);
  assert.ok(!r.hit&&-last(r).ego.z>nose);
  near(last(r).ego.x,lane);
  for(const f of r.frames){
   if(f.ego.x>1e-8)assert.equal(f.reserve,null);
   assert.equal(contactGeometry(f.ego,median),null);
  }
 }
});

test('32 km/h with 50 m available can stop at the requested buffer without a deceleration floor forcing an early stop',()=>{
 for(const policy of ['stop','check','reserve']){
  const r=runSplit({room:50,kmh:32},policy),end=last(r);
  assert.ok(!r.hit&&end.ego.v<.01&&end.ego.x===0,policy);
  near(end.room,buffer,.01);
  near(nose+end.ego.z-end.ego.length/2,2.5,.01);
 }
});

test('replay uses the current observed gaps and the displayed amount of unfinished checking',()=>{
 for(const r of splitRuns({},true)){
  for(const f of r.frames){
   const b=f.reserve;
   if(!b)continue;
   near(b.normal,brakeReserve(f.ego.v,f.room,b.looking).normal);
   near(b.left,mergeReserve(f.ego,f.queue));
   if(!r.choice||f.i<r.assessed)assert.equal(b.right,null);
   else near(b.right,mergeReserve(f.ego,[f.blue]));
  }
 }
});

test('paired trials use the same 256 traffic draws at three initial speeds',t=>{
 const samples=256,bySpeed={};
 for(const kmh of speeds){
  const counts=bySpeed[kmh]={};
  for(let i=1;i<=samples;i++){
   const seed=i*7919%999999,runs=splitRuns({seed,kmh},true);
   for(const r of runs){
    const stat=counts[r.policy]??={contacts:0,blue:0,median:0,stopped:0,main:0,service:0,early:0,peakMps2:0};
    const end=last(r),label=`${kmh}/${seed}/${r.policy}`;
    assert.deepEqual(r.config,runs[0].config);
    assert.ok(Number.isFinite(r.peak)&&end.t>0,label);
    if(r.early)stat.early++;
    stat.peakMps2=Math.max(stat.peakMps2,r.peak);
    if(r.hit){
     assert.ok(r.hit.id==='blue'||r.hit.id==='median',label);
     stat.contacts++;stat[r.hit.id]++;
    }else if(end.ego.v<.01){
     assert.ok(end.room>0&&end.ego.x===0,label);
     stat.stopped++;
    }else{
     assert.ok(-end.ego.z>nose+7&&Math.abs(end.ego.x)>lane/2,label);
     if(end.ego.x<0)stat.main++;
     else stat.service++;
    }
   }
  }
  for(const row of Object.values(counts)){
   assert.equal(row.contacts+row.main+row.service+row.stopped,samples);
   row.peakMps2=+row.peakMps2.toFixed(4);
  }
  const r=counts.reserve;
  assert.equal(r.contacts,0);
  assert.ok(r.service>0&&r.stopped>0&&r.peakMps2<=soft+.001);
  assert.ok(counts.direct.blue>0);
  t.diagnostic(JSON.stringify({kmh,counts}));
 }
 assert.ok(bySpeed[46.8].reserve.main>0);
 assert.ok(bySpeed[60].check.median>0&&bySpeed[60].stop.median>0);
 assert.ok(bySpeed[32].reserve.early<bySpeed[46.8].reserve.early&&bySpeed[46.8].reserve.early<bySpeed[60].reserve.early);
 const summary={samplesPerSpeed:samples,speedsKmh:speeds,seedRule:'i * 7919 % 999999, i = 1..256',
  hz:splitHz,model:reserveModel,bySpeed};
 mkdirSync('build/reserve',{recursive:true});
 writeFileSync('build/reserve/cases.json',JSON.stringify(summary,null,2)+'\n');
});
