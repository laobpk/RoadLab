// Traffic-only tests at the simulator tick rate. A scripted probe follows the road
// independent of the driving controller, then deliberately brakes after merging.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {makeNet,dist,spawn} from './web/drive_net.js';
import {makeTraffic} from './web/drive_traffic.js';
import {lanePlan,offset} from './web/drive_guidance.js';
import {Matrix4,Scene,Vector3} from './web/three.js';

const net=makeNet(),road=net.express,hz=60,dt=1/hz;
const round=n=>+n.toFixed(3);
function probe(dir,s,lane,v){
 const p=road.at(s,dir*lane);
 return {...p,dir,v,yaw:p.yaw+(dir<0?Math.PI:0),roadS:s,roadR:p.r,length:4.5,width:1.86,type:'car',id:'probe'};
}

function population(){
 const t=makeTraffic(null,net),old=makeTraffic(null,{...net,express:null});
 const city={...spawn(net),v:0,length:4.5,width:1.86},mountain=probe(1,road.crest,1.85,0);
 const count=t.actors.length;
 // Running an outside stream between city visits must leave the original RNG untouched.
 for(let i=0;i<10*hz;i++){
  const car=i>=hz&&i<9*hz?mountain:city;
  t.update(dt,i*dt,car);old.update(dt,i*dt,car);
  if(i%hz===0)assert.deepEqual(t.actors.slice(0,count),old.actors);
 }
 assert.deepEqual(t.actors,old.actors);
 function trial(density){
  t.reset(density);
  t.update(dt,0,mountain);
  const fleet=t.actors.filter(a=>a.express);
  if(!density)assert.equal(t.actors.length,0);
  for(const a of fleet)assert.ok(dist(mountain,a)>130,'spawned near player');
  return fleet;
 }
 const full=trial(1),sparse=trial(.35),empty=trial(0);
 assert.ok(full.length>sparse.length&&sparse.length>empty.length);
 assert.deepEqual(trial(1),full);
 return {city:count,full:full.length,sparse:sparse.length,empty:empty.length};
}

// Inspect the actual instanced transforms without WebGL or a display.
function renderCheck(){
 const scene=new Scene(),t=makeTraffic(scene,net),car=probe(1,road.entry+500,2.45,0);
 t.update(dt,0,car);t.render(0);
 const visible=t.actors.filter(a=>a.express&&dist(a,car)<255),seen=new Set();
 assert.ok(visible.length>0);
 const m=new Matrix4();
 scene.traverse(obj=>{
  if(!obj.isInstancedMesh)return;
  for(let i=0;i<obj.count;i++){
   obj.getMatrixAt(i,m);
   const p=new Vector3().setFromMatrixPosition(m);
   const a=visible.find(a=>dist(a,p)<.001&&Math.abs(p.y-a.y)<.001);
   if(!a)continue;
   const actual=new Vector3(0,0,-1).transformDirection(m);
   const expected=new Vector3(Math.sin(a.yaw),a.grade,-Math.cos(a.yaw)).normalize();
   assert.ok(actual.distanceTo(expected)<1e-5,'vehicle model is not aligned with road slope');
   seen.add(a.id);
  }
 });
 assert.equal(seen.size,visible.length);
 t.reset(0);t.update(dt,dt,car);t.render(dt);
 scene.traverse(obj=>{if(obj.isInstancedMesh)assert.equal(obj.count,0)});
 return seen.size;
}

