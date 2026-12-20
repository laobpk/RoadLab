// Deterministic 2025 powertrain tests. No renderer, storage or hardware needed.
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdirSync,writeFileSync} from 'node:fs';
import {advanceVehicle,applyChassis,chassisSpec,dctRatios,engineTorqueAt,finalDrives,
 resetDynamics,selectChassis} from './web/drive_dynamics.js';
const dt=1/60;
const close=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);
const make=(v=0,gear=1)=>resetDynamics({x:0,y:0,z:0,v,gear,yaw:0,accel:0,steer:0});
const ratios=[13.499535,16.399263,9.652350,6.482565,4.846821,3.795675,2.923185,2.490375];
const wheel=c=>Math.abs(c.v)*30/(Math.PI*.32705);
const step=(c,gas=0,brake=0,auto=null,wet=false,steer=0)=>
 advanceVehicle(c,dt,steer,gas,brake,auto,wet,'road','flat');
selectChassis('2025');

test('dual final drives produce seven descending overall ratios and one reverse',()=>{
 assert.deepEqual(dctRatios,[2.905,3.529,2.810,1.395,1.043,1.105,.851,.725]);
 assert.deepEqual(finalDrives,[4.647,4.647,3.435,4.647,4.647,3.435,3.435,3.435]);
 for(let i=0;i<8;i++){
  close(dctRatios[i]*finalDrives[i],ratios[i]);
  if(i>1)assert.ok(ratios[i-1]>ratios[i]);
 }
 close(engineTorqueAt(5500)*5500*Math.PI/30000,187);
 for(let rpm=820;rpm<=6600;rpm+=10){
  const torque=engineTorqueAt(rpm);
  if(rpm>=1800&&rpm<=4800)close(torque,350);
  assert.ok(torque>=0&&torque<=350&&torque*rpm*Math.PI/30000<=187+1e-8);
 }
});

test('wet clutch starts open, slips under power, locks, and transmits only through the front',()=>{
 const c=make();
 for(let i=0;i<60;i++)step(c);
 close(c.v,0);close(c.clutch,0);close(c.wheelTorque,0);close(c.rpm,820);
 step(c,1);
 assert.ok(c.clutch>0&&c.clutch<.1&&c.engineTorque<=420*c.clutch+1e-7);
 for(let i=0;i<30;i++)step(c,1);
 assert.ok(c.rpm>1600&&c.clutchSlipRpm>900&&c.clutch<1);
 close(c.wheelTorque,c.engineTorque*c.totalRatio*.91);
 for(let i=0;i<70;i++)step(c,1);
 close(c.clutchSlipRpm,0);close(c.rpm,wheel(c)*ratios[1]);close(c.clutch,1);
 assert.ok(c.wheelTorque>0&&c.wheelTorque<c.engineTorque*c.totalRatio*.91);
 close(c.wheelFx[2],0);close(c.wheelFx[3],0);
 step(c,1,1);
 close(c.wheelTorque,0);close(c.engineTorque,0);
});

function accelerate(wet){
 const c=make(),shifts=[],locked=new Set();
 let first100,launchDistance,prior=1,phase=0,kmhAt45s;
 for(let i=1;i<=50*60;i++){
  const lastRpm=c.rpm;
  step(c,1,0,null,wet);
  close(c.totalRatio,ratios[c.driveGear]);
  assert.equal(c.gear,1);assert.ok(c.shiftPhase>=0&&c.shiftPhase<=1);
  assert.ok(c.rpm>=820&&c.rpm<=6600&&Math.abs(c.rpm-lastRpm)<260);
  assert.ok(c.v<=215/3.6&&c.v>=0);
  if(c.driveGear!==prior){
   assert.equal(c.driveGear,prior+1);assert.ok(c.shiftPhase>0);
   assert.ok(c.clutchSlipRpm>500);
   shifts.push({gear:c.driveGear,time:i*dt,kmh:c.v*3.6});
   prior=c.driveGear;
  }
  if(c.shiftPhase){
   assert.ok(c.shiftPhase>phase);
   assert.ok(c.transferRatio>c.totalRatio&&c.transferRatio<ratios[prior-1]);
  }else if(c.clutch===1){
   close(c.rpm,wheel(c)*ratios[c.driveGear]);locked.add(c.driveGear);
  }
  phase=c.shiftPhase;
  close(c.wheelTorque,(c.wheelFx[0]+c.wheelFx[1])*.32705);
  close(c.wheelFx[2],0);close(c.wheelFx[3],0);
  if(i===45*60)kmhAt45s=c.v*3.6;
  if(!first100&&c.v*3.6>=100){first100=i*dt;launchDistance=c.bodyDistance}
 }
 assert.deepEqual([...locked],[1,2,3,4,5,6,7]);
 assert.ok(first100>5&&first100<14);assert.ok(c.v*3.6>214);
 assert.ok(kmhAt45s>213&&c.v*3.6>214.9);
 return {first100,launchDistance,kmhAt45s,kmhAt50s:c.v*3.6,shifts};
}
test('both launches shift smoothly through all gears and wet front grip limits acceleration',()=>{
 const dry=accelerate(false),wet=accelerate(true);
 assert.ok(wet.first100>dry.first100+1);
 const output={modelId:'2025',stepHz:60,setup:'road',terrain:'flat',dry,wet};
 mkdirSync(new URL('build/',import.meta.url),{recursive:true});
 writeFileSync(new URL('build/drive-dct-2025.json',import.meta.url),JSON.stringify(output,null,2));
 console.log('0–100 km/h in seconds, dry / wet',dry.first100,wet.first100);
});

