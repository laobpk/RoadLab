// Run with node --test test_drive_acoustics.mjs. No renderer or audio device.
import test from 'node:test';
import assert from 'node:assert/strict';
import {roadScene,jointCrossings} from './web/drive_acoustics.js';
import {coastRoutes,cueDrive} from './web/drive_coast.js';
import {advanceVehicle,deckProfile,resetDynamics,runBench,selectChassis} from './web/drive_dynamics.js';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';

const net=makeNet(),road=net.express,dt=1/60;
const {wheelbase}=selectChassis('2025'),u=road.joints[10];
const at=(roadS,dir=1,terrain)=>roadScene(road,{roadS,dir,roadR:dir*2.45},terrain);
const hits=(a,b)=>jointCrossings(road,a,b,wheelbase);
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,`${x} != ${y}`);

test('joint timing follows both physical axles in either direction, including backing up',()=>{
 const depth=deckProfile(road,u);
 assert.ok(depth<0);
 close(deckProfile(road,u-.2),depth/2);close(deckProfile(road,u+.5),0);
 for(const dir of [1,-1]){
  const a=at(u-dir*3,dir),b=at(u+dir*3,dir),pair=hits(a,b);
  assert.deepEqual(pair.map(h=>h.axle),[1,-1]);
  assert.deepEqual(hits(b,a).map(h=>h.axle),[-1,1]);
  close((pair[1].fraction-pair[0].fraction)*6,wheelbase);
  for(const {axle,fraction} of pair){
   const roadS=a.s+(b.s-a.s)*fraction;
   // Hold the axle at the reported strike. Subtract the same asphalt without a deck.
   function wheels(surface,terrain='normal'){
    const c=resetDynamics({x:0,y:0,z:0,yaw:0,v:0,steer:0,gear:1,roadS,roadR:dir*2.45,dir});
    advanceVehicle(c,dt,0,0,0,0,false,'road',terrain,surface);
    return c.wheelRoad;
   }
   const base=wheels(null);
   wheels(road).forEach((z,i)=>close(z-base[i],(i<2?1:-1)===axle?depth:0));
   assert.deepEqual(wheels(road,'flat'),[0,0,0,0]);
  }
  const front=at(u-dir*wheelbase/2,dir);
  assert.deepEqual([...hits(a,front),...hits(front,b)].map(h=>h.axle),[1,-1]);
 }
});

test('no stale bridge strikes in town, off pavement, on reset or on flat terrain',()=>{
 const t=new RoadTrip(net),a=at(u-3),b=at(u+3);
 t.recover();
 const city=roadScene(road,t.car),off=roadScene(road,{roadS:u,roadR:road.at(u).width+5});
 assert.equal(city.roadType,'市区');
 for(const scene of [city,off]){
  assert.equal(scene.s,null);assert.equal(scene.deck+scene.tunnel+Math.abs(scene.wall),0);
 }
 for(const [from,to] of [[null,b],[a,a],[city,b],[a,city],[off,b],[at(u-100),b],
   [a,at(u+3,-1)],[at(u-3,1,'flat'),b],[a,at(u+3,1,'flat')]]){
  assert.deepEqual(hits(from,to),[]);
 }
});

test('straight-line grip saturation stays quiet, weaving scrubs, a left bump stays left',()=>{
 const brake=runBench('brake').frames;
 assert.ok(brake.some(c=>c.v>5&&Math.max(...c.wheelSlip)>.98));
 for(const c of brake)assert.deepEqual(roadScene(road,c).rub,[0,0]);
 const turns=runBench('weave').frames.map(c=>roadScene(road,c));
 for(const i of [0,1])assert.ok(turns.some(a=>a.rub[i]>0));
 const bump=runBench('left').frames.map(c=>roadScene(road,c));
 assert.ok(bump.some(a=>a.stone[0]>.2)&&bump.every(a=>a.stone[1]===0));
});

