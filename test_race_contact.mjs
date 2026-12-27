import assert from 'node:assert/strict';
import test from 'node:test';
import {advanceVehicle, resetDynamics, selectChassis, vehicleSpecs} from './web/drive_dynamics.js';
import {createKit} from './web/race/contact.js';
import {createCar, stepCar} from './web/race/driving.js';
import {normalizeTune, trackKit} from './web/race/tuning.js';

const spec = selectChassis('2025'), h = 1 / 240, rad = Math.PI / 180;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b);

// Isolate the contact solver from powertrain and weather changes in the lab.
function car(raw, chassis = 'stock', v = 20) {
  const base = chassis === 'track' ? trackKit : null;
  const kit = raw ? createKit(normalizeTune(chassis, raw), base) : base;
  return resetDynamics({
    x: 0, y: 0, z: 0, yaw: 0, steer: 0, gear: 1, grade: 0, v,
    directSteer: true, raceHandling: true, raceKit: kit,
    dryLateralGrip: kit?.dryLateralGrip ?? 1.12, dryLaunchGrip: 1.027
  });
}
function step(d, {steer = 0, gas = 0, brake = 0, wet = false, dt = h, terrain = 'flat'} = {}) {
  advanceVehicle(d, dt, steer, gas, brake, null, wet, 'sport', terrain);
  return d;
}

test('reference lab contact reproduces both presets below the shaft speed and load knees', () => {
  for (const chassis of ['stock', 'track']) {
    const lab = car({}, chassis), old = car(null, chassis);
    for (let i = 0; i < 300; i++) {
      const input = {steer: .18 * Math.sin(i / 24), gas: i < 240 ? .76 : 0,
        brake: Math.min(1,Math.max(0,(i-240)/40)), dt: 1 / 60, wet: i >= 120 && i < 180, terrain: 'normal'};
      step(lab, input);
      step(old, input);
      for (const key of ['v','yaw','sideSpeed','roll','pitch','heave','wheelLoad','wheelFx',
        'wheelFy','wheelSlip','wheelLongGrip','escBrake','alignTorque']) {
        assert.deepEqual(lab[key], old[key], chassis + ' frame ' + i + ' ' + key);
      }
    }
    assert.equal(old.wheelSteer, undefined);
  }
});

test('wheel rates convert N/mm to N/m and the damper opposes heave in both directions', () => {
  for (const velocity of [0, -.12, .08]) {
    const d = car({springF: 55.5, springR: 26.1, damperF: 4100, damperR: 1900}, 'stock', 0);
    d.heave = -.01;
    d.heaveRate = velocity;
    const elastic = .01 * (55500 + 26100);
    const damping = -velocity * (4100 + 1900) * (velocity > 0 ? 1.12 : .9);
    close(step(d).vertical, 2 * (elastic + damping) / (spec.mass - 4 * 41));
  }
});

test('cold pressure affects coast-down independently of the grip coefficient', () => {
  const ref=step(car({})), low=step(car({pressureF:180})), high=step(car({pressureR:280}));
  assert.ok(low.rollingN>ref.rollingN && ref.rollingN>high.rollingN);
  assert.ok(low.v<ref.v && ref.v<high.v);
  close(step(car({mu:1.45})).rollingN,ref.rollingN);
  close(step(car({mu:.65})).rollingN,ref.rollingN);
});

