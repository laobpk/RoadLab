// No browser or hardware. Run with node --test test_drive_stability.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle,resetDynamics,runStability,selectChassis,setups,stabilityInput,
        vehicleSpecs} from './web/drive_dynamics.js';

const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
const make=(v,esc=true)=>resetDynamics({x:0,y:0,z:0,yaw:0,v,gear:1,steer:0,accel:0,escEnabled:esc});
const step=(c,steer=0,gas=0,brake=0,wet=true,dt=1/60)=>
 advanceVehicle(c,dt,steer,gas,brake,null,wet,'road','flat');

test('one open-loop steering waveform, 0.7 Hz, half-second second-peak dwell, no pedal input',()=>{
 const start=.75,peak=start+.75/.7;
 close(stabilityInput(start).steer,0);
 close(stabilityInput(start+.25/.7).steer*.62,.102);
 for(const t of [peak,peak+.25,peak+.5])close(stabilityInput(t).steer*.62,-.102);
 close(stabilityInput(start+1/.7+.5).steer,0);
 const a=runStability(),b=runStability({esc:false});
 assert.equal(a.frames.length,301);
 for(const [i,f] of a.frames.entries()){
  assert.deepEqual(f.input,b.frames[i].input);
  assert.equal(f.time,i/60);
  close(f.input.gas,0);close(f.input.brake,0);close(f.braking,0);
  close(f.steer,.62*f.input.steer);close(f.steer,b.frames[i].steer);
  close(f.speedKmh,Math.hypot(f.v,f.sideSpeed)*3.6);
 }
 assert.deepEqual(a,runStability());
 assert.notEqual(a.frames[5].escBrake,a.frames[6].escBrake);
 assert.notEqual(a.frames[5].wheelGrip,a.frames[6].wheelGrip);
});

test('both chassis and all three suspension settings recover on dry and wet surfaces',()=>{
 for(const model of ['2025','2027'])for(const setup of Object.keys(setups))for(const wet of [true,false]){
  selectChassis(model);
  const on=runStability({setup,wet}),off=runStability({setup,wet,esc:false});
  const a=on.stats,b=off.stats,end=on.frames.at(-1);
  assert.ok(a.peakSlip<6&&a.peakSlip<b.peakSlip*.5);
  assert.ok(a.peakYaw<b.peakYaw);
  assert.ok(a.finalHeading<16&&a.finalHeading<b.finalHeading*.3);
  assert.ok(a.escTime>.4&&a.escTime<3);
  assert.ok(b.escTime===0&&off.frames.every(f=>!f.escActive&&!f.escCut&&!f.escMoment&&f.escBrake.every(x=>!x)));
  assert.ok(Math.abs(end.yawRate)<.002&&Math.abs(end.slipRatio)<.002);
  assert.equal(end.stability,'normal');assert.equal(end.escActive,false);
  assert.ok(b.peakOver>.8&&a.peakOver>0);
  // This is yaw damping, not a hidden lane keeper or a reset to origin.
  assert.ok(Math.abs(end.x)>1&&Math.abs(end.yaw)>.06&&end.z< -80);
  for(const {frames} of [on,off])for(const f of frames){
   assert.ok(f.understeer>=0&&f.understeer<=1&&f.oversteer>=0&&f.oversteer<=1);
   assert.ok(f.escCut>=0&&f.escCut<=1);
   for(let i=0;i<4;i++){
    const z=f.wheelLoad[i],ratio=Math.max(.1,Math.min(2,z/vehicleSpecs[model].staticLoad[i]));
    close(f.wheelGrip[i],z*(wet?.62:.96)*(1-.09*(ratio-1)));
    const force=Math.hypot(f.wheelFx[i],f.wheelFy[i]);
    assert.ok(force<=f.wheelGrip[i]+1e-6&&f.escBrake[i]>=0&&f.escBrake[i]<=1);
    assert.ok(Number.isFinite(f.wheelDemand[i])&&f.wheelDemand[i]>=0);
   }
  }
 }
});

