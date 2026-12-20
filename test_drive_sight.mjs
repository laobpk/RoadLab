import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {makeNet,shift,axes} from './web/drive_net.js';
import {selectChassis,resetDynamics} from './web/drive_dynamics.js';
import {RoadTrip} from './web/drive_sim.js';
import {makeTraffic} from './web/drive_traffic.js';

const net=makeNet(),dt=1/60,results=[];
function run(model,weather,kind){
 selectChassis(model);
 const trip=new RoadTrip(net,23,'sight'),car=trip.car,world=makeTraffic(null,net);
 world.reset(1,'sight',kind);
 trip.weather=weather;trip.wet=['rain','wetnight'].includes(weather);
 const frames=[],phases=[];
 let coast=0,firstSeen=null,closest=Infinity;
 for(let i=0;i<25*60;i++){
  world.update(dt,trip.time,car);
  trip.tick(dt,world.actors);
  const r=trip.sight;
  frames.push([car.x,car.z,car.v,car.throttle,car.braking,trip.action]);
  if(!r?.mid)continue;
  if(r.subject)firstSeen??=i;
  if(r.blind)closest=Math.min(closest,car.v);
  if(r.lift&&car.throttle===0&&car.braking<.01&&car.v>3)coast++;
  if(phases.at(-1)?.state!==r.label)phases.push({state:r.label,room:+r.room.toFixed(2),t:+trip.time.toFixed(2)});
  if(r.room< -2)break;
 }
 assert.equal(trip.contacts,0);
 assert.equal(trip.reds,0);
 const pass=trip.approach;
 assert.ok(pass.through>0,JSON.stringify({model,weather,kind,phases}));
 if(kind==='clear'){
  assert.equal(firstSeen,null);
  assert.ok(closest===Infinity);
 }else{
  assert.ok(coast>=15);
  assert.ok(pass.lift>pass.brake&&pass.brake>3);
  assert.ok(pass.through<15);
  if(kind==='truck'){
   assert.equal(firstSeen,null);
   assert.ok(closest>.1,'Empty crossing must be cleared without a hard stop');
  }else{
   assert.ok(pass.detected>0&&firstSeen>0);
   assert.ok(phases.some(p=>p.state===(kind==='ped'?'礼让行人':'礼让骑行者')));
  }
 }
 results.push({model,weather,kind,contacts:trip.contacts,pass,coastSeconds:coast/60,phases});
 return {frames,firstSeen,pass};
}
test('two cars and four weather presets, all traffic enabled, identical commands until acquisition',()=>{
 for(const model of ['2025','2027']){
  const speeds=[];
  for(const weather of ['day','night','rain','wetnight']){
   const open=run(model,weather,'clear'),van=run(model,weather,'truck');
   assert.ok(open.pass.through>van.pass.through);
   speeds.push(open.pass.through);
   for(const kind of ['ped','bike']){
    const hidden=run(model,weather,kind);
    const n=hidden.firstSeen;
    assert.deepEqual(hidden.frames.slice(0,n),van.frames.slice(0,n),model+' '+weather+' '+kind);
   }
  }
  assert.ok(speeds.every((v,i)=>!i||v<speeds[i-1]));
 }
 mkdirSync('build/sight',{recursive:true});
 writeFileSync('build/sight/cases.json',JSON.stringify(results,null,2)+'\n');
});

