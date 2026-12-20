import test from 'node:test';
import assert from 'node:assert/strict';
import {createRearObserver,rearNeed} from './web/drive_rear.js';
import {selectChassis} from './web/drive_dynamics.js';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {createPassTrial} from './web/drive_overtake.js';

const dt=1/60,car={dir:1,v:30,accel:0};
test('closing alone, a one-frame outlier and a speed step are not evidence of acceleration',()=>{
 const observer=createRearObserver();
 for(let i=0;i<100;i++){
  const speed=i===32?30.4:i>=56?30.3:30;
  const rear=observer.begin(dt,{...car,v:30-i*.03,accel:-1.8},'left',false)('a',46-i*.05,speed);
  assert.equal(rear.block,false);
  assert.ok(['watch','steady'].includes(rear.status));
 }
});

test('multiple cars, changing identities and dropped tracks',()=>{
 for(const reverse of [false,true]){
  const rear=createRearObserver();
  let worst;
  for(let i=0;i<20;i++){
   const consider=rear.begin(dt,car,'left',false);
   const observations=[['close',51,27],['far',64,30+i*.05]];
   if(reverse)observations.reverse();
   for(const o of observations)worst=consider(...o);
  }
  assert.equal(worst.id,'far');
  assert.ok(worst.block&&worst.forecast<0&&worst.margin>0);
  assert.equal(rear.begin(dt,car,'left',false)('other',64,31).status,'watch');
  rear.begin(dt,car,'left',false);
  assert.equal(rear.begin(dt,car,'left',false)('other',64,31).status,'watch');
  assert.equal(rear.begin(dt,car,'right',false)('other',64,31).status,'watch');
  for(let i=0;i<18;i++)rear.begin(dt,car,'right',false)('other',64,31);
  assert.equal(rear.begin(dt,car,'right',false)('other',99,31).status,'watch');
 }
});

test('lateral side, wet margin, out-of-band jumps and sample rate',()=>{
 for(const hz of [30,50,60,120])for(const wet of [true,false]){
  const observer=createRearObserver();
  let r;
  for(let i=0;i<=hz/2;i++)
   r=observer.begin(1/hz,car,'right',wet)(0,72,30+3*i/hz);
  assert.equal(r.status,'press');
  assert.equal(r.lane,'right');
  assert.equal(r.margin,72-rearNeed(30,r.speed,wet));
  assert.ok(r.block);
  assert.equal(observer.begin(1/hz,car,'right',wet)(0,72,39).status,'watch');
 }
});

const net=makeNet();
function run(model,wet,reaction,manual=false,params={}){
 selectChassis(model);
 const t=new RoadTrip(net,34,'highway'),trial=createPassTrial(t,{wet,reaction,...params});
 for(let i=0;i<=trial.config.duration*60;i++){
  if(manual&&i===100)t.toggle(false);
  t.tick(dt,trial.update(dt,t.time,t.car),{},trial.config.profile);
  if(trial.after())return {...trial.finish(),log:t.events};
 }
 assert.fail('experiment did not stop');
}

for(const model of ['2025','2027'])for(const wet of [false,true]){
 test('shared traffic with independent decisions '+model+(wet?' wet':' dry'),()=>{
  const reports={};
  for(const reaction of ['far','steady','press','yield','feint']){
   const r=reports[reaction]=run(model,wet,reaction);
   assert.ok(r.success&&!r.contacts&&r.completed===1&&r.at<r.config.duration);
   assert.equal(r.config.model,model);
   const {frames,firstContact}=r.comparison;
   const cut=r.events.find(e=>e.phase==='waiting'&&e.trend?.block);
   assert.equal(firstContact,null);
   assert.ok(r.comparison.completed===1&&r.comparison.returnBrake>.4&&r.returnBrake===0);
   assert.ok(frames.every(f=>Number.isFinite(f.current.throttle)&&Number.isFinite(f.baseline.braking)));
   assert.ok(Math.abs(frames.at(-1).t-Math.min(r.at,r.comparison.at))<1e-6);
   if(['steady','yield'].includes(reaction)||reaction==='far'&&!wet){
    assert.equal(cut,undefined);
    if(reaction!=='yield'){
     const move=r.events.find(e=>e.phase==='left');
     assert.ok(move.t>=1.88&&move.t<1.91);
     assert.ok(r.frames.filter(f=>f.t<=move.t).every(f=>f.braking===0));
     if(!wet){
      assert.ok(Math.max(...r.frames.filter(f=>f.t<move.t).map(f=>f.throttle))>(model==='2025'?.95:.85));
      assert.ok(r.frames.find(f=>f.t>=move.t).v*3.6>119);
      assert.ok(r.at<15);
     }
    }
   }else{
    assert.ok(cut&&cut.trend.forecast<0&&cut.trend.margin>0);
    const blink=r.events.filter(e=>e.phase==='signalLeft');
    assert.equal(blink.length,2);
    assert.ok(blink[0].t<cut.t&&blink[1].t>cut.t+.48);
    assert.ok(r.events.find(e=>e.phase==='left').t-blink[1].t>1.39);
    assert.deepEqual(r.log.find(e=>e.rear)?.rear,cut.trend);
   }
   if(reaction==='far'&&!wet){
    assert.ok(r.comparison.at-r.at>13);
    assert.ok(r.frames.every(f=>f.braking===0));
    assert.ok(frames.some(f=>f.current.phase==='right'&&f.baseline.phase!=='right'));
   }
  }
  // The planner cannot infer the selected scenario before a car responds.
  const until=(key,t)=>reports[key].frames.filter(p=>p.t<=t);
  assert.deepEqual(until('far',1.4),until('steady',1.4));
  assert.deepEqual(until('press',.7),until('yield',.7));
  assert.deepEqual(until('press',1.8),until('feint',1.8));
 });
}
test('continue the reference car after the common recording ends',()=>{
 const r=run('2025',true,'far',false,{space:112,accel:.9});
 assert.ok(r.success&&r.comparison.completed&&!r.comparison.firstContact);
 assert.ok(r.comparison.frames.some(f=>f.baseline.phase==='cancel'));
 assert.equal(r.comparison.frames.at(-1).t,r.at);
 assert.ok(Math.abs(r.comparison.at-36.73333)<.01&&r.at<17);
 assert.ok(r.comparison.returnBrake>.45&&r.returnBrake===0);
});
test('no counterfactual verdict on manual intervention or classic trials',()=>{
 const manual=run('2025',false,'far',true);
 assert.ok(manual.manual&&!manual.success);
 assert.equal(manual.comparison,null);
 assert.equal(run('2025',false,'classic').comparison,null);
});