test('single-substep ESC torque equals wheel moment difference and angular acceleration',()=>{
 selectChassis('2025');
 const replay=runStability(),dt=1/240;
 for(const sign of [-1,1]){
  const a=replay.frames.find(f=>f.escMoment*sign>700&&Math.abs(f.yawRate)>.1);
  assert.ok(a);
  const b=structuredClone(a);b.escEnabled=false;
  for(const c of [a,b])step(c,c.input.steer,0,0,true,dt);
  let moment=0,forward=0;
  for(let i=0;i<4;i++){
   const arm=i<2?1.205:-1.525,offset=(i%2?1:-1)*1.597/2;
   const steer=i<2?Math.atan(Math.tan(a.steer)/(1-Math.tan(a.steer)*offset/2.730)):0;
   const x=a.wheelFx[i]-b.wheelFx[i],y=a.wheelFy[i]-b.wheelFy[i];
   const fx=x*Math.cos(steer)-y*Math.sin(steer),fy=x*Math.sin(steer)+y*Math.cos(steer);
   moment+=arm*fy-offset*fx;forward+=fx;
  }
  close(a.escMoment,moment);
  close((a.yawRate-b.yawRate)*2480/dt,moment);
  close((a.v-b.v)*1560/dt,forward);
  assert.ok(forward<0&&a.escBrake[sign>0?1:0]>0);
  assert.ok(!b.escActive&&!b.escMoment&&b.escBrake.every(p=>!p));
 }
});

test('left and right maneuvers swap wheel pressures and mirror the full trajectory',()=>{
 selectChassis('2025');
 const {frames:a}=runStability(),{frames:b}=runStability({mirror:true});
 for(let k=0;k<a.length;k++){
  for(const key of ['x','yaw','yawTarget','yawRate','roll','sideSpeed','escMoment'])close(a[k][key],-b[k][key],1e-6);
  close(a[k].z,b[k].z);
  for(let i=0;i<4;i++){
   close(a[k].escBrake[i],b[k].escBrake[i^1]);
   close(a[k].wheelLoad[i],b[k].wheelLoad[i^1],1e-6);
  }
 }
});

test('powered push at the limit cuts engine torque and brakes the inside rear wheel',()=>{
 selectChassis('2025');
 const c=make(10);c.directSteer=true;
 let cut=false,brake=false,push=false,overloaded=false;
 for(let i=0;i<90;i++){
  step(c,.26,1,0,false);
  cut||=c.escCut>.8&&c.engineTorque<75;
  brake||=c.escBrake[3]>.04&&c.wheelFx[3]<0&&c.escMoment>0;
  push||=c.stability==='understeer'&&c.understeer>.3;
  overloaded||=c.wheelDemand[0]>1&&c.wheelSlip[0]>.85;
 }
 assert.ok(cut&&brake&&push&&overloaded);
 c.escEnabled=false;resetDynamics(c);
 assert.equal(c.directSteer,true);assert.equal(c.escEnabled,false);
 assert.equal(c.stability,'normal');assert.equal(c.escActive,false);
 assert.ok(!c.escMoment&&!c.escCut&&c.escBrake.every(p=>!p));
});

test('no intervention on a gentle run and full steering is opt-in, manual only',()=>{
 const a=runStability({speed:60,scale:.35}),b=runStability({speed:60,scale:.35,esc:false});
 assert.equal(a.stats.escTime,0);assert.deepEqual(a.stats,b.stats);
 const manual=make(25),auto=make(25),limited=make(25);
 auto.directSteer=manual.directSteer=true;
 for(let i=0;i<6;i++){
  step(manual,.2);step(limited,.2);
  advanceVehicle(auto,1/60,.2,0,0,0,true,'road','flat');
 }
 close(manual.steer,.124);assert.ok(limited.steer<.04);assert.ok(auto.steer<.04);
});

test('a broadside slide conserves momentum through zero body speed and can brake to rest',()=>{
 selectChassis('2025');
 const {frames}=runStability({speed:100,scale:1.6,esc:false});
 const sideways=frames.find(f=>Math.abs(f.v)<.2);
 assert.ok(sideways&&Math.abs(sideways.sideSpeed)>6);
 for(let i=1;i<frames.length;i++){
  const dv=Math.abs(frames[i].speedKmh-frames[i-1].speedKmh)/3.6;
  assert.ok(dv*60<7);
 }
 const c=frames.at(-1);assert.ok(c.v<0);
 for(let i=0;i<360;i++)step(c,0,0,1);
 close(c.v,0);close(c.sideSpeed,0);
});
