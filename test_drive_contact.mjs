import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdirSync,writeFileSync} from 'node:fs';
import {makeNet,axes,shift,wrap} from './web/drive_net.js';
import {makeTraffic} from './web/drive_traffic.js';
import {RoadTrip,contactGeometry} from './web/drive_sim.js';
import {applyChassis,selectChassis,vehicleSpecs} from './web/drive_dynamics.js';

const net=makeNet(),dt=1/60;
const point={id:'ego',type:'car',x:0,y:0,z:0,yaw:0,v:0,width:1.901,length:4.70,height:1.456};
const at=(s,r=0,yaw=0)=>({...point,...shift(point,s,r),id:'other',width:1.86,length:4.50,height:1.49,yaw});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);

// Freeze the 1.3 planar overlap predicate as an independent reproduction
// alongside the production integration. Never call this in the simulator.
function oldHit(a,b){
 if(Math.abs(a.x-b.x)>6||Math.abs(a.z-b.z)>6)return false;
 const d=a.yaw-b.yaw,s=Math.abs(Math.sin(d)),c=Math.abs(Math.cos(d));
 for(const [p,q] of [[a,b],[b,a]]){
  const axis=axes(p,q);
  if(Math.abs(axis.r)*2>=p.width+q.width*c+q.length*s||Math.abs(axis.s)*2>=p.length+q.length*c+q.width*s)return false;
 }
 return true;
}

test('recovery at the mountain, bridge and reverse starts no longer widens the car into a second lane',()=>{
 const examples=[];
 for(const [key,seconds] of [['mountain',25],['bridge',9],['reverse',18]]){
  const trip=new RoadTrip(net,23,key),traffic=makeTraffic(null,net);
  trip.toggle(false);trip.recover();
  const c=trip.car,oldWidth=net.express.at(c.roadS).width;
  assert.equal(c.width,1.901);assert.equal(c.length,4.70);assert.equal(c.height,1.456);
  assert.ok(oldWidth>6);
  let witness;
  for(let i=0;i<seconds*60;i++){
   traffic.update(dt,trip.time,c);trip.tick(dt,traffic.actors,{brake:1});
   if(witness)continue;
   const old={...c,length:4.50,width:oldWidth},o=traffic.actors.find(o=>oldHit(old,o));
   if(!o)continue;
   const {s,r}=axes(c,o),yaw=wrap(o.yaw-c.yaw);
   const gap=Math.abs(r)-c.width/2-.5*(o.width*Math.abs(Math.cos(yaw))+o.length*Math.abs(Math.sin(yaw)));
   assert.ok(gap>1.8);
   assert.equal(contactGeometry(c,o),null);
   witness={key,time:trip.time,actor:o.id,oldWidth,correctWidth:c.width,forwardM:s,rightM:r,sideClearanceM:gap};
  }
  assert.ok(witness,key);assert.equal(trip.contacts,0);assert.equal(trip.lastContact,null);
  examples.push({...witness,contacts:trip.contacts,seconds});
 }
 mkdirSync(new URL('build/',import.meta.url),{recursive:true});
 writeFileSync(new URL('build/drive-contact.json',import.meta.url),JSON.stringify(examples,null,2));
});

test('repeated recovery on the ramp, mountain, highway and back in the city keeps only the pose',()=>{
 const t=new RoadTrip(net,23,'loop');
 for(const s of [60,2300,net.express.entry+70,net.express.bridge,net.express.length-60]){
  const p=net.express.at(s,1.85);
  Object.assign(t.car,{x:p.x,z:p.z,yaw:p.yaw,roadS:s});
  t.recover();t.recover();
  assert.equal(t.car.width,1.901);assert.equal(t.car.length,4.70);
  assert.ok(t.car.roadS!==null);
 }
 Object.assign(t.car,net.on(27,21,76,1.8));t.recover();
 assert.equal(t.car.roadS,null);assert.equal(t.car.roadR,null);
 assert.equal(t.car.y,0);assert.equal(t.car.grade,0);
 assert.equal(t.car.width,1.901);
});

test('separation, exact edge and genuine overlap in ego coordinates',()=>{
 for(const [s,r] of [[4.60,0],[0,1.8805],[-4.60,0],[0,-1.8805],[2.2,3.7],[.4,2.15]])assert.equal(contactGeometry(point,at(s,r)),null);
 for(const [s,r,side] of [[4.58,0,'前方'],[-4.58,0,'后方'],[0,-1.8605,'左侧'],[0,1.8605,'右侧'],[4.58,-1.8605,'左前']]){
  const hit=contactGeometry(point,at(s,r));
  assert.equal(hit.side,side);close(hit.overlapM,.02);
  assert.equal(hit.patch.length,4);
  close(hit.forwardM,s);close(hit.rightM,r);
 }
 assert.equal(contactGeometry(point,at(3.29,0,Math.PI/2)),null);
 close(contactGeometry(point,at(3.27,0,Math.PI/2)).overlapM,.01);
});

test('rotated footprints are symmetric and in every direction match an independent planar SAT at grade zero',()=>{
 for(let i=0;i<4000;i++){
  const a={...point,yaw:i*.073};
  const b=at(5*Math.sin(i*.634),4*Math.cos(i*.0364),i*.051);
  const hit=contactGeometry(a,b),same=contactGeometry(b,a);
  assert.equal(!!hit,oldHit(a,b));assert.equal(!!hit,!!same);
  if(hit)close(hit.overlapM,same.overlapM);
 }
});

