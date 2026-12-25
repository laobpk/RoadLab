import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle, resetDynamics, stabilityInput} from './web/drive_dynamics.js';
import {createCar, stepCar, VERGE} from './web/race/driving.js';
import {createControls, steeringProfile} from './web/race/controls.js';
import {LENGTH, sample} from './web/race/track.js';
import {Hotlap} from './web/race/timing.js';

const dt = 1 / 60;
const straight = () => ({width: 10, heading: 0, curvature: 0, grade: 0});
function run(car, ticks, input, sample = straight) {
  for (let i = 0; i < ticks; ++i) assert.equal(stepCar(car, dt, input, sample), '');
  return car;
}

test('MC6 has 1.12 g of pure lateral grip only on dry racing asphalt', () => {
  // Saturate the tyres sideways for one substep, before load transfer.
  function slide(d, wet, command = null) {
    d.sideSpeed = 5;
    advanceVehicle(d, 1 / 240, 0, 0, 0, command, wet, 'sport', 'flat');
    return -d.lateral / 9.81;
  }
  const race = () => createCar(0, 0).dynamics;
  const d = race();
  assert.ok(Math.abs(slide(d, false) - 1.12) < 1e-9);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(d.wheelLongGrip[i] / d.wheelLoad[i] - .96) < 1e-9);
  }
  assert.ok(Math.abs(slide(race(), true) - .62) < 1e-9);
  assert.ok(Math.abs(slide(race(), {film: 35}) - .80) < 1e-9);
  assert.ok(Math.abs(slide(race(), false, 0) - .96) < 1e-9);
  const standard = resetDynamics({x: 0, y: 0, z: 0, yaw: 0, steer: 0, gear: 1, v: 0});
  assert.ok(Math.abs(slide(standard, false) - .96) < 1e-9);
});

test('2.0TD race launch matches 6.9 s without changing rolling losses or high-speed power', () => {
  function pull(car) {
    const marks = {};
    for (let tick = 0; tick < 18 / dt && !marks[160]; tick++) {
      const before = car.speed * 3.6;
      assert.equal(stepCar(car, dt, {throttle: 1}, straight), '');
      assert.ok(Math.abs(car.dynamics.rollingN - (before > 0 ? 249.6 : 0)) < 1e-8);
      const after = car.speed * 3.6;
      for (const k of [60, 100, 160]) {
        if (before < k && after >= k) marks[k] = (tick + (k - before) / (after - before)) * dt;
      }
    }
    return marks;
  }
  const race = pull(createCar(0, 0));
  assert.ok(Math.abs(race[100] - 6.90) < .03);
  assert.ok(Math.abs(race[160] - race[60] - 10.98) < .04);
  const otherTyres = createCar(0, 0);
  otherTyres.dynamics.dryLateralGrip = .96;
  assert.ok(Math.abs(pull(otherTyres)[100] - race[100]) < .001);
  const previous = createCar(0, 0);
  delete previous.dynamics.dryLaunchGrip;
  const base = pull(previous);
  assert.ok(Math.abs(base[100] - 6.16) < .03);
  assert.ok(Math.abs((race[160] - race[100]) - (base[160] - base[100])) < .01);
});

test('race launch and lateral grip leave 100–0 braking unchanged', () => {
  const v = 100 / 3.6;
  const race = createCar(0, v).dynamics;
  const standard = resetDynamics({x: 0, y: 0, z: 0, yaw: 0, steer: 0, gear: 1, v});
  for (let tick = 0; tick < 240; tick++) {
    for (const d of [race, standard]) advanceVehicle(d, dt, 0, 0, 1, null, false, 'sport', 'flat');
    assert.ok(Math.abs(race.v - standard.v) < 1e-8);
    assert.ok(Math.abs(race.bodyDistance - standard.bodyDistance) < 1e-8);
  }
  assert.equal(race.v, 0);
  assert.ok(Math.abs(race.bodyDistance - 31.57) < .01);
});

const preset = {mode: 't300', rotation: 1080, range: 1080, curve: 1, gain: 1, steer: {dz: .012}};
const wheel = degrees => Math.sign(degrees) * steeringProfile(preset).magnitude(Math.abs(degrees) / 540);