test('cold pressure changes vertical rate, cornering stiffness and both grip axes per axle', () => {
  function patch(pressureF, bump) {
    const d = car({pressureF});
    d.sideSpeed = -.04;
    d.wheelHeight.fill(-bump);
    return step(d);
  }
  for (const bump of [0, .005]) {
    const [soft, ref, hard] = [160,230,310].map(p => patch(p, bump));
    if (bump) {
      close(ref.wheelLoad[0] - spec.staticLoad[0], 205000 * bump);
      assert.ok(soft.wheelLoad[0] < ref.wheelLoad[0] && ref.wheelLoad[0] < hard.wheelLoad[0]);
    } else {
      assert.ok(soft.wheelFy[0] < ref.wheelFy[0] && ref.wheelFy[0] < hard.wheelFy[0]);
      for (const key of ['wheelGrip', 'wheelLongGrip']) {
        assert.ok(soft[key][0] < ref[key][0] && hard[key][0] < ref[key][0]);
      }
    }
    for (const key of ['wheelLoad','wheelFy','wheelGrip','wheelLongGrip']) {
      close(soft[key][2], hard[key][2]);
    }
  }
});

test('parallel, ideal and over-Ackermann plus per-wheel toe reach the actual contact angles', () => {
  for (const steer of [-.4, .4]) {
    for (const ackermann of [0,100,120]) {
      const d = car({ackermann, toeF: .2, toeR: -.1});
      d.steer = steer;
      step(d, {steer: steer / .62});
      for (const side of [-1,1]) {
        const y = side * spec.track / 2;
        const ideal = Math.atan(1 / (1 / Math.tan(steer) - y / spec.wheelbase));
        const heading = steer + (ideal - steer) * ackermann / 100 - side * .2 * rad;
        const i = side < 0 ? 0 : 1;
        close(d.wheelSteer[i], heading);
        close(d.wheelSteer[i + 2], side * .1 * rad);
        close(d.slipAngle[i], heading);
        close(d.slipAngle[i + 2], side * .1 * rad);
      }
    }
  }
});

test('camber thrust mirrors left/right, preserves measured slip and compensates outside roll', () => {
  const d = step(car({camberF: -2}));
  close(d.slipAngle[0], 0);
  assert.ok(d.wheelFy[0] > 100);
  close(d.wheelFy[0], -d.wheelFy[1]);
  close(d.lateral, 0);
  close(d.yawRate, 0);
  const ref = step(car({}));
  assert.ok(d.wheelGrip[0] < ref.wheelGrip[0]);
  for (const side of [-1,1]) {
    const turn = car({camberF: -2});
    turn.roll = side * .06;
    step(turn);
    const outer = side > 0 ? 0 : 1;
    assert.ok(turn.wheelGrip[outer] > ref.wheelGrip[outer]);
    assert.ok(turn.wheelGrip[outer ^ 1] < ref.wheelGrip[outer ^ 1]);
    close(turn.wheelLongGrip[outer], ref.wheelLongGrip[outer]);
  }
});

test('compound scales the dry ellipse including hard braking, never the grass or water limits', () => {
  for (const wet of [false, true, {film: 35}]) {
    for (const mu of [.65, 1.12, 1.45]) {
      const d = car({mu}, 'stock', 0);
      d.sideSpeed = 5;
      step(d, {wet});
      close(-d.lateral / 9.81, wet ? (wet === true ? .62 : .80) : mu);
      close(d.wheelLongGrip[0] / d.wheelLoad[0], wet ? (wet === true ? .62 : .932174) : .96 * mu / 1.12);
      const stop = car({mu});
      for (let i = 0; i < 12; i++) step(stop, {wet, brake: 1, dt: 1 / 60});
      const ref = car({mu: 1.12});
      for (let i = 0; i < 12; i++) step(ref, {wet, brake: 1, dt: 1 / 60});
      if (wet || mu === 1.12) close(stop.v, ref.v);
      else assert.ok((stop.v - ref.v) * (mu - 1.12) < 0);
    }
  }
});

