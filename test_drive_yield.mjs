// node --test test_drive_yield.mjs
// node test_drive_yield.mjs --stress                (all 97 slider positions)
// node test_drive_yield.mjs --front=44,50,82,124,140 (selected positions)
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {selectChassis} from './web/drive_dynamics.js';
import {RoadTrip} from './web/drive_sim.js';
import {createPassTrial} from './web/drive_overtake.js';

const net=makeNet(),dt=1/60;
function start({model,wet,pair,front}){
 selectChassis(model);
 const trip=new RoadTrip(net,34,'highway'),car=trip.car;
 const trial=createPassTrial(trip,{reaction:'follow',front,wet,pair});
 const {config,initial}=trial;
 assert.equal(config.reaction,'follow');
 assert.equal(config.front,front);
 assert.equal(config.pair,pair);
 assert.equal(config.model,model);
 assert.equal(initial.length,pair?3:2);
 assert.equal(initial[0].roadS-car.roadS,front);
 assert.equal(initial[1].roadS-car.roadS,-38);
 if(pair)assert.equal(initial[2].roadS-initial[1].roadS,-54);
 function step(){
  trip.tick(dt,trial.update(dt,trip.time,car),{},config.profile);
  return trial.after();
 }
 return {trip,car,trial,step};
}

function run(options,manual=false){
 const {trip,car,trial,step}=start(options);
 const tail=trial.initial.at(-1),tag=JSON.stringify(options);
 const bumper=(tailS,egoS)=>tailS-egoS-(tail.length+car.length)/2-car.centerForward;
 // Verify the exported measurements against the actual pedals at 60 Hz,
 // including any brake pulses that fall between the 10 Hz replay frames.
 let coast=0,peak=0,minimum=car.v,crossed=false;
 for(let i=0;i<=trial.config.duration*60;i++){
  if(manual&&i===60){
   assert.ok(trip.passing.glide);
   assert.ok(trip.toggle(false));
   assert.equal(trip.passing.glide,null);
   assert.equal(trip.passing.indicator,0);
  }
  if(manual&&i===78)assert.ok(trip.toggle(true));
  const done=step();
  if(!crossed){
   if(car.throttle<1e-6&&car.braking<1e-6)coast++;
   peak=Math.max(peak,car.braking);
   minimum=Math.min(minimum,car.v);
   crossed=car.roadR<=4.275;
  }
  if(!done)continue;
  const r=trial.finish();
  if(manual)return r;
  const {comparison:ref,yieldStats:y}=r;
  assert.ok(r.success&&r.completed===1&&!r.contacts,tag);
  assert.equal(ref.version,'1.16');
  assert.ok(ref.completed===1&&ref.firstContact===null,tag);
  assert.equal(r.returnBrake,0,tag);
  assert.ok(y.clearedAt>0&&y.clearedAt<y.leftAt&&y.leftAt<y.crossedAt,tag);
  assert.ok(Math.abs(y.peakBrake-peak)<1e-6&&Math.abs(y.coastTime-coast*dt)<1e-6,tag);
  assert.equal(y.minSpeed,minimum,tag);
  assert.equal(y.leftAt,r.events.find(e=>e.phase==='left').t,tag);
  const shared=ref.frames;
  assert.equal(shared.at(-1).t,Math.min(r.at,ref.at),tag);
  const gap=f=>bumper(options.pair?f.second:f.blue,f.current.s);
  const clear=shared.findIndex(f=>f.t===y.clearedAt);
  assert.ok(clear>0&&gap(shared[clear-1])<0&&gap(shared[clear])>=0,tag);
  const entry=shared.find(f=>f.t===y.crossedAt);
  assert.ok(entry.current.r<=4.275&&y.entryGap>18,tag);
  assert.equal(gap(entry),y.entryGap,tag);
  return r;
 }
 assert.fail('trial timeout: '+tag);
}

function matrix(distances,check){
 for(const model of ['2025','2027'])for(const wet of [false,true])
  for(const pair of [false,true])for(const front of distances)
   check({model,wet,pair,front});
}

test('single and paired fast cars, live measurements and a complete 1.16 reference',()=>{
 matrix([82,124],options=>{
  const r=run(options),y=r.yieldStats,old=r.comparison.yieldStats;
  assert.ok(y.leftAt<old.leftAt&&y.entryGap<old.entryGap&&y.minSpeed>old.minSpeed);
  assert.ok(y.peakBrake<old.peakBrake&&r.at<r.comparison.at);
  if(!options.pair&&options.front===124){
   assert.ok(y.coastTime>6&&y.peakBrake<1e-6);
   assert.ok(r.comparison.at>r.time,'reference must continue beyond the live post-roll');
  }
  if(!options.pair&&options.front===82)assert.ok(y.peakBrake>.05);
 });
});

test('even a brief manual takeover invalidates both scores after re-engaging',()=>{
 const r=run({model:'2025',front:124,wet:false,pair:true},true);
 assert.ok(r.manual&&!r.success&&r.frames.some(f=>f.phase==='manual'));
 assert.equal(r.yieldStats,null);
 assert.equal(r.comparison,null);
});

test('wet leader stop at launch: 50 m clears, 44 m is a contact control',()=>{
 for(const model of ['2025','2027'])for(const front of [50,44]){
  const {trip,car,trial,step}=start({model,front,wet:true,pair:false});
  const lead=trial.initial[0];
  let emergency=false,peak=0;
  // Move the original actor, including its brake lamps. No artificial
  // emergency command or injected estimate of the leader's deceleration.
  lead.braking=true;
  for(let i=0;i<12*60&&!trip.contacts;i++){
   lead.v=Math.max(0,lead.v-5.8*dt);
   step();
   emergency||=trip.action==='紧急制动';
   peak=Math.max(peak,car.braking);
  }
  assert.ok(emergency&&peak>.7&&trip.shifts===0);
  if(front===50){
   assert.equal(trip.contacts,0);
   assert.ok(car.v<.05&&lead.v===0);
   assert.ok(lead.roadS-car.roadS-(lead.length+car.length)/2-car.centerForward>1);
  }else{
   assert.equal(trip.lastContact?.id,lead.id);
   assert.ok(trip.lastContact.overlapM>0);
  }
 }
});

const selected=process.argv.find(s=>s.startsWith('--front='));
if(selected||process.argv.includes('--stress'))test('constant-speed lead, selected distances',t=>{
 const distances=selected?[...new Set(selected.slice(8).split(',').map(Number))]:
  Array.from({length:97},(_,i)=>44+i);
 assert.ok(distances.every(d=>Number.isInteger(d)&&d>=44&&d<=140),'front must be 44–140 m');
 let runs=0,faster=0,lowerPeak=0,minEntry=Infinity;
 matrix(distances,options=>{
  const r=run(options);
  runs++;
  if(r.at<r.comparison.at)faster++;
  if(r.yieldStats.peakBrake<r.comparison.yieldStats.peakBrake)lowerPeak++;
  minEntry=Math.min(minEntry,r.yieldStats.entryGap);
 });
 t.diagnostic(JSON.stringify({runs,faster,lowerPeak,minEntry}));
});
