import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {vehicleSpecs} from './web/drive_dynamics.js';
import {axes} from './web/drive_net.js';
import {contactGeometry} from './web/drive_sim.js';
import {lane,nose,splitChoices,splitConfig,splitHz,splitRuns,runSplit} from './web/drive_split.js';

const last=r=>r.frames.at(-1);
const event=(r,kind)=>r.events.find(e=>e.kind===kind)?.frame;
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const median={id:'median',x:0,z:-nose-50,yaw:0,width:lane,length:100};
function sameBefore(r,ref,n){
 for(let i=0;i<n;i++)assert.deepEqual(r.frames[i],ref.frames[i],`frame ${i} (${r.policy})`);
}

// Recompute first contact from the replay poses independently of the run result.
function verifyHits(r){
 const end=last(r);
 for(const f of r.frames){
  const others=[...f.queue,median];
  if(f.blue)others.push(f.blue);
  const touches=others.filter(a=>contactGeometry(f.ego,a));
  if(f!==end||!r.hit){
   assert.equal(touches.length,0,`unreported contact at frame ${f.i}`);
   assert.equal(f.hit,null);
  }else{
   const a=touches.find(x=>x.id===r.hit.id);
   assert.ok(a);
   assert.deepEqual(f.hit,r.hit);
   assert.equal(contactGeometry(f.ego,a).side,r.hit.side);
   assert.equal(contactGeometry(a,f.ego).side,r.hit.other);
   for(const car of [a,f.ego]){
    const p=axes(car,r.hit);
    assert.ok(Math.abs(p.s)<=car.length/2+1e-6&&Math.abs(p.r)<=car.width/2+1e-6);
   }
  }
 }
 assert.equal(event(r,'contact'),r.hit?end.i:undefined);
}

test('five-lane cross section, 100 m fourth lane and first contact at opposite corners',()=>{
 const r=runSplit(),f=r.frames[0],car=vehicleSpecs['2025'];
 assert.equal(nose,100);
 assert.equal(f.ego.x,0);
 near(f.ego.z,0);
 near(f.ego.width,car.width);
 near(f.ego.length,car.length);
 near(f.room,nose-car.length/2);
 assert.equal(f.queue.length,3);
 assert.ok(f.queue.every(a=>a.x===-lane));
 const [lead,middle,tail]=f.queue;
 assert.ok(lead.z<middle.z&&middle.z<tail.z);
 assert.equal(f.blue.x,lane);
 near(f.blue.z-f.ego.z,r.config.lag);
 const at=r.frames[r.decision];
 assert.ok(at.room<=r.config.room&&r.frames[r.decision-1].room>r.config.room);
 assert.ok(at.blue.z>at.ego.z&&at.ego.x===0);
 verifyHits(r);
 assert.equal(r.hit.id,'blue');
 assert.equal(r.hit.side,'右后');
 assert.equal(r.hit.other,'左前');
 const {ego,blue}=last(r),p=axes(ego,r.hit),q=axes(blue,r.hit);
 assert.ok(p.r>.4*ego.width&&p.s<-.36*ego.length);
 assert.ok(q.r<-.4*blue.width&&q.s>.4*blue.length);
});

test('changing rear offset, closing speed or yielding moves or removes contact',()=>{
 const side=runSplit({lag:2.5}),behind=runSplit({lag:6});
 const closing=runSplit({right:'close'}),yielding=runSplit({right:'yield'});
 for(const r of [side,behind,closing,yielding])verifyHits(r);
 assert.equal(side.hit.side,'右侧');
 assert.equal(closing.hit.id,'blue');
 assert.equal(closing.hit.side,'右前');
 for(const r of [behind,yielding]){
  assert.equal(r.hit,null);
  near(last(r).ego.x,lane);
 }
});

