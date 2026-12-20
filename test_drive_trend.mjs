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
   const initial=frames.slice(0,5);
   for(const f of initial)assert.deepEqual(f.current,f.baseline);
   if(['steady','yield'].includes(reaction)){
    assert.equal(cut,undefined);
    assert.ok(frames.every(f=>f.current.s===f.baseline.s&&f.current.r===f.baseline.r));
    assert.equal(r.comparison.completed,1);
   }else{
    assert.ok(cut&&cut.trend.forecast<0&&cut.trend.margin>0);
    const blink=r.events.filter(e=>e.phase==='signalLeft');
    assert.equal(blink.length,2);
    assert.ok(blink[0].t<cut.t&&blink[1].t>cut.t+.48);
    assert.ok(r.events.find(e=>e.phase==='left').t-blink[1].t>1.39);
    assert.deepEqual(r.log.find(e=>e.rear)?.rear,cut.trend);
   }
   if(reaction==='far'&&!wet){
    assert.ok(firstContact>10&&firstContact<14);
    assert.ok(frames.at(-1).baseline.contact&&!frames.at(-1).current.contact);
    assert.ok(Math.abs(frames.at(-1).t-firstContact)<1e-6);
   }else assert.equal(firstContact,null);
  }
  // The planner cannot infer the selected scenario before a car responds.
  const until=(key,t)=>reports[key].frames.filter(p=>p.t<=t);
  assert.deepEqual(until('far',1.4),until('steady',1.4));
  assert.deepEqual(until('press',.7),until('yield',.7));
  assert.deepEqual(until('press',1.8),until('feint',1.8));
 });
}
test('replay a matrix point where the old strategy finishes sooner',()=>{
 const r=run('2025',true,'far',false,{space:112,accel:.9});
 const cancel=r.events.find(e=>e.phase==='cancel');
 assert.ok(cancel.trend.block&&cancel.trend.margin>0);
 assert.ok(r.success&&r.comparison.completed&&!r.comparison.firstContact);
 assert.ok(Math.abs(r.at-r.comparison.at-15.55)<.01);
});
test('no counterfactual verdict on manual intervention or classic trials',()=>{
 const manual=run('2025',false,'far',true);
 assert.ok(manual.manual&&!manual.success);
 assert.equal(manual.comparison,null);
 assert.equal(run('2025',false,'classic').comparison,null);
});
