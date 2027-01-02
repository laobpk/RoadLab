import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {selectChassis,resetDynamics} from './web/drive_dynamics.js';
import {makePassTraffic} from './web/drive_passing.js';

const net=makeNet(),road=net.express,dt=1/60;
function launch({model='2025',dir=1,wet=false,front=82}={}){
 selectChassis(model);
 const trip=new RoadTrip(net,34,'highway'),c=trip.car;
 const s=dir>0?road.entry+1275:road.exit-1275,p=road.at(s,6.1*dir);
 Object.assign(c,{x:p.x,y:p.y,z:p.z,roadS:s,roadR:p.r,dir,yaw:p.yaw+(dir<0?Math.PI:0),
  grade:dir*p.grade,v:31,gear:1});
 resetDynamics(c);trip.wet=wet;trip.navigate(dir>0?34:32);
 const flow=makePassTraffic(road,c,false,front),fleet=flow(0,0,c),lead=fleet[0],state=trip.passing;
 assert.equal((lead.roadS-s)*dir,front);
 function addRear(space,v){
  const rear={...lead,id:'source-rear',roadS:c.roadS-dir*space,v};
  fleet.push(rear);
  return rear;
 }
 function step(negativeControl=false){
  trip.tick(dt,flow(dt,trip.time,c));
  if(!negativeControl)assert.equal(trip.contacts,0);
  if(state.phase==='waiting'||state.phase==='signalLeft'){
   assert.ok(state.reserve.horizon>0);
   assert.ok(c.roadR*dir>5.65);
  }else{
   assert.equal(state.reserve,null);assert.equal(state.warning,'');
  }
 }
 return {trip,c,state,lead,fleet,addRear,step};
}

