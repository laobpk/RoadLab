import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle, vehicleSpecs} from './web/drive_dynamics.js';
import {createCar, stepCar} from './web/race/driving.js';
import {sample} from './web/race/track.js';
import {Wheels} from './web/race/wheels.js';

const dt = 1/240, spec = vehicleSpecs['2025'];
const setup = {tuning:{}, wheels:true, dynamicTyres:true, esp:false};
const wheel = (speed, abs=false) => new Wheels({abs},speed,spec.radius);
const close = (a,b,tol=1e-9) => assert.ok(Math.abs(a-b)<tol, a+' vs '+b);

test('wheel momentum uses contact reaction, air spin and disc torque without reversing through zero', () => {
  const w = wheel(18), r = w.radius;
  for (const [cap,drive,brake] of [[0,3600,0],[4200,0,0],[3800,0,6000],[3800,0,1e5],[3800,0,1e5]]) {
    const old = w.omega[0];
    const fx = w.step(0,dt,18,0,cap,0,drive,0,brake);
    if (!cap) assert.equal(fx,0);
    close(w.inertia*(w.omega[0]-old)/dt, r*(drive-fx)-w.brakeTorque[0]);
    assert.ok(w.speed[0]>=0 && Math.abs(fx)<=cap);
    assert.ok(fx*(w.speed[0]-18)>=0);
    close(w.speed[0],r*w.omega[0]);
    close(w.speed[1],18);
  }
  assert.equal(w.speed[0],0);
  assert.equal(w.slip[0],-1);
  assert.ok(w.step(0,dt,18,0,3800,0,0,0,0)<0);
  assert.ok(w.speed[0]>0);
  assert.equal(w.brakeTorque[0],0);
});

test('reverse travel mirrors the braking torque, tyre force and ABS modulation', () => {
  const a = wheel(25,true), b = wheel(-25,true);
  let reduced = false;
  for (let i=0;i<360;i++) {
    const speed = 25 - 9*i*dt;
    const brake = i<280?6500:0;
    const apply = (w, v) => w.step(0,dt,v,0,4800,.1,0,0,brake);
    close(apply(a,speed),-apply(b,-speed));
    close(a.speed[0],-b.speed[0]);
    close(a.brakeTorque[0],b.brakeTorque[0]);
    close(a.release[0],b.release[0]);
    assert.ok(a.speed[0]>0 && b.speed[0]<0);
    reduced ||= a.release[0] > .15;
  }
  assert.ok(reduced);
  close(a.release[0],0);
  assert.ok(Math.abs(a.slip[0])<.02);
});

test('spinning back up after a lock does not request a traction cut before any positive slip', () => {
  const w=wheel(14);
  for (const i of [0,1]) w.step(i,dt,14,0,4800,0,0,0,100000);
  assert.equal(w.slip[0],-1);
  for (let j=0;j<24;j++) {
    for (const i of [0,1]) w.step(i,dt,14,0,4800,0,0,0,0);
    assert.equal(w.traction(dt,true),0);
  }
  assert.ok(w.speed[0]>13.9);
});

test('split grip causes earlier release on the slippery side and mirrored yaw', () => {
  function run(side) {
    const d = createCar(0,100/3.6,setup).dynamics;
    const road = {contactGrip:(_,x,y,i) => i%2===side?.4:1};
    for (let i=0; i<72; i++) {
      advanceVehicle(d,dt,0,0,1,null,false,'sport','flat',road);
      for(let j=0;j<4;j++){
        const use = Math.hypot(d.wheelFx[j]/d.wheelLongGrip[j],d.wheelFy[j]/d.wheelGrip[j]);
        assert.ok(use<=1+1e-8);
      }
    }
    assert.ok(d.wheels.release[side] > d.wheels.release[1-side]+.2);
    assert.ok(d.wheels.speed.every(v=>v>0));
    return d;
  }
  const a=run(0), b=run(1);
  assert.ok(a.yawRate>.1);
  close(a.yawRate,-b.yawRate);
  close(a.x,-b.x);
  close(a.v,b.v);
});

test('one side of the car can touch the grass before the centre leaves the circuit', () => {
  const car = createCar(250,18,setup);
  car.offset=sample(250).width/2-.02;
  stepCar(car,dt,{},sample);
  assert.equal(car.surface,'road');
  const {wheelGrip} = car.dynamics;
  assert.ok(wheelGrip[1]<.8*wheelGrip[0]);
  assert.ok(wheelGrip[3]<.8*wheelGrip[2]);
});

test('stationary braking holds both gradients, releasing on a descent lets the car move', () => {
  for (const grade of [-.15,.15]) {
    const d=createCar(0,16,setup).dynamics;
    d.grade=grade;
    const step=brake=>advanceVehicle(d,1/60,0,0,brake,null,false,'sport','flat');
    for (let i=0;i<180;i++) step(1);
    const stopped=d.bodyDistance;
    for (let i=0;i<120;i++) step(1);
    close(d.v,0);
    close(d.bodyDistance,stopped);
    close(d.wheelFx.reduce((a,b)=>a+b),d.gradeN);
    assert.ok(d.wheels.speed.every(v=>v===0));
    if (grade<0) {
      for (let i=0;i<60;i++) step(0);
      assert.ok(d.v>.5);
    }
  }
});

test('thermal solver uses actual sliding speed including wheelspin at standstill', () => {
  const t = createCar(0,0,setup).dynamics.tyres;
  for(const [v, w, fx] of [[0,9,3200],[15,0,-3200],[15,15,0],[20,18,-2000]]) {
    const old = t.slipJ[0];
    t.accumulate(0,dt,v,0,fx,0,4800,0,w);
    close(t.slipJ[0]-old,dt*fx*(w-v));
  }
});

test('switching ABS off keeps steering and old groups intact and does not share wheel state', () => {
  const old=createCar(0,20,{tuning:{}}), base=createCar(0,20,{wheels:true});
  const on=createCar(0,20,setup), off=createCar(0,20,{...setup,abs:false});
  assert.equal(old.dynamics.wheels,undefined);
  assert.equal(base.dynamics.wheels,undefined);
  assert.equal(on.dynamics.wheels.abs,true);
  assert.equal(off.dynamics.wheels.abs,false);
  assert.notEqual(on.setup.id,off.setup.id);
  for(let i=0;i<60;i++)advanceVehicle(off.dynamics,dt,.12,0,0,null,false,'sport','flat');
  assert.ok(on.dynamics.wheels.speed.every(v=>v===20));
  assert.ok(off.dynamics.wheels.speed[0]>off.dynamics.wheels.speed[1]);
  assert.ok(off.dynamics.wheelSpin[0]!==off.dynamics.wheelSpin[1]);
});