test('stock T300 responds progressively near centre and retains the original cornering ratio', () => {
  assert.equal(wheel(1), 0);
  assert.ok(wheel(5) > 0 && wheel(5) < .003);
  let last = 0;
  for (let i = 1; i <= 540; i++) {
    const steer = wheel(i);
    assert.ok(steer >= last && steer <= 1);
    if (i >= 12) assert.ok(Math.abs(steer - (i / 540 - .012) / .988) < 1e-12);
    last = steer;
  }
  assert.equal(wheel(540), 1);
  for (const custom of [{mode: 'pad'}, {rotation: 900}, {range: 900}, {gain: 1.1},
    {curve: 1.2}, {steer: {dz: .02}}]) assert.equal(steeringProfile({...preset, ...custom}), null);
});

// Ramp the wheel on a level surface. No speed lock or path controller.
function turn(kmh, degrees, {gas = .15, brake = 0, ramp = .4, ticks = 120, esc = true} = {}) {
  const d = createCar(0, kmh / 3.6).dynamics;
  d.escEnabled = esc;
  let cut = 0, pressure = 0, frontUse = 0;
  for (let i = 1; i <= ticks; i++) {
    const steer = wheel(degrees * Math.min(1, i * dt / ramp));
    advanceVehicle(d, dt, steer, gas, brake, null, false, 'sport', 'flat');
    cut = Math.max(cut, d.escCut);
    pressure = Math.max(pressure, ...d.escBrake);
    frontUse = Math.max(frontUse, d.wheelSlip[0], d.wheelSlip[1]);
  }
  return {cut, pressure, frontUse, yaw: d.yaw, angle: d.steer};
}

test('normal turns avoid false ESC braking in both directions at 30 and 60 km/h', () => {
  for (const side of [-1, 1]) {
    const slow = turn(30, side * 180, {gas: .18, ramp: .6});
    assert.ok(slow.cut < .01 && slow.pressure < .01 && side * slow.yaw > .95);
    const bend = turn(60, side * 105), free = turn(60, side * 105, {esc: false});
    assert.ok(bend.cut < .05 && bend.pressure < .01 && side * bend.yaw > .9);
    assert.ok(Math.abs(bend.yaw - free.yaw) < .01);
    assert.equal(bend.angle, free.angle);
    const tight = turn(60, side * 150);
    assert.ok(tight.frontUse > .98 && tight.yaw * side > bend.yaw * side);
    assert.ok(tight.cut < .75 && tight.pressure < .4);
  }
});

test('accelerating and decelerating into a low-speed turn converge to the same steering feel', () => {
  function settle(start) {
    const d = createCar(0, start).dynamics;
    for (let i = 0; i < 300; i++) {
      // Bench only. Sweep through the model transition, holding 5 m/s for 2 s.
      d.v = start + (5 - start) * Math.min(1, Math.max(0, (i - 60) / 120));
      advanceVehicle(d, dt, wheel(300), .17, 0, null, false, 'sport', 'flat');
    }
    assert.ok(!d.escActive && d.yawRate > .5);
    assert.ok(Math.abs(d.lateral - d.v * d.yawRate) < .05);
    return d;
  }
  const up = settle(3), down = settle(9);
  for (const key of ['yawRate', 'sideSpeed', 'alignTorque']) {
    assert.ok(Math.abs(up[key] - down[key]) < .01, key);
  }
});

test('full braking consumes front grip even with ESC idle at 60 km/h', () => {
  const coast = turn(60, 105, {gas: 0, ticks: 48});
  const braking = turn(60, 105, {gas: 0, brake: 1, ticks: 48});
  assert.equal(coast.angle, braking.angle);
  assert.ok(braking.pressure < .01 && braking.frontUse > .98 && coast.frontUse < .9);
  assert.ok(braking.yaw > 0 && braking.yaw < .7 * coast.yaw);
});

test('racing ESC still arrests a high-speed slide through a steering reversal', () => {
  function maneuver(esc, mirror) {
    const d = createCar(0, 120 / 3.6).dynamics;
    d.escEnabled = esc;
    let slip = 0, pressure = 0;
    for (let i = 0; i < 300; i++) {
      const {steer} = stabilityInput(i * dt, 1, mirror);
      advanceVehicle(d, dt, steer, 0, 0, null, false, 'sport', 'flat');
      slip = Math.max(slip, Math.abs(d.slipRatio));
      pressure = Math.max(pressure, ...d.escBrake);
    }
    return {slip, pressure, yawRate: d.yawRate};
  }
  for (const mirror of [false, true]) {
    const on = maneuver(true, mirror), off = maneuver(false, mirror);
    assert.ok(on.pressure > .2 && on.slip < .13 && Math.abs(on.yawRate) < .01);
    assert.ok(off.slip > 2 * on.slip && off.pressure === 0);
  }
});