test('auto cruise can hold each gear and kickdown hysteresis prevents immediate hunting',()=>{
 const c=make(20);
 for(let i=0;i<120;i++)step(c,0,0,0);
 assert.equal(c.driveGear,6);close(c.v,20);close(c.rpm,wheel(c)*ratios[6]);
 close(c.wheelTorque,c.engineTorque*c.totalRatio*.91);
 step(c,1);assert.equal(c.driveGear,5);assert.ok(c.shiftPhase>0);
 for(let i=0;i<32;i++){step(c,0,0,0);assert.equal(c.driveGear,5)}
 assert.equal(c.shiftPhase,0);
 for(let i=0;i<180;i++)step(c,0,0,0);
 assert.equal(c.driveGear,6);
 const run=make();
 for(let i=0;i<900;i++){
  step(run,0,0,2.5);
  close(run.wheelFx[2],0);close(run.wheelFx[3],0);
 }
 assert.ok(run.v>30&&run.driveGear>=5&&run.wheelTorque>0);
});

test('front grip is shared with steering, brakes act on four wheels, reverse uses the correct shaft',()=>{
 for(const wet of [false,true]){
  const c=make(13);
  for(let i=0;i<200;i++){
   step(c,1,0,null,wet,.14*Math.sin(i/40));
   for(let j=0;j<4;j++){
    const load=c.wheelLoad[j],fraction=Math.min(2,Math.max(.1,load/chassisSpec.staticLoad[j]));
    const limit=load*(wet?.62:.96)*(1-.09*(fraction-1));
    close(c.wheelGrip[j],limit);
    const along=c.wheelLongGrip[j];
    assert.ok(along+1e-8>=limit&&along<=limit*1.37+1e-8);
    if(wet)close(along,limit);
    if(limit)assert.ok(Math.hypot(c.wheelFx[j]/along,c.wheelFy[j]/limit)<=1+1e-8);
    else close(Math.hypot(c.wheelFx[j],c.wheelFy[j]),0);
   }
  }
  for(let i=0;i<420;i++){
   step(c,0,1,null,wet);
   close(c.wheelTorque,0);
   if(i===25)assert.ok(c.wheelFx.every(f=>f<0));
  }
  close(c.v,0);close(c.rpm,820);assert.equal(c.driveGear,1);
  c.gear=-1;
  for(let i=0;i<120;i++)step(c,1,0,null,wet);
  assert.equal(c.driveGear,-1);close(c.totalRatio,ratios[0]);close(c.rpm,wheel(c)*ratios[0]);
  assert.ok(c.v<0&&c.wheelTorque<0);close(c.wheelFx[2],0);close(c.wheelFx[3],0);
  for(let i=0;i<180;i++){step(c,0,1,null,wet);close(c.wheelTorque,0)}
  close(c.v,0);c.gear=1;step(c);assert.equal(c.driveGear,1);close(c.clutch,0);
 }
});

test('switching models or recovering clears the prior transmission state',t=>{
 t.after(()=>selectChassis('2025'));
 const c=make(20);step(c,1);assert.ok(c.shiftPhase>0);
 const speed=c.v;
 selectChassis('2027');applyChassis(c);
 close(c.v,speed);close(c.rpm,0);close(c.wheelTorque,0);close(c.shiftPhase,0);
 for(let i=0;i<900;i++)step(c,1);
 close(c.v,38);assert.ok(c.wheelFx[2]>0&&c.wheelFx[3]>0);
 selectChassis('2025');applyChassis(c);
 close(c.v,38);assert.equal(c.driveGear,7);close(c.rpm,wheel(c)*ratios[7]);
 c.v=0;resetDynamics(c);
 close(c.wheelTorque,0);close(c.clutch,0);close(c.rpm,820);assert.equal(c.driveGear,1);
});
