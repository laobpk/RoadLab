// Measure the car independently of the studio. All speeds inside the solver are m/s.
import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle,brakeReference,resetDynamics,runBrake100,selectChassis,vehicleSpecs} from './web/drive_dynamics.js';

const speed=100/3.6,reference=31.57;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b} (±${tol})`);
const make=(v=speed)=>resetDynamics({v,x:0,y:0,z:0,yaw:0,steer:0,accel:0,gear:1,grade:0});
const step=(c,{hz=60,wet=false,pedal=1,gas=0,steer=0,setup='road',cmd=null}={})=>
 advanceVehicle(c,1/hz,steer,gas,pedal,cmd,wet,setup,'flat');
selectChassis('2025');

function stop(options={},c=make()){
 const {hz=60}=options,start=c.bodyDistance,z=c.z;
 let n=0;
 while(c.v>0&&n<12*hz){
  const before=c.v,d=c.bodyDistance;
  step(c,options);n++;
  assert.ok(c.v>=0&&c.v<=before&&c.bodyDistance>=d);
  // Integrated displacement must lie between the two end-speed bounds.
  const mean=(c.bodyDistance-d)*hz;
  assert.ok(mean>=c.v-1e-8&&mean<=before+1e-8);
 }
 assert.equal(c.v,0);
 const distance=c.bodyDistance-start;
 close(z-c.z,distance);close(c.x,0);
 for(let i=0;i<hz/2;i++)step(c,options);
 close(c.v,0);close(c.bodyDistance-start,distance);
 return {distance,time:n/hz};
}

test('2025 100 km/h full pedal reaches the reference distance through the live solver',t=>{
 assert.equal(brakeReference.kmh,100);
 assert.equal(brakeReference.distance,reference);
 for(const hz of [30,60,120,240]){
  const c=make();
  assert.equal(c.driveGear,7);
  const {distance,time}=stop({hz},c);
  t.diagnostic(`${hz} Hz: ${distance.toFixed(4)} m, ${time.toFixed(3)} s`);
  close(distance,reference,.08);
  assert.ok(time>2&&time<2.7);
 }
});

test('a single tyre substep accounts for the speed and distance changes at other entry speeds',()=>{
 // At 240 Hz the frame exposes exactly the contact forces used for that step.
 const hz=240,{mass,staticLoad}=vehicleSpecs['2025'];
 for(const kmh of [72,100,130]){
  const c=make(kmh/3.6);
  let transfer=false;
  for(let n=0;c.v>0&&n<hz*6;n++){
   const before=c.v,d=c.bodyDistance;
   step(c,{hz});
   const force=c.wheelFx.reduce((s,x)=>s+x,0)-c.aeroN-c.rollingN;
   close(c.v,Math.max(0,before+force/(mass*hz)));
   close(c.bodyDistance-d,(before+c.v)/(2*hz));
   transfer||=c.pitch<0&&c.wheelLoad[0]>staticLoad[0]&&c.wheelLoad[2]<staticLoad[2];
  }
  assert.equal(c.v,0);assert.ok(transfer);
  if(kmh===72)assert.ok(c.bodyDistance<reference);
  if(kmh===130)assert.ok(c.bodyDistance>reference);
 }
});

test('anti-dive keeps the rear wheels grounded without deleting steady load transfer',()=>{
 const hz=240,{staticLoad,cgHeight,wheelbase}=vehicleSpecs['2025'];
 for(const setup of ['tour','road','sport']){
  const c=make();
  let front=0,rear=0,expected=0;
  for(let i=1;i<=4*hz;i++){
   step(c,{hz,setup});
   assert.ok(c.wheelLoad.every(z=>z>0),`${setup} wheel lift at ${i/hz} s`);
   // Average after the initial pitch transient but before stopping. The
   // extra vertical force on each front tyre must come from the rear.
   if(i>=1.5*hz&&i<=1.9*hz){
    expected-=c.wheelFx.reduce((s,f)=>s+f,0)*cgHeight/(2*wheelbase);
    front+=c.wheelLoad[0]-staticLoad[0];
    rear+=staticLoad[2]-c.wheelLoad[2];
   }
  }
  close(front/expected,1,.03);close(rear/expected,1,.03);
  close(c.v,0);close(c.bodyDistance,reference,.08);
 }
});

test('studio replay covers pedal application to first rest and matches a separate road run',()=>{
 for(const options of [{},{wet:true},{pedal:.5},{setup:'tour'},{setup:'sport'}]){
  const {wet=false,pedal=1,setup='road'}=options;
  const run=runBrake100(options),{frames,hz}=run;
  assert.equal(hz,60);assert.equal(run.speed,100);
  assert.equal(run.wet,wet);assert.equal(run.pedal,pedal);assert.equal(run.setup,setup);
  close(frames.at(-1).time,run.duration);
  close(frames[0].bodyDistance,0);close(frames[0].v,speed);
  assert.equal(frames[0].driveGear,7);
  const live=stop(options),end=frames.findIndex(c=>c.v===0);
  assert.ok(end>1);
  close(run.stopTime,end/hz);close(run.stopTime,live.time);
  close(frames[end].bodyDistance,run.stop);close(run.stop,live.distance);
  for(const key of ['wheelLoad','wheelFx','wheelGrip','wheelLongGrip'])
   assert.notEqual(frames[1][key],frames[2][key]);
  for(const [i,c] of frames.entries()){
   close(c.time,i/hz);
   if(i>0&&i<end)close(c.braking,pedal);
   if(i>=end){close(c.v,0);close(c.bodyDistance,run.stop)}
  }
 }
});

test('wet grip stays limited and progressive pedal inputs do not get full braking for free',()=>{
 const wet=stop({wet:true}).distance,half=stop({pedal:.5}).distance;
 // With the revised drag only, the old brake map gives 66.47 m wet and 82.26 m at half pedal.
 assert.ok(wet>55&&wet<65.5);
 close(half,82.26,.15);
 let prior=half;
 for(const pedal of [.65,.75,.85,.95,1]){
  const {distance}=stop({pedal});
  assert.ok(distance<=prior+1e-6,`${pedal}: ${distance} after ${prior}`);
  prior=distance;
 }
});

test('brake priority survives a full-throttle approach with a loaded driveline',()=>{
 const c=make(0);
 for(let i=0;i<1200&&c.v<speed;i++)step(c,{gas:1,pedal:0});
 assert.ok(c.v>=speed&&c.v<speed+.15&&c.actuator>0&&c.driveGear<7);
 // Keep the current suspension and gearbox state, including the small speed overshoot.
 for(const gas of [0,1]){
  const car=structuredClone(c);
  const {distance}=stop({gas},car);
  close(distance,reference,.65);
 }
});

test('letting go after a panic stop request releases the service brakes',()=>{
 for(const wet of [false,true]){
  const c=make();
  let braking=false;
  for(let i=0;i<24;i++){
   step(c,{wet});
   braking||=c.wheelFx.every(f=>f< -500);
  }
  assert.ok(braking);
  for(let i=0;i<30;i++)step(c,{wet,pedal:0});
  assert.equal(c.braking,0);
  close(c.wheelFx[2],0);close(c.wheelFx[3],0);
  assert.ok(c.v>0&&c.accel<0&&c.accel>-2);
 }
});

test('braking while turning respects each tyre ellipse without inflating lateral grip',()=>{
 const {staticLoad}=vehicleSpecs['2025'];
 for(const wet of [false,true])for(const steer of [-.055,.055]){
  const c=make(),combined=[false,false],beyondCircle=[false,false];
  for(let i=0;i<90;i++){
   step(c,{wet,steer});
   for(let j=0;j<4;j++){
    const fx=c.wheelFx[j],fy=c.wheelFy[j],ax=c.wheelLongGrip[j],ay=c.wheelGrip[j];
    const fz=c.wheelLoad[j],ratio=Math.min(2,Math.max(.1,fz/staticLoad[j]));
    close(ay,fz*(wet?.62:.96)*(1-.09*(ratio-1)));
    if(wet)close(ax,ay);
    if(!fz){close(fx,0);close(fy,0);continue}
    assert.ok(ax>0&&ay>0&&Math.hypot(fx/ax,fy/ay)<=1+1e-8);
    combined[j>>1]||=fx< -100&&Math.abs(fy)>50;
    beyondCircle[j>>1]||=Math.abs(fx)>ay+1;
   }
  }
  assert.ok(combined.every(Boolean));
  if(!wet)assert.ok(beyondCircle.every(Boolean));
 }
});

test('normal planner requests and the separate 2027 chassis retain their previous distances',t=>{
 close(stop({cmd:-5.2,pedal:0}).distance,78.455,.02);
 close(stop({cmd:-8,pedal:0}).distance,54.855,.02);
 t.after(()=>selectChassis('2025'));
 selectChassis('2027');
 close(stop().distance,48.513,.02);
 close(stop({wet:true}).distance,65.445,.02);
});
