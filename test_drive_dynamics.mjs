// Exercise the production dynamics without a renderer, route or hardware.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {advanceVehicle,resetDynamics,runBench,maneuvers,setups,chassisSpec,vehicleSpecs,selectChassis,applyChassis} from './web/drive_dynamics.js';

const make=v=>resetDynamics({x:0,y:0,z:0,v,gear:1,yaw:0,accel:0,steer:0});
const sum=a=>a.reduce((s,n)=>s+n,0);
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<=tolerance,[a,b,tolerance].join(' '));
const dt=1/60;
const runs=Object.keys(maneuvers).flatMap(e=>Object.keys(setups).flatMap(k=>[false,true].map(w=>runBench(e,k,w))));
const series=(e,k='road',wet=false)=>runs.find(r=>r.event===e&&r.setup===k&&r.wet===wet);
function distance(wet){
 const c=make(20);
 for(let i=0;i<360&&c.v>0;i++)advanceVehicle(c,dt,0,0,1,null,wet,'road','flat');
 assert.equal(c.v,0);
 return c.bodyDistance;
}
test('static tire loads balance weight, split front/rear and are symmetric',()=>{
 close(chassisSpec.wheelbase,2.730);close(chassisSpec.track,1.612);close(chassisSpec.radius,.335);
 const c=make(0);
 for(let i=0;i<600;i++)advanceVehicle(c,dt,0,0,0,null,false,'road','flat');
 close(sum(c.wheelLoad),chassisSpec.mass*9.81);
 close(c.wheelLoad[0],c.wheelLoad[1]);close(c.wheelLoad[2],c.wheelLoad[3]);
 close(c.wheelLoad[0]*1.205,c.wheelLoad[2]*1.525);
 for(const x of [c.pitch,c.roll,c.heave,c.v,c.alignTorque,...c.wheelTravel])close(x,0);
});
test('all four contact patches respect their instantaneous friction circles',()=>{
 for(const r of runs)for(const f of r.frames.slice(1)){
  for(let i=0;i<4;i++){
   const z=f.wheelLoad[i];
   const ratio=Math.min(2,Math.max(.1,z/chassisSpec.staticLoad[i]));
   const cap=z*(r.wet?.62:.96)*(1-.09*(ratio-1));
   assert.ok(z>=0&&Number.isFinite(z)&&f.wheelSlip[i]<=1+1e-10);
   assert.ok(Math.hypot(f.wheelFx[i],f.wheelFy[i])<=cap+1e-6);
   close(f.wheelHeight[i]-f.heave-(i<2?1.205:-1.525)*f.pitch-(i%2?.806:-.806)*f.roll,f.wheelTravel[i]);
  }
 }
});
test('acceleration unloads the front, braking transfers load forward and the body settles',()=>{
 for(const r of runs.filter(a=>a.event==='brake')){
  const a=r.frames[105],b=r.frames[345],f=r.frames.at(-1);
  assert.ok(a.pitch>.01&&b.pitch<-.015);
  assert.ok(a.wheelLoad[0]<chassisSpec.staticLoad[0]&&b.wheelLoad[0]>chassisSpec.staticLoad[0]);
  close(a.wheelLoad[0],a.wheelLoad[1]);close(b.roll,0);
  assert.ok(r.stop>0&&f.v===0&&Math.abs(f.pitch)<.012);
 }
});
test('the same brake input from 72 km/h takes longer to stop on wet pavement',()=>{
 assert.ok(distance(true)>distance(false)+5);
});
test('opposite steering produces mirrored wheel loads, yaw, roll and self-aligning torque',()=>{
 const a=make(17),b=make(17);
 for(let i=0;i<78;i++){
  for(const c of [a,b])advanceVehicle(c,dt,c===a?.096:-.096,0,0,0,false,'road','flat');
  close(a.x,-b.x);close(a.z,b.z);close(a.yaw,-b.yaw);close(a.alignTorque,-b.alignTorque);
  close(a.roll,-b.roll);close(a.wheelLoad[0],b.wheelLoad[1]);
 }
 assert.ok(a.roll>.02&&a.wheelLoad[0]>a.wheelLoad[1]&&a.alignTorque<0);
});
test('cornering drag must not feed back into unintended braking',()=>{
 const c=make(18);
 for(let i=0;i<240;i++){
  advanceVehicle(c,dt,.75*Math.sin(i/60*Math.PI/1.2),0,0,0,false,'road','flat');
  assert.equal(c.braking,0);
 }
 assert.ok(c.v>11,c.v);
});
test('stiffer setups reduce roll and dive but transmit more of the left bump',()=>{
 const order=['tour','road','sport'];
 for(let i=1;i<order.length;i++){
  const a=order[i-1],b=order[i];
  assert.ok(series('brake',a).peaks.dive>series('brake',b).peaks.dive);
  assert.ok(series('weave',a).peaks.roll>series('weave',b).peaks.roll);
  assert.ok(series('left',a).peaks.bump<series('left',b).peaks.bump);
 }
});
test('left wheels meet the same bump one wheelbase apart, right side sees no road input',()=>{
 const frames=series('left').frames;
 const hit=i=>frames.find(c=>c.wheelRoad[i]>0)?.time;
 close(hit(2)-hit(0),chassisSpec.wheelbase/10,dt);
 assert.ok(hit(0)>.8&&hit(1)==null&&hit(3)==null);
 close(Math.max(...frames.map(f=>f.wheelRoad[0])),.034,.0006);
 // Compare against flat-road equilibrium under identical cruise thrust.
 const last=frames.at(-1),flat=make(10);
 for(let i=1;i<frames.length;i++)advanceVehicle(flat,dt,0,0,0,0,false,'road','flat');
 close(last.roll,flat.roll,.0003);close(last.heave,flat.heave,.0001);
});
test('substeps are stable over repetitive rough-road and reverse-gear transitions',()=>{
 for(const gear of [1,-1]){
  const c=make(0);c.gear=gear;
  for(let i=0;i<900;i++){
   advanceVehicle(c,dt,0,+(i<550),+(i>=550),null,true,'sport','broken');
   assert.ok(c.v*gear>=0&&Math.abs(c.heave)<.075&&Math.abs(c.roll)<.2&&Number.isFinite(c.yaw));
  }
  close(c.v,0);assert.ok(c.bodyDistance*gear>1);
 }
});
test('both models use their own mass, rolling radius, track and overhangs',t=>{
 t.after(()=>selectChassis('2027'));
 assert.equal(chassisSpec.id,'2027');
 for(const [id,L,W,H,mass,track,radius,nose,tail] of [
  ['2025',4.684,1.843,1.460,1560,1.597,.32705,.891,1.063],
  ['2027',4.700,1.901,1.456,1540,1.612,.335,.985,.985]
 ]){
  assert.equal(selectChassis(id),vehicleSpecs[id]);
  assert.equal(chassisSpec.id,id);
  const c=make(10);
  close(c.length,L);close(c.width,W);close(c.height,H);close(chassisSpec.mass,mass);
  close(chassisSpec.radius,radius);close(chassisSpec.track,track);
  close(chassisSpec.wheelbase,2.730);close(chassisSpec.frontOverhang,nose);close(chassisSpec.rearOverhang,tail);
  close(c.centerForward,(nose-tail)/2);close(c.length,nose+tail+chassisSpec.wheelbase);
  close(sum(c.wheelLoad),mass*9.81);
  close(c.wheelLoad[0]*1.205,c.wheelLoad[2]*1.525);
  advanceVehicle(c,dt,0,0,0,0,false,'road','flat');
  close(c.wheelSpin[0]*radius,dt*10);
  const curve=runBench('weave').frames[90];
  for(let i=0;i<4;i++){
   close(curve.wheelTravel[i],curve.wheelHeight[i]-curve.heave-
    (i<2?1.205:-1.525)*curve.pitch-(i%2?1:-1)*track*.5*curve.roll);
  }
  assert.ok(distance(true)>distance(false)+5);
 }
 assert.equal(selectChassis('toString'),vehicleSpecs['2027']);
});
test('applying a chassis in motion preserves the pose, odometer, spin and load fractions',t=>{
 t.after(()=>selectChassis('2027'));
 const c=make(15);
 for(let i=0;i<40;i++)advanceVehicle(c,dt,.05,.2,0,null);
 const before=structuredClone(c),loads=chassisSpec.staticLoad;
 for(const id of ['2025','2025','2027']){
  selectChassis(id);assert.equal(applyChassis(c),c);
  for(const key of ['x','z','yaw','v','sideSpeed','steer','yawRate','pitch','roll','heave','bodyDistance','wheelSpin','wheelHeight'])
   assert.deepEqual(c[key],before[key]);
  for(let i=0;i<4;i++)close(c.wheelLoad[i]/chassisSpec.staticLoad[i],before.wheelLoad[i]/loads[i]);
 }
 selectChassis('2025');applyChassis(c);
 for(let i=0;i<180;i++)advanceVehicle(c,dt,0,0,.8,null);
 assert.equal(c.v,0);assert.ok(c.bodyDistance>before.bodyDistance);
});
test('initial model selection handles stored preferences and blocked storage',async t=>{
 t.after(()=>delete globalThis.window);
 for(const id of ['2025','2027','unknown',null,'blocked']){
  globalThis.window={localStorage:{getItem(key){
   if(id==='blocked')throw new Error('Storage disabled');
   return key==='roadlab.03.model'?id:null;
  }}};
  const mod=await import('./web/drive_dynamics.js?test='+id);
  assert.equal(mod.chassisSpec.id,id==='2025'?'2025':'2027');
 }
});
const report={hz:60,physicsHz:240,chassisSpec,braking72:{dryM:distance(false),wetM:distance(true)},
 trials:runs.map(({event,setup,wet,peaks,stop,speed})=>({event,setup,wet,peaks,brakeSpeedMps:speed,stopM:stop}))};
mkdirSync(new URL('build/',import.meta.url),{recursive:true});
writeFileSync(new URL('build/drive-dynamics.json',import.meta.url),JSON.stringify(report,null,2));