function traversal(dir){
 const t=makeTraffic(null,net),lanes=lanePlan(road,dir);
 const streams=new Set(),ids=new Set();
 let minGap=Infinity,probeGap=Infinity,peak=0,high=0,u=60,frame=0;
 for(;u<road.length-55;frame++){
  const s=dir>0?u:road.length-u;
  const d=Math.min(s-road.entry,road.exit-s);
  const v=d>320?31:d>0?20+d*11/320:16;
  const car=probe(dir,s,offset(road,s,dir,lanes),v);
  t.update(dt,frame*dt,car);
  u+=dt*v;
  const actors=t.actors.filter(a=>a.express);
  assert.ok(actors.length>0);
  for(const a of actors){
   if(!ids.has(a.id)&&frame>0)assert.ok(dist(car,a)>250,'nearby respawn');
   assert.ok(a.v>=0&&a.v<=120/3.6);
   peak=Math.max(a.v,peak);high=Math.max(high,a.y);
   if(Math.abs(a.roadR-car.roadR)<2.1){
    probeGap=Math.min(probeGap,Math.abs(a.roadS-s)-(a.length+car.length)*.5);
    assert.ok(probeGap>0,'probe overlap '+a.id);
   }
   if(frame%hz===0){
    const p=road.at(a.roadS,a.roadR);
    assert.ok(dist(a,p)<1e-5&&Math.abs(a.y-p.y)<1e-5);
    assert.ok(Math.abs(a.grade-a.dir*p.grade/(1-p.k*p.r))<1e-5);
    assert.ok(a.dir*Math.cos(a.yaw-p.yaw)>.99);
    assert.ok(a.dir*a.roadR>0&&Math.abs(a.roadR)+a.width/2<p.width);
    if(dist(a,car)<255)streams.add(a.zone==='mountain'?'mountain':a.dir*(Math.abs(a.roadR)>4?2:1));
   }
  }
  ids.clear();
  for(let i=0;i<actors.length;i++){
   const a=actors[i];
   ids.add(a.id);
   for(let j=i+1;j<actors.length;j++){
    const b=actors[j];
    if(Math.abs(a.roadR-b.roadR)>2.1)continue;
    const gap=Math.abs(a.roadS-b.roadS)-(a.length+b.length)*.5;
    minGap=Math.min(minGap,gap);
    assert.ok(gap>0,'overlap '+a.id+' / '+b.id);
   }
  }
 }
 assert.equal(streams.size,5,'expected mountain traffic and both lanes in each direction');
 assert.ok(high>140&&peak>30);
 return {dir,seconds:round(frame*dt),minNpcGap:round(minGap),minProbeGap:round(probeGap),
  peakKmh:round(peak*3.6),maxHeight:round(high)};
}

function merge(dir){
 const start=dir>0?road.entry:road.exit,t=makeTraffic(null,net);
 let frame=0,follower;
 const step=(s,r,v)=>t.update(dt,frame++*dt,probe(dir,s,r,v));
 while(!follower&&frame<40*hz){
  step(start-450*dir,1.85,0);
  follower=t.actors.find(a=>a.express&&a.dir===dir&&Math.abs(a.roadR)>5&&Math.abs(a.roadS-start)<50);
 }
 assert.ok(follower,'no approaching vehicle');
 let s=follower.roadS+48*dir,minGap=Infinity;
 const initial=follower.v;
 step(s,9.75,17);
 assert.ok(follower.yielding&&follower.braking&&follower.v<initial,'no anticipatory yield');
 for(let i=0;i<24*hz;i++){
  const v=Math.max(0,17-Math.max(0,i*dt-4)*4);
  s+=dir*v*dt;
  step(s,Math.max(6.1,9.75-i*dt),v);
  assert.ok(t.actors.includes(follower),'follower disappeared');
  minGap=Math.min(minGap,dir*(s-follower.roadS)-4.5);
 }
 assert.ok(minGap>=3&&follower.v<.1,'follower failed to stop safely');
 return {dir,minGap:round(minGap),finalSpeed:round(follower.v)};
}

const report={hz,counts:population(),models:renderCheck(),traversal:[1,-1].map(traversal),merge:[1,-1].map(merge)};
const build=new URL('build/',import.meta.url);
mkdirSync(build,{recursive:true});
writeFileSync(new URL('express-traffic.json',build),JSON.stringify(report,null,2)+'\n');
console.log('build/express-traffic.json',report);
