import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle, vehicleSpecs} from './web/drive_dynamics.js';
import {createCar, stepCar} from './web/race/driving.js';
import {raceSetup} from './web/race/setup.js';
import {sample} from './web/race/track.js';

const dt = 1/60;
const options = {tuning: {}, dynamicTyres: true};
const straight = () => ({width: 1e4, grade: 0, curvature: 0, heading: 0});
const spawn = (tuning = {}, speed = 60/3.6, chassis = 'stock') =>
  createCar(0, speed, {...options, tuning, chassis});
const close = (a,b,e=1e-9) => assert.ok(Math.abs(a-b) < e, a+' vs '+b);

test('dynamic tyres require explicit engineering mode, with new rubber only at restart', () => {
  for (const opts of [{}, {dynamicTyres:true}, {tuning:{}}, {tuning:{},dynamicTyres:'true'}]) {
    const c = createCar(0, 20, opts);
    assert.equal(c.setup.dynamicTyres, false);
    assert.equal(c.dynamics.tyres, undefined);
  }
  const c = spawn({pressureR:215, tempC:12});
  assert.deepEqual(raceSetup(c.setup), c.setup);
  for(let i=0; i<120; i++) stepCar(c,dt,{steer:.2,throttle:.4},straight);
  const t = c.dynamics.tyres;
  assert.ok(t.wear[0]>0 && t.treadC[0]>12);
  const next = createCar(0,20,c.setup).dynamics.tyres;
  assert.deepEqual(next.treadC,[12,12,12,12]);
  assert.deepEqual(next.coreC,[12,12,12,12]);
  assert.deepEqual(next.pressureKpa,[230,230,215,215]);
  assert.deepEqual(next.wear,[0,0,0,0]);
  assert.deepEqual(next.effectiveSlip,[0,0,0,0]);
  assert.ok(t.wear[0]>0 && t.treadC[0]>12);
});

test('one relaxation length builds 63% of slip, independent of speed and substep count', () => {
  for (const speed of [10, 60]) for (const steps of [1, 4, 30]) {
    const t = spawn().dynamics.tyres;
    const angle = .075;
    for (let j=0; j<steps; j++) t.relax(0, t.length[0]/(steps*speed), angle, speed, 1, 1);
    close(t.effectiveSlip[0],angle*(1-Math.exp(-1)));
    assert.equal(t.effectiveSlip[1],0);
    t.relax(0,.1,-angle,speed,1,1);
    assert.ok(t.effectiveSlip[0]<0);
    close(t.relax(0,dt,angle,speed,0,1),0);
    close(t.effectiveSlip[0],0);
    t.relax(0,dt,angle,speed,1,1);
    close(t.relax(0,dt,angle,0,1,0),0);
  }
});

test('the contact patch lags, while the steering rack and measured slip stay immediate', () => {
  const dynamic = spawn().dynamics;
  const fixed = createCar(0,dynamic.v,{tuning:{}}).dynamics;
  for(const d of [dynamic,fixed]) {
    advanceVehicle(d,1/240,.3,0,0,null,false,'sport','flat');
  }
  close(dynamic.steer,fixed.steer);
  close(dynamic.slipAngle[0],fixed.slipAngle[0]);
  const ratio = dynamic.tyres.effectiveSlip[0]/dynamic.slipAngle[0];
  assert.ok(ratio>.1 && ratio<.2);
  assert.ok(dynamic.wheelFy[0]>0 && dynamic.wheelFy[0]<.3*fixed.wheelFy[0]);
  assert.ok(Math.abs(dynamic.alignTorque)<Math.abs(fixed.alignTorque));
});

test('hot gauge pressure follows absolute fill, core temperature and local air, without altitude drift', () => {
  const c = spawn({tempC:0, pressureF:210});
  stepCar(c,dt,{},sample);
  const t = c.dynamics.tyres, initial = c.dynamics.raceEngine.air.kpa;
  close(t.fillKpa,initial);
  t.treadC[0] = 90;
  t.coreC.fill(0);
  t.refresh(initial);
  close(t.pressureKpa[0],210);
  t.coreC[0] = 45;
  t.refresh(initial+3);
  close(t.pressureKpa[0],(210+initial)*318.15/273.15-initial-3);
  close(t.pressureKpa[1],207);
  assert.ok(t.verticalScale[0]>t.verticalScale[1]);
  t.coreC.fill(0);
  t.refresh(initial);
  close(t.pressureKpa[0],210);
  close(t.pressureKpa[2],230);
});