test('Sabine at 60 km/h with simulated T300 steering and pedal inputs', () => {
  const car = createCar(190, 60 / 3.6);
  // Left handwheel degrees every 10 m. Only the throttle reacts to speed.
  const angles = [0, 0, 30, 74, 96, 98, 104, 103, 86, 39, 19, 11, 12, 10];
  for (let tick = 0; tick < 600 && car.s < 312; tick++) {
    const p = (car.s - 190) / 10, i = Math.floor(p);
    const hand = angles[i] + (angles[i + 1] - angles[i]) * (p - i);
    const steer = wheel(-hand);
    const throttle = Math.min(1, Math.max(0, .275 + .65 * (61 - car.speed * 3.6)));
    assert.equal(stepCar(car, dt, {steer, handwheelDeg: -hand, throttle}, sample), '');
    assert.ok(Math.abs(car.offset) < 3);
    assert.ok(car.speed * 3.6 > 59.9);
    const d = car.dynamics;
    assert.ok(d.escCut < .15 && Math.max(...d.escBrake) < .02);
    for (let j = 0; j < 4; j++) {
      assert.ok(Math.hypot(d.wheelFx[j] / d.wheelLongGrip[j], d.wheelFy[j] / d.wheelGrip[j]) <= 1 + 1e-9);
    }
  }
  assert.ok(car.s >= 312);
});

test('2025 FWD DCT crosses the line, changes gears and stops on the brakes', () => {
  const c = createCar(-18);
  assert.equal(c.dynamics.modelId, '2025');
  assert.ok(c.s < 0 && c.speed > 0);
  run(c, 120, {throttle: 1});
  assert.ok(c.s > 0 && c.speed > 20);
  assert.ok(c.dynamics.wheelFx[0] > 0 && c.dynamics.wheelFx[1] > 0);
  assert.equal(c.dynamics.wheelFx[2], 0);
  assert.equal(c.dynamics.wheelFx[3], 0);
  run(c, 2100, {throttle: 1});
  assert.equal(c.gear, 7);
  assert.ok(c.speed * 3.6 > 214 && c.speed * 3.6 <= 215.001);
  assert.ok(c.rpm > 4000 && c.rpm < 5000);
  run(c, 420, {brake: 1});
  assert.ok(c.speed < .01);
  assert.equal(c.gear, 1);
  assert.equal(c.brake, 1);
});

test('T13 rolling start gives time to react before the first steering input', () => {
  const c = run(createCar(), 240, {throttle: 1, digital: true}, sample);
  assert.ok(c.s > 60 && Math.abs(c.offset) < 2);
});

// Test-only driver. At 10 Hz it chooses discrete keys by previewing bends.
// All motion, including grade, tyre forces and the heading at the wrap,
// must come from stepCar. No teleporting or writing back a desired pose.
function keysFor(c) {
  let target = 46;
  for (let m = 0; m <= 280; m += 7.5) {
    const k = Math.abs(sample(c.s + m).curvature);
    target = Math.min(target, Math.sqrt(4 / k + 8 * Math.max(m - 15, 0)));
  }
  const look = Math.max(7, .8 * c.speed);
  const a = sample(c.s + look).heading - sample(c.s).heading;
  const turn = Math.atan2(Math.sin(a), Math.cos(a));
  const error = c.angle + c.offset / look + c.dynamics.slipRatio + .5 * turn;
  return {
    digital: true, steer: Math.abs(error) > .025 ? -Math.sign(error) : 0,
    throttle: Number(c.speed < target), brake: Number(c.speed > target + 1)
  };
}

test('binary inputs complete the geographical circuit and produce a replayable PB', () => {
  const c = createCar();
  let saved, keys, lap;
  const storage = {getItem: () => saved, setItem: (_, data) => { saved = data; }};
  const timer = new Hotlap({length: LENGTH, storage});
  timer.reset(c);
  for (let tick = 0; !lap && tick < 1800 / dt; ++tick) {
    if (tick % 6 === 0) keys = keysFor(c);
    const reason = stepCar(c, dt, keys, sample);
    assert.equal(reason, '', `${reason} at ${c.s.toFixed(2)} m`);
    lap = timer.tick(dt, c, reason);
  }
  assert.ok(lap?.pb && !lap.invalid && lap.distance === LENGTH);
  assert.ok(timer.ghost()?.speed > 0);
  assert.equal(new Hotlap({length: LENGTH, storage}).best?.time, lap.time);
});