test('at 90 km/h wheel motion distinguishes rough asphalt from a flat reference',()=>{
 function vibration(terrain){
  const c=resetDynamics({x:0,y:0,z:0,yaw:0,v:25,steer:0,gear:1});
  let sum=0;
  for(let i=0;i<4*60;i++){
   advanceVehicle(c,dt,0,0,0,0,false,'road',terrain,road);
   const {stone}=roadScene(road,c,terrain);
   sum+=stone[0]+stone[1];
  }
  return sum;
 }
 assert.equal(vibration('flat'),0);
 assert.ok(vibration('broken')>vibration('normal'));
});

test('passing traffic follows listener orientation and excludes stopped queues and other levels',()=>{
 const car={x:10,y:12,z:20,yaw:Math.PI/2,v:20};
 const other={...car,type:'car',v:16,yaw:-Math.PI/2,z:23};
 const pass=(...traffic)=>roadScene(road,car,'normal',traffic).pass;
 const [l,r]=pass(other);
 assert.ok(r>l&&r>0);
 const left=pass({...other,z:17});
 close(left[0],r);close(left[1],l);
 const queue=[-6,0,6].map(dx=>({...other,x:car.x+dx,v:0}));
 assert.deepEqual(pass(...queue),[0,0]);
 for(const change of [{y:0},{x:60},{type:'ped'},{type:'bike'},{visible:false},{active:false},{collidable:false}]){
  assert.deepEqual(pass({...other,...change}),[0,0],JSON.stringify(change));
 }
});

// Drive the production planner and chassis. Use an empty road to isolate the
// timing of changes in scenery from the separate passing-traffic test.
function drive(id,finish){
 const route=coastRoutes.find(q=>q.id===id);
 if(id!=='reverse')assert.ok(route,'missing coast route '+id);
 const t=new RoadTrip(net,23,route?.journey??id);
 if(route)cueDrive(t,route);
 const first=roadScene(road,t.car,t.terrain),types=[first.roadType],strikes=[];
 let last=first;
 for(let i=0;i<150*60&&!finish(last);i++){
  t.tick(dt,[]);
  const a=roadScene(road,t.car,t.terrain);
  assert.ok(Number.isFinite(a.s)&&a.tunnel>=0&&a.tunnel<=1&&a.deck>=0&&a.deck<=1);
  if(a.roadType!==types.at(-1))types.push(a.roadType);
  strikes.push(...hits(last,a).map(h=>[h.u,h.axle]));
  last=a;
 }
 assert.ok(finish(last),id+' did not reach the expected landmark');
 const joints=road.joints.filter(s=>s>Math.min(first.s,last.s)&&s<Math.max(first.s,last.s));
 if(first.dir<0)joints.reverse();
 assert.deepEqual(strikes,joints.flatMap(s=>[[s,1],[s,-1]]));
 return {first,types,wet:t.wet};
}

test('rain and bridge presets traverse different tunnels, reverse crosses the whole deck',()=>{
 for(const [start,end] of road.portals){
  close(at(start).tunnel,.5);close(at((start+end)/2).tunnel,1);close(at(end).tunnel,.5);
 }
 const cove=drive('cove',a=>a.s>road.portals[0][1]+25);
 assert.ok(cove.wet);assert.deepEqual(cove.types,['公路','隧道','公路']);
 const span=drive('span',a=>a.s>road.portals[1][1]+25);
 assert.equal(span.first.deck,1);assert.deepEqual(span.types,['桥面','公路','隧道','公路']);
 const reverse=drive('reverse',a=>a.s<road.deck[0]-25);
 assert.equal(reverse.first.dir,-1);assert.deepEqual(reverse.types,['公路','隧道','公路','桥面','公路']);
});

test('ridge reflections move from left to right and mirror on the opposite heading',()=>{
 const {first,types}=drive('ridge',a=>a.wall>.95);
 assert.deepEqual(types,['山道']);assert.ok(first.wall<-.95);
 close(at(first.s,-1).wall,-first.wall);
});
