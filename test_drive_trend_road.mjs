import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {selectChassis,resetDynamics} from './web/drive_dynamics.js';
import {createPassing,makePassTraffic} from './web/drive_passing.js';

const net=makeNet(),road=net.express,dt=1/60;
function launch({model='2025',dir=1,wet=false,space=60,v=31,rearV=31,baseline=false}={}){
 selectChassis(model);
 const trip=new RoadTrip(net,34,'highway'),c=trip.car;
 const s=dir>0?road.entry+1275:road.exit-1275,p=road.at(s,6.1*dir);
 Object.assign(c,{x:p.x,y:p.y,z:p.z,roadS:s,roadR:p.r,dir,yaw:p.yaw+(dir<0?Math.PI:0),
  grade:dir*p.grade,v,gear:1});
 if(baseline)trip.passing=createPassing({proactive:false});
 resetDynamics(c);trip.wet=wet;trip.navigate(dir>0?34:32);
 const flow=makePassTraffic(road,c,true,82),[lead,rear]=flow(0,0,c),state=trip.passing;
 assert.equal((lead.roadS-s)*dir,82);
 Object.assign(rear,{roadS:s-dir*space,v:rearV});
 flow(0,0,c);
 function step(accel=0,limit=41){
  rear.v=Math.max(19,Math.min(limit,rear.v+accel*dt));
  rear.braking=accel<0&&rear.v>19;
  const traffic=flow(dt,trip.time,c),distance=(c.roadS-rear.roadS)*dir;
  // Measure the original rear clearance from the same pre-control snapshot as RoadTrip.
  const gap=distance-(c.length+rear.length)/2-Math.abs(c.centerForward||0);
  const margin=gap-Math.max(20,rear.v*(wet?1.25:1))-Math.max(0,rear.v-c.v)*(wet?6.8:5.8);
  trip.tick(dt,traffic);
  if(!baseline)assert.equal(trip.contacts,0);
  return {distance,gap,margin};
 }
 return {trip,c,state,rear,step};
}

function run(kind,options){
 // The extra close car starts braking independently: the gap is too small
 // for the initial signal. Other drivers respond only to the first blink.
 const close=kind==='close',push=kind==='press'||kind==='reverse';
 const {trip,c,state,rear,step}=launch({...options,space:close?21:60});
 let first=null,signal=null,blocked=-1,drops=0,sawYield=false,sawTight=false;
 for(let i=0;i<35*60&&!state.completed;i++){
  const age=close?i*dt:first==null?0:(i-first-1)*dt;
  const accelerating=kind==='press'||kind==='reverse'&&age<1.35;
  const before=state.phase;
  const {distance,gap,margin}=step(age<.2?0:accelerating?3.5:-4);
  const {phase,trend,indicator}=state;
  if(phase==='signalLeft')assert.equal(indicator,-1);
  if(phase==='signalRight')assert.equal(indicator,1);
  if(phase==='waiting'||phase==='signalLeft')assert.ok(c.roadR*options.dir>5.65);
  if(distance>0&&(before==='waiting'||before==='signalLeft')){
   if(trend?.status==='yield'){
    assert.equal(trend.id,rear.id);
    assert.ok(trend.accel<0);
    sawYield=true;
    sawTight||=margin<0;
   }
   if(margin<0||trend?.block){
    blocked=i;
    assert.equal(phase,'waiting');
    assert.equal(indicator,0);
   }
  }
  if(before===phase)continue;
  if(before==='signalLeft'&&phase==='waiting'){
   drops++;
   assert.ok(push&&age>=.2&&age<1.35);
   assert.equal(indicator,0);
   assert.equal(trip.laneMove,null);
   assert.equal(trip.shifts,0);
   assert.ok(margin>0,'signal must drop before the old rear threshold is breached');
   assert.equal(trend.id,rear.id);
   assert.equal(trend.lane,'left');
   assert.equal(trend.status,'press');
   assert.ok(Math.abs(trend.gap-gap)<1e-6&&Math.abs(trend.margin-margin)<1e-6);
   assert.ok(trend.accel>0&&trend.forecast<0&&trend.block);
  }
  if(phase==='signalLeft'){
   assert.ok(i-blocked>=29,'observe again after the gap reopens');
   first??=i;
   signal=i;
   if(drops&&kind==='reverse')assert.ok(sawYield&&distance>0);
  }
  if(phase==='signalRight')signal=i;
  if(phase==='left'||phase==='right'){
   assert.equal(before,phase==='left'?'signalLeft':'signalRight');
   assert.ok((i-signal)*dt>1.38,'a cancelled signal earns no time credit');
   if(phase==='left')assert.ok(kind==='press'?distance<-30:distance>0&&margin>=0);
  }
 }
 assert.equal(drops,push?1:0);
 if(!close)assert.ok(first!=null&&first*dt<1);
 if(kind!=='press')assert.ok(sawYield);
 if(close||kind==='reverse')assert.ok(sawTight,'a yield must not override a short gap');
 assert.equal(trip.shifts,2);
 assert.equal(state.completed,1);
 assert.ok(Math.abs(c.roadR*options.dir-6.1)<.42);
}

for(const kind of ['press','yield','reverse','close']){
 test('rear response on the expressway: '+kind,()=>{
  for(const model of ['2025','2027'])for(const wet of [false,true])for(const dir of [1,-1]){
   run(kind,{model,wet,dir});
  }
 });
}