test('unsteered trajectory across a heading wrap agrees with circular geometry', () => {
  for (const k of [-.02, .02]) {
    const circle = s => ({
      ...straight(), width: 80, curvature: k,
      heading: Math.atan2(Math.sin(Math.PI + k * s), Math.cos(Math.PI + k * s))
    });
    const c = run(createCar(0), 96, {}, circle);
    const travel = c.dynamics.bodyDistance;
    assert.ok(Math.abs(c.s - Math.atan(k * travel) / k) < .001);
    assert.ok(Math.abs(c.offset - (Math.hypot(1, k * travel) - 1) / k) < .001);
    assert.ok(Math.abs(c.angle - c.s * k) < 1e-6);
  }
});

test('slope feeds the shared powertrain and affects coasting', () => {
  const coast = grade => run(createCar(0, 20), 120, {}, () => ({...straight(), grade}));
  const down = coast(-.1), up = coast(.1);
  assert.ok(down.dynamics.gradeN < 0 && up.dynamics.gradeN > 0);
  assert.ok(down.speed > 20 && up.speed < 20 && down.s > up.s);
});

test('keyboard ramps and returns to centre, steering lock decreases with speed', () => {
  const right = {steer: 1, digital: true};
  const slow = run(createCar(0, 15), 1, right);
  assert.ok(slow.steer > 0 && slow.steer < .04);
  run(slow, 42, right);
  const fast = run(createCar(0, 50), 43, right);
  assert.ok(slow.steer > 2 * fast.steer && fast.steer > 0);
  assert.ok(fast.offset > 0 && fast.angle > 0 && fast.lateral > 4);
  run(fast, 12, {digital: true});
  assert.equal(fast.steer, 0);
  const wheel = run(createCar(0, 50), 10, {steer: -.125});
  assert.equal(wheel.steer, -.125);
  assert.ok(wheel.offset < 0 && wheel.angle < 0);
  assert.ok(Number.isFinite(wheel.dynamics.alignTorque) && Math.abs(wheel.dynamics.alignTorque) > 0);
});

test('grass reduces grip, both rails dissipate speed and allow a return to asphalt', () => {
  for (const side of [-1, 1]) {
    const c = createCar(0, 30);
    c.offset = side * 5.1;
    assert.equal(stepCar(c, dt, {}, straight), '驶出赛道');
    assert.equal(c.surface, 'grass');
    assert.equal(c.dynamics.friction, .62);
    c.angle = side * .4;
    for (let i = 0; i < 20 && c.surface !== 'rail'; ++i) stepCar(c, dt, {}, straight);
    assert.equal(c.surface, 'rail');
    assert.ok(Math.abs(c.offset) < 5 + VERGE - c.dynamics.width / 2);
    assert.ok(c.speed < 24 && side * c.angle < 0);
    for (let i = 0; i < 90; ++i) stepCar(c, dt, {}, straight);
    assert.equal(c.surface, 'road');
    assert.equal(c.dynamics.friction, 1.12);
  }
});

test('keyboard, touch and wheel inputs respect calibration, disarming and focus loss', () => {
  const target = new EventTarget();
  const down = code => target.dispatchEvent(Object.assign(new Event('keydown', {cancelable: true}), {code}));
  const state = {source: 'windows', mode: 't300', connected: true, armed: true};
  let open = false;
  const controls = createControls({
    wheelState: () => state, modal: () => open,
    openT300() { open = true; },
    unarm() { state.armed = false; },
    read: () => state.armed ? {steer: -.3, gas: .5, brake: .1, actions: ['toggle', 'camera']} :
      {steer: 0, gas: 0, brake: 0, actions: []}
  }, target);
  assert.deepEqual(controls.read(), {steer: -.3, throttle: .5, brake: .1, actions: ['camera'], digital: false});
  assert.equal(down('ArrowRight'), false);
  controls.setKey('KeyW', true);
  assert.deepEqual(controls.read(), {steer: 1, throttle: 1, brake: .1, actions: ['camera'], digital: true});
  controls.openT300();
  assert.equal(controls.wheelState().armed, false);
  assert.equal(down('KeyW'), true);
  assert.equal(controls.read().throttle, 0);
  open = false;
  down('Space');
  assert.equal(controls.read().brake, 1);
  target.dispatchEvent(new Event('blur'));
  assert.equal(controls.read().brake, 0);
});
