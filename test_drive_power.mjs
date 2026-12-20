import test from 'node:test';
import assert from 'node:assert/strict';
import {airDensity,pullRecords,dynoHp,dynoReference,advanceVehicle,resetDynamics,runPowerPull,vehicleSpecs,selectChassis,roadSpec} from './web/drive_dynamics.js';

selectChassis('2025');
const spec=vehicleSpecs['2025'];
const close=(n,ref,eps=1e-8)=>assert.ok(Math.abs(n-ref)<=eps,n+' vs '+ref);
const pull=runPowerPull();

test('timing measures a continuous pull, including the three shifts after 60',()=>{
 const {hz,marks,elapsed,frames}=pull;
 close(elapsed,10.88,.04);
 close(marks[100],6.15,.04);
 close(marks[160],14.16,.04);
 assert.equal(frames.length,hz*pull.duration+1);
 assert.deepEqual([...new Set(frames.map(c=>c.driveGear))],[1,2,3,4,5]);
 for(const kmh of [60,80,100,120,140,160]){
  const n=Math.floor(marks[kmh]*hz),f=frames[n],g=frames[n+1];
  assert.ok(f.v*3.6<=kmh&&g.v*3.6>kmh);
  close(marks[kmh],(n+(kmh/3.6-f.v)/(g.v-f.v))/hz);
 }
 close(elapsed,marks[160]-marks[60]);
 assert.notEqual(frames[1].wheelLoad,frames[2].wheelLoad);
});

test('wind force is quadratic and its power is cubic, accounted once in the kinetic energy',()=>{
 const {frames,hz}=pull;
 close(roadSpec.area,spec.width*spec.height*roadSpec.fill);
 let energy=0;
 for(const [i,c] of frames.entries()){
  const airN=.5*1.2276206771446423*.27*spec.width*spec.height*.82*c.v**2;
  close(c.dragKw,airN*c.v/1000);
  close(c.rollKw,1560*.16*c.v/1000);
  close(c.wheelKw,c.wheelTorque*c.v/spec.radius/1000);
  close(c.wheelKw,c.engineKw-c.lossKw);
  close(c.netKw,c.wheelKw-c.dragKw-c.rollKw);
  // End-of-step wheel forces vs the frame average during load transfer.
  close(c.netKw,c.v*spec.mass*c.accel/1000,.04);
  assert.ok(c.lossKw>=0&&c.engineKw<=187&&c.braking===0);
  if(!c.shiftPhase&&c.clutch===1&&c.v>10)close(c.wheelKw,c.engineKw*roadSpec.efficiency);
  if(i)energy+=(c.netKw+frames[i-1].netKw)/(2*hz);
 }
 const kinetic=.5*spec.mass*frames.at(-1).v**2/1000;
 close(energy,kinetic,kinetic*.001);
});

test('the live solver reproduces the interval at different rates, kickdown is separate',()=>{
 const run=(hz,cruise)=>{
  const c=resetDynamics({v:cruise?60/3.6:0,x:0,z:0,yaw:0,gear:1,accel:0,steer:0});
  let from=cruise?0:null;
  for(let i=0;i<25*hz;i++){
   const v=c.v*3.6;
   advanceVehicle(c,1/hz,0,1,0,null,false,'road','flat');
   const stamp=k=>(i+(k-v)/(c.v*3.6-v))/hz;
   if(from===null&&c.v*3.6>=60)from=stamp(60);
   if(c.v*3.6>=160)return stamp(160)-from;
  }
  assert.fail('speed threshold not reached');
 };
 for(const hz of [30,60,120,240])close(run(hz,false),10.88,.06);
 assert.ok(run(60,true)>pull.elapsed+.2);
});

test('estimated wheel HP is only used for the comparison, without a second transmission loss',()=>{
 close(dynoHp(5052),235.9);close(dynoHp(3767),181.7);
 assert.equal(dynoHp(1800),null);assert.equal(dynoHp(6400),null);
 const testRun=runPowerPull({dyno:true}),{frames}=testRun;
 close(testRun.elapsed,9.28,.05);
 assert.ok(frames.filter(f=>f.v*3.6>=60).every(f=>f.onDyno));
 assert.ok(frames.every(f=>f.engineKw==null&&f.lossKw==null));
 const peak=frames.filter(f=>f.driveGear===4&&!f.shiftPhase)
  .reduce((best,c)=>c.wheelKw>best.wheelKw?c:best);
 close(peak.wheelKw,235.9*dynoReference.kwPerHp,.08);
 close(peak.rpm,5052,12);
 close(peak.rpm/(peak.v*3.6),dynoReference.rpmPerKmh,.4);
 close(runPowerPull().elapsed,pull.elapsed);
});

test('ambient conditions change density without fitting the second run or mixing generations',()=>{
 const cold=runPowerPull({weather:'cold'});
 close(cold.rho,1.323,.0001);close(pull.rho,1.22762,.0001);
 close(cold.reference,11.34);close(pull.reference,10.88);
 close(pullRecords.newer.seconds,12.64);
 assert.ok(cold.elapsed>pull.elapsed&&cold.elapsed<cold.reference);
 assert.throws(()=>runPowerPull({weather:'newer'}),RangeError);
 assert.throws(()=>airDensity(pullRecords.newer),RangeError);
});

test('model-specific benches do not silently switch the active car',t=>{
 t.after(()=>selectChassis('2025'));
 selectChassis('2027');
 assert.throws(()=>runPowerPull(),RangeError);
});