test('extreme setups stay finite through bumps, combined braking and steering reversals', () => {
  for (const raw of [
    {pressureF: 310, pressureR: 160, springF: 75, springR: 18, damperF: 6000, damperR: 1100,
      ackermann: 120, camberF: -4, camberR: 1, toeF: .5, toeR: -.5, mu: 1.45},
    {pressureF: 160, pressureR: 310, springF: 18, springR: 75, damperF: 1100, damperR: 6000,
      ackermann: 0, camberF: 1, camberR: -4, toeF: -.5, toeR: .5, mu: .65}
  ]) {
    const d = car(raw, 'track', 45);
    for (let i = 0; i < 480; i++) {
      step(d, {dt: 1 / 60, steer: .21 * Math.sin(i / 15), gas: i < 260 ? 1 : 0,
        brake: i >= 260 ? 1 : 0, terrain: 'broken'});
      assert.ok(Math.abs(d.roll) < .4 && Math.abs(d.heave) < .2 && Number.isFinite(d.v));
      for (let w = 0; w < 4; w++) {
        const fx = d.wheelFx[w], fy = d.wheelFy[w];
        if (!d.wheelLoad[w]) close(Math.hypot(fx, fy), 0);
        else assert.ok(Math.hypot(fx / d.wheelLongGrip[w], fy / d.wheelGrip[w]) <= 1 + 1e-9);
      }
    }
  }
});

test('a hard landing retains vertical load without extrapolating contact grip indefinitely', () => {
  const d = car({});
  d.wheelHeight[0] = -.06;
  step(d);
  assert.ok(d.wheelLoad[0] > 3*spec.staticLoad[0]);
  close(d.wheelGrip[0], 1.12*.91*2*spec.staticLoad[0]);
  // Shaft-speed damping adds 3 kN·s/m above 0.8 m/s, in either direction.
  for (const w of [-1,1]) {
    const fast = car({});
    fast.wheelRate[0] = w;
    step(fast);
    close(fast.vertical, w*(2990*(w<0?1.12:.9)+3000)/(spec.mass-4*41));
  }
});

test('low damping and high friction cannot feed a landing impulse into runaway roll', () => {
  for (const chassis of ['stock','track']) for (const side of [-1,1]) {
    const d = car({springF:18, springR:18, damperF:1100, damperR:1100, mu:1.45}, chassis, 200/3.6);
    for (let j=0; j<480; j++) {
      step(d, {dt:1/60, steer:side*.4, gas:.15});
      assert.ok(Math.abs(d.heave)<.06 && Math.abs(d.roll)<.17);
      assert.ok(Math.max(...d.wheelLoad)<15000 && Math.abs(d.lateral)<1.7*9.81);
    }
  }
});

test('60 km/h corner and 100–0 stop distinguish spring stiffness from pressure through stepCar', () => {
  const road = () => ({width: 1000, heading: 0, curvature: 0, grade: 0});
  function measure(tuning) {
    const spawn = kmh => createCar(0, kmh / 3.6, {tuning, esp: false});
    const turn = spawn(60), stop = spawn(100);
    let g = 0, roll = 0;
    for (let i = 0; i < 420; i++) {
      const throttle = Math.min(1, Math.max(0, .16 + .6 * (60 - turn.speed * 3.6)));
      const steer = .27 * Math.min(1, (i + 1) / 90);
      stepCar(turn, 1 / 60, {throttle, steer}, road);
      if (i >= 300) {
        assert.ok(Math.abs(turn.speed * 3.6 - 60) < 1);
        g += turn.lateral / (9.81 * 120);
        roll += turn.dynamics.roll / (rad * 120);
      }
    }
    for (let i = 0; i < 500 && stop.speed > .01; i++) stepCar(stop, 1 / 60, {brake: 1}, road);
    assert.ok(stop.speed <= .01);
    return {g, roll, distance: stop.s};
  }
  const ref = measure({}), stiff = measure({springF: 47, springR: 42.5});
  const softTyres = measure({pressureF: 180, pressureR: 180});
  assert.ok(stiff.roll < ref.roll - .4);
  close(stiff.g, ref.g, .02);
  close(stiff.distance, ref.distance, .1);
  assert.ok(softTyres.g < ref.g - .01 && softTyres.distance > ref.distance + .5);
});