test('slip work heats only the affected tread, rolling work heats the core, a parked car cools', () => {
  const t = spawn().dynamics.tyres;
  t.accumulate(0,.1,20,-2,0,2000,4000,0);
  t.accumulate(1,.1,20,2,0,2000,4000,0);
  t.accumulate(2,.1,20,0,0,0,4000,500);
  t.advance(.1,20,100);
  close(t.treadC[0],20+.65*400/2800);
  close(t.treadC[1],20);
  close(t.coreC[2],20+.60*500/12500);
  assert.ok(t.pressureKpa[2]>230);
  const wear = t.wear.slice();
  assert.ok(wear[0]>0 && wear.slice(1).every(v=>v===0));
  t.coreC.fill(45);
  t.treadC.fill(80);
  for(let j=0; j<3600; j++) t.advance(dt,0,100);
  assert.ok(t.treadC[0]<80 && t.treadC[0]>20 && t.pressureKpa[0]>230);
  assert.deepEqual(t.wear,wear);
  assert.ok(t.slipJ.every(v=>v===0) && t.rollingJ.every(v=>v===0));
});

test('loaded outside wheels heat more in a steady turn, and left/right responses mirror', () => {
  function run(side) {
    const d = spawn().dynamics;
    for(let j=0; j<360; j++) advanceVehicle(d,dt,side*.17,.25,0,null,false,'sport','flat');
    return d.tyres;
  }
  const right = run(1), left = run(-1);
  assert.ok(right.treadC[0] > right.treadC[1]+4);
  assert.ok(right.wear[0] > right.wear[1]);
  for(const k of ['treadC','coreC','wear','pressureKpa','gripScale']) {
    for(let i=0; i<4; i++) close(right[k][i],left[k][i^1],1e-6);
  }
});

test('a thermal change reaches braking forces, with less grip when cold, overheated or worn', () => {
  for(const chassis of ['stock','track']) {
    function stop(mode) {
      const c = spawn({},100/3.6,chassis), t=c.dynamics.tyres;
      if(mode!=='cold'){
        t.treadC.fill(t.optimumC+(mode==='hot'?40:0));
        t.coreC.fill(43);
        if(mode==='worn')t.wear.fill(1);
        t.refresh(101.3);
      }
      for(let j=0; c.speed>.01 && j<300; j++)stepCar(c,dt,{brake:1},straight);
      assert.ok(c.speed<=.01 && t.wear.every(w=>w>=0 && w<=1));
      return c.s;
    }
    const warm=stop('warm');
    assert.ok(warm<stop('cold') && warm<stop('hot') && warm<stop('worn'));
  }
});

test('mixed driving is consistent across physics frame rates and keeps the friction ellipse', () => {
  function run(hz){
    const c=spawn(), d=c.dynamics;
    for(let i=0; i<hz*5; i++){
      stepCar(c,1/hz,{steer:.1, throttle:.15},straight);
      for(let w=0; w<4; w++) {
        assert.ok(Math.hypot(d.wheelFx[w]/d.wheelLongGrip[w],d.wheelFy[w]/d.wheelGrip[w])<=1+1e-9);
      }
    }
    return [c.speed,d.yawRate,...d.tyres.treadC,...d.tyres.coreC,...d.tyres.pressureKpa];
  }
  const ref=run(60);
  for(const hz of [30,120,240]) run(hz).forEach((v,i)=>close(v,ref[i],.01));
});

test('a hot soft rear axle cannot reverse the ESP reference at high speed', () => {
  for (const side of [-1,1]) {
    const d=spawn({pressureF:310,pressureR:160},210/3.6).dynamics;
    d.tyres.treadC=[60,60,150,150];
    d.tyres.refresh(95);
    advanceVehicle(d,dt,side*.1,0,0,null,false,'sport','flat');
    assert.ok(side*d.steer>0 && side*d.yawTarget>0 && side*d.yawRate>0);
    assert.ok(Math.abs(d.yawTarget)<9.81*d.friction/d.v);
  }
});

test('a wheel off the ground cannot store impact heat, force or slip memory', () => {
  const d=spawn().dynamics, t=d.tyres;
  t.relax(0,.1,.1,20,1,1);
  d.wheelHeight[0]=2*vehicleSpecs['2025'].staticLoad[0]/205000;
  advanceVehicle(d,1/240,.4,1,0,null,false,'sport','flat');
  for(const a of [d.wheelLoad,d.wheelFx,d.wheelFy,t.wear,t.effectiveSlip])close(a[0],0);
  close(t.treadC[0],20);
  close(t.coreC[0],20);
});