// Freeze the former follow-first decision as the reference. The active
// car may now clear the gap ahead of this follower instead of waiting.
function latePush({v=31,space,wet=false,at=1.4,during='signalLeft',accel=3.7}){
 const {trip,c,state,rear,step}=launch({space,v,rearV:27,wet,baseline:true});
 const start=Math.round(at/dt);
 let cleared=false;
 for(let i=0;i<40*60&&!state.completed;i++){
  if(i===start)assert.equal(state.phase,during);
  step(i>=start?accel:0,39.95);
  assert.equal(trip.contacts,0);
  if(rear.roadS-c.roadS>30)cleared=true;
  if(!cleared){
   const angle=c.yaw-road.at(c.roadS).yaw;
   const edge=c.roadR-c.width/2-(c.length/2+Math.abs(c.centerForward))*Math.abs(Math.sin(angle));
   assert.ok(edge>4.275,'car body crossed the lane line at '+space+' m');
  }
 }
 assert.ok(cleared);
 assert.equal(state.completed,1);
}

// With a speed-only check all three accelerating cars hit the ego after
// it had already settled in the passing lane. Allow an early, in-lane abort.
test('late acceleration from far behind: stay inside the lane until the car clears',()=>{
 for(const v of [27,31])for(const space of [94,100,108])latePush({v,space});
});

test('wet road: a late push during early lateral motion still allows a safe withdrawal',()=>{
 latePush({space:100,wet:true,at:2,during:'left'});
});

test('sustained gentle acceleration below the short-window speed threshold',()=>{
 latePush({space:60,accel:1.1});
});

test('sustained acceleration must be caught before the 30% withdrawal boundary',()=>{
 latePush({space:108,accel:1.3});
 latePush({space:120,accel:1.6});
});

test('the same car 100 m back at constant speed leaves the original pass available',()=>{
 for(const v of [27,31]){
  const {trip,state,step}=launch({space:100,v,rearV:27});
  let moved;
  for(let i=0;i<30*60&&!state.completed;i++){
   step();
   if(state.phase==='left')moved??=trip.time;
  }
  assert.ok(moved<2);
  assert.equal(trip.shifts,2);
  assert.equal(state.completed,1);
 }
});

test('manual takeover clears the observed acceleration even for the same car ID',()=>{
 const {trip,state,rear,step}=launch();
 while(state.phase!=='signalLeft'&&trip.time<1)step();
 assert.equal(state.phase,'signalLeft');
 for(let i=0;i<12;i++)step();
 while(state.phase==='signalLeft'&&trip.time<2)step(3.5);
 assert.equal(state.trend.status,'press');
 assert.ok(state.trend.block);
 assert.ok(trip.toggle(false));
 assert.equal(state.trend,null);
 step();
 assert.equal(state.trend,null);
 assert.ok(trip.toggle(true));
 step();
 assert.equal(state.phase,'waiting');
 assert.equal(state.trend.id,rear.id);
 assert.equal(state.trend.status,'watch');
});

// A repeatable stress matrix, not a distribution of real drivers. Every
// follower accelerates for as long as it takes to reach the same speed cap.
test('paired sweep of late accelerations on dry and wet pavement',async()=>{
 const cases=[];
 function simulate(space,accel,wet,baseline){
  const {trip,state,step}=launch({space,wet,rearV:27,baseline});
  let returnBrake=null,closest=Infinity;
  for(let i=0;i<45*60&&!state.completed&&!trip.contacts;i++){
   const {gap,distance}=step(i>=84?accel:0,39.95);
   if(distance>0&&trip.car.roadR<4.6)closest=Math.min(closest,gap);
   if(['signalRight','right','done'].includes(state.phase))returnBrake=Math.max(returnBrake??0,trip.car.braking);
  }
  return {contact:!!trip.contacts,completed:!!state.completed,time:Math.round(trip.time*60)/60,
   returnBrake,closest:Number.isFinite(closest)?closest:null};
 }
 for(const wet of [false,true])for(const space of [45,52,60,70,80,90,94,100,108,112,120,130,140]){
  for(const accel of [.9,1.1,1.3,1.6,2,2.5,3.5]){
   const old=simulate(space,accel,wet,true),current=simulate(space,accel,wet,false);
   const row={space,accel,wet,old,current};
   cases.push(row);
   assert.ok(current.completed&&!current.contact,JSON.stringify(row));
   assert.ok(current.returnBrake!==null&&current.returnBrake<.01,JSON.stringify(row));
   if(current.closest!==null)assert.ok(current.closest>25,JSON.stringify(row));
  }
 }
 assert.equal(cases.length,182);
 for(const group of ['dry','wet','all']){
  const rows=cases.filter(c=>group==='all'||c.wet===(group==='wet'));
  const matched=rows.filter(c=>!c.old.contact&&c.old.completed);
  const deltas=matched.map(c=>c.old.time-c.current.time);
  const mean=deltas.reduce((a,b)=>a+b,0)/deltas.length;
  console.log(group,JSON.stringify({n:rows.length,baselineContacts:rows.filter(c=>c.old.contact).length,
   matched:deltas.length,meanSaved:mean,minDelta:Math.min(...deltas),maxDelta:Math.max(...deltas),
   maxCompletion:Math.max(...rows.map(c=>c.current.time))}));
 }
 if(process.argv.includes('--report')){
  const {mkdir,writeFile}=await import('node:fs/promises');
  const {trendReport}=await import('./drive_trend_report.mjs');
  await mkdir('build/trend',{recursive:true});
  await writeFile('build/trend/sweep.html',trendReport(cases,'http://127.0.0.1:18799/drive.html'));
  await writeFile('build/trend/sweep.json',JSON.stringify(cases,null,2));
 }
});