for(const obstacle of ['front','rear']){
 test('tight source '+obstacle+' prevents signalling until the original lane recovers',()=>{
  for(const model of ['2025','2027'])for(const wet of [false,true])for(const dir of [1,-1]){
   const {trip,state,addRear,step}=launch({model,dir,wet,front:obstacle==='front'?44:82});
   const rear=obstacle==='rear'?addRear(14,24):null;
   let released=null,signalled=null,moved=null;
   for(let i=0;i<1800&&!state.completed;i++){
    // No promised yield. Rear speed only changes in the observed world.
    if(rear&&trip.time>.75){rear.v=Math.max(14,rear.v-4*dt);rear.braking=rear.v>14}
    step();
    if(trip.time<.65){
     assert.equal(state.phase,'waiting');assert.equal(state.indicator,0);
     assert.equal(state.frontGap,null);assert.equal(state.rearGap,null);
     assert.ok(state.reserve[obstacle]<0);
     assert.equal(state.reason,obstacle==='front'?'原道前方余量不足':'原道后方余量不足');
    }
    if(state.reserve&&!state.reserve.reason)released??=trip.time;
    if(state.phase==='signalLeft')signalled??=trip.time;
    if(state.phase==='left')moved??=trip.time;
   }
   assert.ok(released>.65&&signalled-released>.45&&moved-signalled>1.38);
   assert.equal(state.completed,1);
  }
 });
}
test('measured lead deceleration and rapid rear approach increase the required space',()=>{
 function read(wet,decelerating,speed,lights=decelerating){
  const {lead,addRear,state,step}=launch({wet});
  lead.braking=lights;
  addRear(45,speed);
  step();
  if(decelerating)lead.v-=4*dt;
  step();return state.reserve;
 }
 for(const wet of [false,true]){
  const clear=read(wet,false,31),braking=read(wet,true,31),fast=read(wet,false,39);
  assert.ok(clear.front>0&&clear.rear>0);
  assert.ok(braking.front<0&&braking.rear>0);
  assert.ok(fast.front>0&&fast.rear<0);
  assert.deepEqual(read(wet,false,31,true),clear);
  assert.deepEqual(read(wet,true,31,false),braking);
 }
 const dry=read(false,false,31),wet=read(true,false,31);
 assert.ok(wet.front<dry.front&&wet.rear<dry.rear&&wet.horizon>dry.horizon);
});
test('a second obstruction during signalling invalidates an earlier clearance',()=>{
 for(const dir of [1,-1]){
  const {trip,state,addRear,step}=launch({dir,front:44});
  step();assert.ok(state.reserve.front<0);
  while(state.phase==='waiting'&&trip.time<5)step();
  assert.equal(state.phase,'signalLeft');
  const rear=addRear(16,19);
  step();
  assert.equal(state.phase,'waiting');
  assert.equal(state.indicator,0);
  assert.ok(state.reserve.rear<0);
  let release,signal;
  for(let i=0;i<1800&&!state.completed;i++){
   rear.v=Math.max(12,rear.v-4*dt);rear.braking=rear.v>12;
   step();
   if(state.reserve&&!state.reserve.reason)release??=trip.time;
   if(state.phase==='signalLeft')signal??=trip.time;
   if(state.phase==='left')assert.ok(signal-release>.45&&trip.time-signal>1.38);
  }
  assert.equal(state.completed,1);
 }
});
test('manual takeover clears the reserve without initiating a lane change',()=>{
 const {trip,state,step}=launch({front:44});
 step();assert.ok(state.reserve.front<0);
 trip.toggle(false);
 assert.equal(state.reserve,null);
 assert.equal(state.phase,'idle');
 assert.equal(state.indicator,0);
 assert.equal(trip.shifts,0);
});
test('blocking an otherwise clear pass can cause a rear impact with an unresponsive follower',()=>{
 for(const model of ['2025','2027'])for(const dir of [1,-1])for(const wet of [false,true]){
  // Same right-lane leader and unresponsive rear vehicle in both runs.
  const base=launch({model,dir,wet});
  base.trip.passingEnabled=false;base.addRear(25,31);
  for(let i=0;i<360&&!base.trip.contacts;i++)base.step(true);
  assert.equal(base.trip.lastContact?.id,'source-rear');
  for(const [range,speed] of [[25,31],[30,31],[14,28]]){
   const {trip,addRear,state,step}=launch({model,dir,wet});
   addRear(range,speed);
   let preserved=false,warned=false,signal=null,move=null;
   for(let i=0;i<600;i++){
    step();
    const cmp=state.reserve?.comparison;
    if(cmp?.keepPlan){
     assert.ok(cmp.exitGap>1.4&&cmp.stayGap<0);
     preserved=true;
    }
    if(state.warning){
     assert.ok(cmp.stayGap<0&&!cmp.keepPlan);
     warned=true;
    }
    if(state.phase==='signalLeft')signal??=trip.time;
    if(state.phase==='left')move??=trip.time;
   }
   assert.ok(signal>.46&&move-signal>1.38);
   assert.ok(wet&&range===25?warned:preserved);
  }
 }
});
test('rear pressure never weakens either the target gap or the source front check',()=>{
 for(const wet of [false,true])for(const dir of [1,-1]){
  const {trip,c,lead,fleet,state,addRear,step}=launch({dir,wet});
  addRear(25,31);
  for(let i=0;i<54;i++)step();
  assert.equal(state.phase,'signalLeft');
  fleet.push({...lead,id:'left-rear',roadS:c.roadS-dir*18,roadR:dir*2.45,v:34});
  step();
  assert.equal(state.phase,'waiting');
  assert.equal(state.indicator,0);
  assert.equal(state.warning,'');
  assert.equal(state.reserve.comparison,null);
  assert.equal(state.reason,'后方快车接近');
  assert.equal(trip.shifts,0);
  const boxed=launch({dir,wet,front:44});
  boxed.addRear(25,31);
  for(let i=0;i<40;i++)boxed.step();
  assert.ok(boxed.state.reserve.front<0);
  assert.equal(boxed.state.phase,'waiting');
  assert.equal(boxed.state.reserve.comparison,null);
 }
});