test('timeline markers point to the first recorded change of each adjacent driver',()=>{
 for(const mode of ['close','yield']){
  const r=runSplit({left:mode,right:mode});
  for(const side of ['left','right']){
   const i=r.frames.findIndex(f=>f[side]===mode);
   assert.ok(i>0);
   assert.equal(event(r,side+'-'+mode),i);
  }
 }
});

test('median is solid on a late turn even with an empty service road',()=>{
 const late=runSplit({room:16,right:'empty'}),roomy=runSplit({room:34,right:'empty'});
 for(const r of [late,roomy])verifyHits(r);
 assert.equal(late.hit.id,'median');
 assert.ok(-late.hit.z>=nose&&Math.abs(late.hit.x)<=lane/2);
 assert.equal(roomy.hit,null);
 assert.ok(last(roomy).room<0);
 near(last(roomy).ego.x,lane);
});

test('generic early and delayed brake models react only after lateral movement',()=>{
 const [off,early,late]=['off','early','late'].map(assist=>runSplit({assist}));
 assert.equal(off.aeb,false);
 assert.equal(event(off,'aeb'),undefined);
 assert.ok(event(early,'aeb')<event(late,'aeb'));
 for(const r of [early,late]){
  verifyHits(r);
  const i=event(r,'aeb');
  assert.ok(r.aeb&&i>r.decision&&r.frames[i-1].ego.x>0);
  sameBefore(r,off,i);
  assert.ok(r.frames[i].blue.brake&&r.frames[i].blue.v<r.frames[i-1].blue.v);
 }
 assert.equal(early.hit,null);
 assert.equal(late.hit.id,'blue');
 assert.equal(runSplit({assist:'early'},'stop').aeb,false);
});

test('third-lane behaviour affects the opening and the recheck',()=>{
 const [close,steady,yielding]=['close','steady','yield'].map(left=>runSplit({left},'check'));
 const speed=r=>r.frames[r.decision].queue[1].v;
 assert.ok(speed(close)>speed(steady)&&speed(steady)>speed(yielding));
 near(speed(steady),steady.frames[0].queue[1].v);
 for(const r of [close,steady,yielding]){
  verifyHits(r);
  assert.equal(r.hit,null);
  assert.ok(r.frames.every(({queue:[a,b,c]})=>a.z+a.length<b.z&&b.z+b.length<c.z));
 }
 assert.ok(last(close).ego.v<.01&&last(close).room>0);
 near(last(yielding).ego.x,-lane);
});

test('an empty service road has no phantom target or braking event',()=>{
 for(const r of splitRuns({right:'empty',assist:'early'})){
  assert.ok(r.frames.every(f=>f.blue===null));
  assert.equal(r.hit,null);
  assert.equal(r.aeb,false);
  if(r.policy==='stop')assert.ok(last(r).room>0&&last(r).ego.v<.01);
  else near(last(r).ego.x,lane);
 }
});

test('rechecking costs time and slows the same way before the right side is assessed',()=>{
 const occupied=runSplit({},'check'),empty=runSplit({right:'empty'},'check');
 const {decision,assessed,frames}=occupied;
 assert.ok(assessed>decision&&frames[assessed].ego.v<frames[decision].ego.v);
 for(let i=decision;i<=assessed;i++){
  assert.deepEqual(frames[i].ego,empty.frames[i].ego);
  assert.equal(frames[i].ego.x,0);
 }
 assert.notEqual(frames[assessed].action,empty.frames[assessed].action);
});

test('later braking costs more deceleration and leaves less space',()=>{
 const early=runSplit({room:42},'stop'),late=runSplit({room:16},'stop');
 assert.ok(early.brake<late.brake&&early.peak<late.peak);
 assert.ok(last(early).room>last(late).room);
 for(const r of [early,late]){
  assert.ok(!r.hit&&last(r).room>0&&last(r).ego.v<.01);
  assert.ok(r.frames.every(f=>f.ego.x===0));
 }
});