function urban(lane=1.8){
 const trip=new RoadTrip(net),c=trip.car;
 const origin=net.on(27,21,net.length(27,21)-11,lane);
 Object.assign(c,shift(origin,-38),{v:11});resetDynamics(c);trip.navigate(15);
 const neighbor={...shift(origin,-4.7,lane<3.6?3.6:-3.6),type:'car',id:'adjacent',v:0,length:4.5,width:1.86};
 return {trip,c,neighbor};
}
test('ordinary city approach sees stopped traffic on either side and clears the mask with hysteresis',()=>{
 for(const lane of [1.8,5.4]){
  const {trip,c,neighbor}=urban(lane);
  trip.tick(dt,[neighbor]);
  assert.ok(trip.sight.blind&&trip.sight.cover&&trip.sight.lift);
  assert.equal(c.throttle,0);
  assert.ok(!trip.sight.mid);
  trip.tick(dt,[]);
  assert.ok(!trip.sight.blind&&trip.sight.checking);
  for(let i=0;i<24;i++)trip.tick(dt,[]);
  assert.ok(!trip.sight.checking);
  assert.equal(trip.sight.cap,Infinity,'No lingering slowdown when an adjacent car leaves early');
 }
});
test('no phantom sight restriction behind the curb, behind ego, on an overpass or on a removed car',()=>{
 for(const patch of [{active:false},{visible:false},{y:6}, {height:.5},{v:12}, {behind:true},{far:true}]){
  const {trip,c,neighbor}=urban();
  Object.assign(neighbor,patch);
  if(patch.behind)Object.assign(neighbor,shift(c,-6,3.6));
  if(patch.far)Object.assign(neighbor,shift(c,21,9));
  trip.tick(dt,[neighbor]);
  assert.ok(!trip.sight.blind&&!trip.sight.cover);
 }
});
test('human gets advice with no automatic pedal input or steering intervention',()=>{
 const a=urban(),b=urban();
 for(const {trip} of [a,b])trip.toggle(false);
 for(let i=0;i<60;i++){
  const input={gas:.45,steer:0,brake:0};
  a.trip.tick(dt,[a.neighbor],input);b.trip.tick(dt,[],input);
  assert.equal(a.c.x,b.c.x);assert.equal(a.c.z,b.c.z);
  assert.equal(a.c.v,b.c.v);assert.equal(a.c.braking,b.c.braking);
 }
 assert.ok(a.trip.sight.cover);
});
test('left turn leaves the outgoing zebra clear until the moving pedestrian is past the vehicle',()=>{
 selectChassis('2027');
 const trip=new RoadTrip(net),c=trip.car;
 Object.assign(c,net.on(16,17,net.length(16,17)-18,1.8),{v:5.6});
 resetDynamics(c);trip.navigate(11);
 const person={...net.on(17,11,11,11.5),width:.54,length:.55,id:'walk',type:'ped',v:0};
 person.yaw-=Math.PI*.5;
 let waited=false;
 for(let i=0;i<840;i++){
  if(i>=45)person.v=1.79;
  Object.assign(person,shift(person,person.v*dt));trip.tick(dt,[person]);
  const p=axes(person,c);
  // Measure separation perpendicular to the walking path and speed
  // while the person is in the car's corridor. The axes differ mid-turn.
  if(Math.abs(p.s)<1)assert.ok(p.r< -3.2,'the car is still on the zebra');
  const local=axes(c,person);
  if(Math.abs(local.r)<1.5&&local.s<6){
   assert.ok(c.v<.15&&p.r< -3.2,'failed to stop before the crossing');
   waited=true;
  }
 }
 assert.ok(waited&&trip.contacts===0&&c.v>5);
});
test('straight route yields to committed transverse traffic and resumes on an empty intersection',()=>{
 for(const lane of [1.8,5.4]){
  const trip=new RoadTrip(net),c=trip.car;
  Object.assign(c,net.on(5,11,net.length(5,11)-42,lane),{v:11});
  resetDynamics(c);trip.navigate(17);
  const side={...net.on(10,11,net.length(10,11)-16,1.8),id:'side',type:'car',v:4,crossing:11,width:1.86,length:4.5};
  trip.tick(dt,[side]);assert.equal(trip.action,'路口让行');
  for(let i=0;i<720;i++){
   Object.assign(side,shift(side,4*dt));trip.tick(dt,[side]);
  }
  assert.ok(trip.contacts===0&&trip.next.b===17&&c.v>5);
 }
});
test('quick drive takes the same left at White Sail with the normal city traffic running',()=>{
 for(const id of ['2025','2027']){
  selectChassis(id);const t=new RoadTrip(net,23,'turn'),world=makeTraffic(null,net);
  world.reset(1,'turn');assert.deepEqual(t.route.ids,[4,5,34,33]);
  for(let i=0;i<60*45&&!(t.car.roadS&&t.car.roadS<net.express.length-50);i++){
   world.update(dt,t.time,t.car);t.tick(dt,world.actors);
  }
  assert.equal(t.contacts,0);assert.equal(t.turns,1);
  assert.ok(t.car.dir===-1&&t.car.roadS<net.express.length-50);
 }
});