test('asymmetric car has a shorter nose, a longer tail and the right centre in the replay',()=>{
 const ego={...point,...vehicleSpecs['2025'],id:'ego',modelId:'2025'};
 for(const s of [4.506,-4.678,4.55])assert.equal(contactGeometry(ego,at(s)),null);
 for(const [s,r,side] of [[4.496,0,'前方'],[-4.668,0,'后方'],[-4.668,1.8415,'右后']]){
  const hit=contactGeometry(ego,at(s,r));
  assert.equal(hit.side,side);
  close(hit.overlapM,.01);close(hit.forwardM,s+.086);close(hit.rightM,r);
  close(hit.centerM,Math.hypot(s+.086,r));
  close(hit.egoHull[0][1],-2.428);close(hit.egoHull[3][1],2.256);
  close(hit.ego.x,0);close(hit.ego.z,0);close(hit.ego.centerForward,-.086);
  const reverse=contactGeometry(at(s,r),ego);
  close(reverse.centerM,hit.centerM);close(reverse.overlapM,hit.overlapM);
 }
 // Uphill, measure contact on the same road plane at a common location.
 const grade=.12,scale=1/Math.hypot(1,grade),s=-4.668*scale;
 const hit=contactGeometry({...ego,grade},{...at(s),grade,y:grade*s});
 close(hit.overlapM,.01*scale);close(hit.heightDeltaM,grade*hit.forwardM);
 close(hit.egoHull[0][1],-2.428*scale);
});

test('rotated asymmetric footprints match SAT on independently shifted centres',()=>{
 const shiftCenter=a=>({...a,...shift(a,a.centerForward??0)});
 for(let i=0;i<4000;i++){
  const a={...point,...vehicleSpecs['2025'],yaw:i*.073};
  const b=at(5.2*Math.sin(i*.634),4*Math.cos(i*.0364),i*.051);
  if(i%2)Object.assign(b,vehicleSpecs['2025']);
  const ac=shiftCenter(a),bc=shiftCenter(b),hit=contactGeometry(a,b);
  assert.equal(!!hit,oldHit(ac,bc));
  if(!hit)continue;
  const {s,r}=axes(ac,bc);
  close(hit.forwardM,s);close(hit.rightM,r);
  close(contactGeometry(b,a).overlapM,hit.overlapM);
 }
});

test('recovery and a mid-trip switch preserve bumper clearance and impact evidence',t=>{
 t.after(()=>selectChassis('2027'));
 selectChassis('2025');
 const trip=new RoadTrip(net);trip.toggle(false);trip.recover();
 const c=trip.car,o={...at(0),...shift(c,10)};
 assert.equal(c.modelId,'2025');close(c.width,1.843);close(c.centerForward,-.086);
 trip.tick(dt,[o],{brake:1});close(trip.gap,5.494);
 Object.assign(o,shift(c,-4.65));trip.tick(dt,[o],{brake:1});
 assert.equal(trip.contacts,1);close(trip.lastContact.overlapM,.028);
 const record=structuredClone(trip.lastContact);
 selectChassis('2027');applyChassis(c);
 trip.tick(dt,[o],{brake:1});
 assert.equal(trip.collision,false);assert.deepEqual(trip.lastContact,record);
 assert.equal(record.ego.modelId,'2025');
 for(const key of ['bridge','reverse','mountain']){
  const run=new RoadTrip(net,23,key);
  selectChassis('2025');applyChassis(run.car);
  run.recover();run.recover();
  assert.equal(run.car.modelId,'2025');close(run.car.width,1.843);close(run.car.centerForward,-.086);
 }
});

test('different decks and malformed or non-physical actors cannot cause a phantom hit',()=>{
 assert.equal(contactGeometry(point,{...at(0),y:1.456}),null);
 assert.ok(contactGeometry(point,{...at(0),y:1.455}));
 assert.ok(contactGeometry(point,{...at(0),height:undefined,y:-1.48}));
 const bridge={...point,y:43,grade:.08};
 assert.equal(contactGeometry(bridge,at(0)),null);
 const other={...at(4),y:43.32,grade:.08};
 assert.ok(contactGeometry(bridge,other));
 for(const props of [{yaw:NaN},{x:NaN},{z:NaN},{grade:NaN},{length:Infinity},{width:0},{width:NaN},{active:false},{visible:false},{collidable:false},{type:'ghost'}]){
  assert.equal(contactGeometry(point,{...at(0),...props}),null);
 }
});

test('contact evidence is frozen before response, logged once and rearms only after separation',()=>{
 const t=new RoadTrip(net);t.toggle(false);t.car.v=8;
 const o={...at(0),...shift(t.car,4.61)};
 t.tick(dt,[o]);assert.equal(t.contacts,1);assert.equal(t.collision,true);
 assert.ok(t.lastContact.ego.v>7&&t.car.v<=1.2);
 const old=structuredClone(t.lastContact);
 for(let i=0;i<10;i++)t.tick(dt,[o]);
 assert.equal(t.contacts,1);o.z+=40;t.tick(dt,[o]);
 assert.equal(t.collision,false);assert.deepEqual(old,t.lastContact);
 assert.deepEqual(t.events.at(-1).contact,old);
 Object.assign(o,shift(t.car,-4.26));t.tick(dt,[o]);
 assert.equal(t.contacts,2);assert.equal(t.lastContact.side,'后方');
 t.recover();assert.equal(t.collision,false);assert.equal(t.contacts,2);
});