test('same seed reproduces the full experiment, policies share pre-decision history',()=>{
 const options={seed:3719};
 const original=splitRuns(options);
 runSplit({seed:555});
 assert.deepEqual(splitRuns(options),original);
 assert.notDeepEqual(splitConfig({seed:3720}),original[0].config);
 for(const runs of [splitRuns(),original,splitRuns({seed:7,assist:'early'})]){
  const ref=runs[0],i=ref.decision;
  assert.equal(runs.length,3);
  for(const r of runs){
   assert.equal(r.decision,i);
   assert.equal(event(r,'decision'),i);
   assert.deepEqual(r.config,ref.config);
   sameBefore(r,ref,i);
   for(const key of ['ego','queue','blue'])assert.deepEqual(r.frames[i][key],ref.frames[i][key]);
  }
 }
});

test('a driver can press a previously clear gap after lateral motion and still brake independently',()=>{
 const opts={lag:5.5,right:'contest'};
 const steady=runSplit({lag:5.5}),push=runSplit(opts),back=runSplit({...opts,assist:'early'});
 const observed=event(push,'right-contest');
 assert.ok(observed>push.decision&&push.frames[observed-1].ego.x>0);
 assert.equal(event(runSplit(opts,'stop'),'right-contest'),undefined);
 sameBefore(push,steady,observed);
 assert.equal(steady.hit,null);
 assert.equal(push.hit.side,'右后');
 assert.equal(back.hit,null);
 assert.ok(event(back,'aeb')>observed);
 verifyHits(push);verifyHits(back);
});

test('too little room to look and then brake can still result in a divider contact',()=>{
 const r=runSplit({room:16},'check');
 assert.equal(r.hit.id,'median');
 verifyHits(r);
});

test('paired seeded sweep contains both contacts and clear passages',t=>{
 const total=256,seedAt=i=>i*7919%999999;
 const counts=Object.fromEntries(['direct','check','stop'].map(p=>[p,{contacts:0,stopped:0,main:0,service:0}]));
 const choices={left:{},right:{},assist:{}};
 const bump=(obj,key)=>obj[key]=(obj[key]||0)+1;
 for(let i=1;i<=total;i++){
  const seed=seedAt(i),runs=splitRuns({seed}),cfg=runs[0].config;
  for(const key of Object.keys(choices))bump(choices[key],cfg[key]);
  for(const r of runs){
   const f=last(r),stats=counts[r.policy],label=`${seed}/${r.policy}`;
   assert.deepEqual(r.config,cfg);
   assert.ok(f.i>r.decision&&f.i===r.frames.length-1,label);
   near(f.t,f.i/splitHz);
   assert.ok([f.ego.v,f.ego.x,f.ego.z,f.room,r.peak].every(Number.isFinite),label);
   if(r.hit){
    assert.ok(cfg.right!=='empty'&&r.hit.id==='blue',label);
    stats.contacts++;
   }else if(f.ego.v<.01){
    assert.ok(f.room>0,label);
    stats.stopped++;
   }else{
    assert.ok(-f.ego.z>nose&&Math.abs(f.ego.x)>lane/2,label);
    if(f.ego.x<0)stats.main++;
    else stats.service++;
   }
  }
 }
 for(const key of Object.keys(choices))
  assert.deepEqual(Object.keys(choices[key]).sort(),Object.keys(splitChoices[key]).sort());
 for(const stats of Object.values(counts))assert.equal(Object.values(stats).reduce((a,b)=>a+b,0),total);
 assert.ok(counts.direct.contacts>0&&counts.direct.service>0);
 assert.equal(counts.check.contacts,0);
 assert.ok(counts.check.stopped&&counts.check.service&&counts.check.main);
 assert.equal(counts.stop.stopped,total);
 const summary={samples:total,seedRule:'(i * 7919) % 999999, i = 1..samples',hz:splitHz,choices,counts};
 t.diagnostic(JSON.stringify(counts));
 mkdirSync('build/split',{recursive:true});
 writeFileSync('build/split/cases.json',JSON.stringify(summary,null,2)+'\n');
});
