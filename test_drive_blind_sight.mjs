// Visibility, information boundaries and contact tests for the crossing trial.
import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet,shift} from './web/drive_net.js';
import {selectChassis} from './web/drive_dynamics.js';
import {RoadTrip} from './web/drive_sim.js';
import {obscured,createBlindTrial,simulateCrossing} from './web/drive_blind.js';

const net=makeNet(),dt=1/60;
selectChassis('2025');

test('the eye-to-target segment is clipped against the actual rotated van footprint',()=>{
 for(const yaw of [0,.81,-1.4,Math.PI/2,-Math.PI]){
  const van={x:19.3,z:-73.7,yaw,length:6,width:2.18};
  const point=(s,r)=>shift(van,s,r);
  const check=(a,b,expected)=>{
   assert.equal(obscured(a,b,van),expected);
   assert.equal(obscured(b,a,van),expected);
  };
  check(point(-20,0),point(10,0),true);
  check(point(-20,-1.08),point(10,-1.08),true);
  check(point(-20,-1.10),point(10,-1.10),false);
  check(point(2.99,-10),point(2.99,10),true);
  check(point(3.01,-10),point(3.01,10),false);
  check(point(-9,.3),point(-3.01,.3),false);
  check(point(3.01,.3),point(9,.3),false);
  check(point(-8,-3),point(8,3),true);
  check(point(-9,-3),point(4,-.1),true);
 }
});

test('with no confirmed track, a hidden pedestrian or rider gives exactly the empty-road commands',()=>{
 for(const mode of ['cautious','reactive']){
  const empty=simulateCrossing(net,{mode,kind:'empty'});
  assert.equal(empty.stats.firstVisible,null);
  assert.equal(empty.stats.detected,null);
  for(const kind of ['ped','bike']){
   const {frames,stats}=simulateCrossing(net,{kind,mode});
   const first=frames.findIndex(f=>f.visible),known=frames.findIndex(f=>f.detected);
   assert.ok(first>0&&known>first);
   assert.equal(frames[first].t,stats.firstVisible);
   assert.equal(frames[known].t,stats.detected);
   // Sensing runs before the ego integration step, recording just after.
   assert.ok(Math.abs(stats.detected-stats.firstVisible-.2)<=dt+1e-8);
   for(let i=0;i<known;i++){
    const f=frames[i],ref=empty.frames[i];
    assert.ok(f.person);
    for(const key of ['t','phase','gas','brake','steer','accel','v','s','r','pose']){
     assert.deepEqual(f[key],ref[key],mode+' '+kind+' '+key+' tick '+i);
    }
   }
  }
 }
});

test('short glimpses separated by occlusion cannot be pooled into a confirmed track',()=>{
 const trip=new RoadTrip(net),trial=createBlindTrial(trip,{kind:'ped'});
 const [van,ped]=trial.initial,c=trip.car;
 const clear={...ped,...shift(c,24,0),yaw:ped.yaw};
 const see=a=>trip.crosswalk.observe(c,[van,a],dt);
 for(let i=0;i<9;i++)assert.deepEqual(see(clear).tracks,[van]);
 assert.equal(trip.crosswalk.last.visible,true);
 assert.deepEqual(see(ped).tracks,[van]);
 assert.equal(trip.crosswalk.last.visible,false);
 for(let i=0;i<10;i++)assert.deepEqual(see(clear).tracks,[van]);
 for(let i=0;i<3;i++)see(clear);
 assert.equal(trip.crosswalk.last.detected,true);
 assert.deepEqual(see(ped).tracks,[van]);
});

test('the three drivers face the same crossing trajectory at every shared tick',()=>{
 for(const kind of ['ped','bike']){
  const opts={kind,wet:true,delay:.3};
  const runs=['cautious','reactive','human'].map(mode=>simulateCrossing(net,{...opts,mode}));
  const count=Math.min(...runs.map(r=>r.frames.length));
  assert.ok(count>120);
  for(let i=0;i<count;i++){
   const a=runs[0].frames[i];
   for(const other of runs.slice(1)){
    const b=other.frames[i];
    assert.equal(a.t,b.t);
    assert.deepEqual(a.person,b.person);
   }
  }
  assert.notEqual(runs[0].frames[count-1].s,runs[1].frames[count-1].s);
 }
});

test('the physics scene still collides with an unconfirmed track, under either controller or manual input',()=>{
 for(const mode of ['cautious','reactive','human']){
  const trip=new RoadTrip(net),trial=createBlindTrial(trip,{mode,kind:'ped'});
  const [van,ped]=trial.initial,c=trip.car;
  // Place a new crossing at the bumper. First observation is too early
  // for the tracker, but the vehicle and pedestrian already overlap.
  const person={...ped,...shift(c,c.centerForward+c.length/2),yaw:ped.yaw};
  trip.tick(dt,[van,person],{});
  assert.equal(trip.crosswalk.last.detected,false);
  assert.equal(trip.contacts,1);
  assert.equal(trip.lastContact.id,person.id);
  assert.ok(trip.lastContact.ego.v>c.v);
 }
});
