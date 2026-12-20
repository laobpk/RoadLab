// Move a proxy car next to actual generated NPCs. No edits to the fleet's
// poses, lights, routes or controller state. All observations are at 60 Hz.
import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet,shift} from './web/drive_net.js';
import {makeTraffic} from './web/drive_traffic.js';
import {temperProfile} from './web/drive_temper.js';

const net=makeNet(),road=net.express,dt=1/60;
const traffic=()=>makeTraffic(null,net);
const sizes={length:4.5,width:1.86};
function run(seed,{id=0,s=17,rate=.65,du=.2,steps=100,highway=false,world=traffic()}={}){
 if(seed!==undefined)world.setTemper(seed);
 world.reset();
 if(highway)world.update(dt,0,{...road.at(road.entry+200,2.45),v:18,...sizes});
 const key=(highway?'express-':'npc-')+id;
 const npc=world.actors.find(a=>a.id===key);
 const start={...npc},frames=[],side=highway||id===3?1:-1;
 for(let i=0;i<steps;i++){
  const t=i*dt,z=s+(start.v+du)*t,r=side*((highway?3.65:3.6)-rate*t);
  const p=highway?road.at(start.roadS+start.dir*z,start.roadR+start.dir*r):shift(start,z,r);
  const yaw=p.yaw+(start.dir<0?Math.PI:0)-side*Math.atan2(rate,start.v+du);
  world.update(dt,t+(highway?dt:0),{...p,...sizes,yaw,v:Math.hypot(start.v+du,rate)});
  frames.push([npc.x,npc.z,npc.v,npc.braking]);
 }
 return {initial:start.v,speeds:frames.map(p=>p[2]),frames,stats:world.temperStats()};
}
test('temper defaults off, is reproducible across resets and never consumes city randomness',()=>{
 const a=traffic(),b=traffic();
 assert.equal(a.temperStats().seed,null);
 for(const bad of [0,-1,1000000,4.5,'1',NaN])assert.throws(()=>a.setTemper(bad),RangeError);
 const npc=a.actors[0];
 a.setTemper(999999);
 assert.equal(a.actors[0],npc);
 const p={...shift(npc,18,-3.6),...sizes,v:npc.v};
 for(let i=0;i<120;i++){
  if(i===80)a.setTemper(null);
  const ego={...shift(p,p.v*i*dt),...sizes,v:p.v};
  for(const w of [a,b])w.update(dt,i*dt,ego);
  if(i%15===0)assert.deepEqual(a.actors,b.actors);
 }
 assert.deepEqual(run(undefined,{world:a}),run(null));
 const first=run(11,{world:a});
 assert.deepEqual(run(undefined,{world:a}),first);
 assert.deepEqual(run(11),first);
 assert.deepEqual(run(11,{rate:0}).frames,run(null,{rate:0}).frames);
 assert.equal(run(11,{rate:-.4}).stats.last,null);
});
test('same measured drift leads to four distinct city responses and one event per encounter',()=>{
 const base=run(null),early=run(1),late=run(3),steady=run(4),close=run(11);
 for(const [kind,r] of Object.entries({yield:early,late,steady,close})){
  assert.equal(r.stats.counts[kind],1);
  assert.equal(r.stats.events.length,1);
  assert.equal(r.stats.last.side,'右');
  assert.equal(r.stats.last.zone,'city');
  assert.deepEqual(r.frames.slice(0,5),base.frames.slice(0,5));
 }
 assert.equal(early.stats.last.time+.3<late.stats.last.time,true);
 assert.ok(early.speeds[30]<late.speeds[30]&&late.speeds[60]<base.speeds[60]);
 assert.deepEqual(base.frames,steady.frames);
 assert.ok(close.speeds[35]>base.speeds[35]+.4);
 assert.equal(run(4,{id:3,s:18}).stats.last.side,'左');
 assert.notEqual(temperProfile(4,'npc-0').kind,temperProfile(4,'npc-3').kind);
});
test('an abrupt cut prompts independently delayed braking without overriding mandatory follow',()=>{
 const cut={s:6,rate:1.5,du:-.5,steps:65};
 const base=run(null,cut),early=run(4,cut),slow=run(8,cut),none=run(10,cut),eager=run(11,cut);
 for(const r of [early,slow,none])assert.equal(r.stats.counts.steady,1);
 assert.deepEqual(none.frames,base.frames);
 assert.ok(early.stats.last.time<slow.stats.last.time);
 assert.ok(early.speeds[20]<slow.speeds[20]&&slow.speeds[20]<none.speeds[20]);
 for(const r of [early,slow,eager]){
  assert.equal(r.stats.counts.aeb,1);
  assert.equal(r.stats.counts.close,0);
  assert.ok(r.speeds.every((v,i)=>v<=base.speeds[i]));
  assert.ok(r.speeds.every((v,i)=>!i||v<=r.speeds[i-1]));
 }
 assert.ok(none.frames.at(-1)[3],'stock following must still brake without optional assistance');
});
test('ordinary motorway traffic responds in both travel directions with the stock merge guard intact',()=>{
 for(const [id,fast] of [[2,3],[27,4]]){
  const options={id,highway:true,s:34,rate:.64};
  const base=run(null,options),yielding=run(1,options),closing=run(fast,options);
  assert.equal(yielding.stats.last.zone,'highway');
  assert.equal(yielding.stats.last.kind,'yield');
  assert.equal(closing.stats.last.kind,'close');
  assert.equal(closing.stats.last.side,'左');
  assert.ok(yielding.speeds[30]<base.speeds[30]&&closing.speeds[30]>base.speeds[30]);
  assert.ok(closing.speeds.every(v=>v<=120/3.6));
  assert.ok(closing.frames.at(-1)[3],'the existing guard still slows a gap-closing driver');
  assert.equal(run(fast,{...options,rate:0}).stats.last,null);
 }
});
test('switching seeds leaves vehicle state intact and isolates the trial and event archive',()=>{
 const world=traffic();
 const record=run(11,{world}).stats;
 const actor=world.actors[0],snapshot={...actor};
 world.setEncounter(()=>[]);
 world.update(dt,0,{});
 world.setEncounter(null);
 assert.deepEqual(world.temperStats(),record);
 record.counts.close=9;record.events[0].side='changed';
 assert.equal(world.temperStats().counts.close,1);
 assert.equal(world.temperStats().last.side,'右');
 world.setTemper(11);
 assert.equal(world.temperStats().counts.close,1);
 world.setTemper(1);
 assert.equal(world.actors[0],actor);
 assert.deepEqual(actor,snapshot);
 assert.equal(world.temperStats().last,null);
 assert.equal(world.temperStats().counts.close,0);
 world.setTemper(null);
 assert.deepEqual(world.temperStats(),traffic().temperStats());
});
