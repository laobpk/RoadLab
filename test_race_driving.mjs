import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle, resetDynamics, stabilityInput} from './web/drive_dynamics.js';
import {createCar, stepCar, VERGE} from './web/race/driving.js';
import {createControls, steeringProfile} from './web/race/controls.js';
import {dialPoint} from './web/race/gmeter.js';
import {LENGTH, sample} from './web/race/track.js';
import {Hotlap} from './web/race/timing.js';

const dt = 1 / 60;
const straight = () => ({width: 10, heading: 0, curvature: 0, grade: 0});
function run(car, ticks, input, sample = straight) {
  for (let i = 0; i < ticks; ++i) assert.equal(stepCar(car, dt, input, sample), '');
  return car;
}

test('G ball moves down on acceleration, up on braking and toward the outside of turns', () => {
  const point = input => {
    const c = run(createCar(0, 60 / 3.6), 35, input, () => ({...straight(), width: 100}));
    return dialPoint(c.dynamics.lateral / 9.81, c.dynamics.longitudinal / 9.81);
  };
  assert.ok(point({throttle: 1}).y > 10);
  assert.ok(point({brake: 1}).y < -60);
  assert.ok(point({steer: -.22}).x > 40);
  assert.ok(point({steer: .22}).x < -40);
  assert.equal(dialPoint(.5, 0).x, -30);
  assert.equal(dialPoint(0, 1).y, 60);
  const {x, y} = dialPoint(-1.2, -1.6);
  assert.ok(Math.abs(Math.hypot(x, y) - 90) < 1e-9);
  assert.ok(x > 0 && y < 0 && Math.abs(x / y + .75) < 1e-9);
});

test('G dial ignores rail speed corrections and reads zero longitudinal acceleration at rest', () => {
  const c = createCar(0, 60 / 3.6);
  const verge = createCar(0, 60 / 3.6);
  verge.offset = 5.1;
  assert.equal(stepCar(verge, dt, {}, straight), '驶出赛道');
  c.offset = 7;
  assert.equal(stepCar(c, dt, {}, straight), '碰撞护栏');
  // Both cars experience the same grass drag. Only one hits the rail.
  assert.ok(c.accel < -100 && Math.abs(c.dynamics.longitudinal - verge.accel) < .01);
  const stopped = run(createCar(0, 0), 5, {brake: 1});
  assert.equal(stopped.dynamics.longitudinal, 0);
});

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
  const tuned = () => createCar(0, 0, {chassis: 'track'}).dynamics;
  assert.ok(Math.abs(slide(tuned(), false) - 1.26) < 1e-9);
  assert.ok(Math.abs(slide(tuned(), true) - .62) < 1e-9);
  assert.ok(Math.abs(slide(tuned(), {film: 35}) - .80) < 1e-9);
  assert.ok(Math.abs(slide(race(), false) - 1.12) < 1e-9);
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
  const track = pull(createCar(0, 0, {chassis: 'track', esp: false}));
  for (const k of [60, 100, 160]) assert.ok(Math.abs(track[k] - race[k]) < .01);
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

test('track brakes build and release sooner, and service brakes work with ESP disabled', () => {
  const brake = d => advanceVehicle(d, dt, 0, 0, 1, null, false, 'sport', 'flat');
  const release = d => advanceVehicle(d, dt, 0, 0, 0, null, false, 'sport', 'flat');
  const stock = createCar(0, 100 / 3.6).dynamics;
  const kit = esp => createCar(0, 100 / 3.6, {chassis: 'track', esp}).dynamics;
  const track = kit(false);
  brake(stock);
  brake(track);
  assert.ok(track.actuator < stock.actuator);
  for (let i = 0; i < 12; i++) { brake(stock); brake(track); }
  release(stock);
  release(track);
  assert.ok(track.actuator > stock.actuator);
  for (const d of [kit(false), kit(true)]) {
    for (let i = 0; i < 240; i++) brake(d);
    assert.equal(d.v, 0);
    assert.ok(Math.abs(d.bodyDistance - 30.27) < .02);
  }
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
function turn(kmh, degrees, {gas = .15, brake = 0, ramp = .4, ticks = 120, esc = true, chassis} = {}) {
  const d = createCar(0, kmh / 3.6, {chassis, esp: esc}).dynamics;
  let cut = 0, pressure = 0, frontUse = 0, roll = 0, g = 0;
  for (let i = 1; i <= ticks; i++) {
    const steer = wheel(degrees * Math.min(1, i * dt / ramp));
    advanceVehicle(d, dt, steer, gas, brake, null, false, 'sport', 'flat');
    cut = Math.max(cut, d.escCut);
    pressure = Math.max(pressure, ...d.escBrake);
    frontUse = Math.max(frontUse, d.wheelSlip[0], d.wheelSlip[1]);
    roll = Math.max(roll, Math.abs(d.roll) * 180 / Math.PI);
    g = Math.max(g, Math.abs(d.lateral) / 9.81);
    if (!esc) assert.ok(!d.escActive && !d.escMoment && d.escCut === 0 && pressure === 0);
  }
  return {cut, pressure, frontUse, yaw: d.yaw, angle: d.steer, roll, g};
}

test('track kit increases cornering force and reduces roll without changing rack travel', () => {
  for (const esc of [true, false]) {
    const stock = turn(60, 150, {esc}), tuned = turn(60, 150, {esc, chassis: 'track'});
    assert.equal(tuned.angle, stock.angle);
    assert.ok(tuned.roll < stock.roll - .4);
    assert.ok(tuned.g > stock.g + .09 && tuned.g < 1.26);
    assert.ok(tuned.yaw > stock.yaw + .08);
    if (esc) assert.ok(tuned.pressure > 0 && tuned.cut > 0);
  }
});

test('the track advantage holds through a sustained turn with ESP off', () => {
  // Follow a 60 km/h target with the pedal only. Average the last two
  // seconds so transient load transfer cannot masquerade as steady grip.
  function circle(chassis) {
    const d = createCar(0, 60 / 3.6, {chassis, esp: false}).dynamics;
    let g = 0, roll = 0;
    for (let i = 1; i <= 420; i++) {
      const kmh = 3.6 * Math.hypot(d.v, d.sideSpeed);
      const gas = Math.max(0, Math.min(1, .16 + .6 * (60 - kmh)));
      const steer = wheel(150 * Math.min(1, i * dt / 1.5));
      advanceVehicle(d, dt, steer, gas, 0, null, false, 'sport', 'flat');
      if (i > 300) {
        assert.ok(kmh > 59 && kmh < 60 && Math.abs(d.slipRatio) < .06);
        g += d.lateral / (120 * 9.81);
        roll += d.roll * 180 / (120 * Math.PI);
      }
    }
    return {g, roll};
  }
  const stock = circle('stock'), track = circle('track');
  assert.ok(stock.g > .95 && stock.g < .98 && track.g > 1.05 && track.g < 1.08);
  assert.ok(track.roll < stock.roll - .5);
});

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
  function maneuver(chassis, esp, mirror) {
    const d = createCar(0, 120 / 3.6, {chassis, esp}).dynamics;
    let slip = 0, pressure = 0;
    for (let i = 0; i < 300; i++) {
      const {steer} = stabilityInput(i * dt, 1, mirror);
      advanceVehicle(d, dt, steer, 0, 0, null, false, 'sport', 'flat');
      slip = Math.max(slip, Math.abs(d.slipRatio));
      pressure = Math.max(pressure, ...d.escBrake);
    }
    return {slip, pressure, yawRate: d.yawRate};
  }
  for (const chassis of ['stock', 'track']) for (const mirror of [false, true]) {
    const on = maneuver(chassis, true, mirror), off = maneuver(chassis, false, mirror);
    assert.ok(on.pressure > .2 && on.slip < .13 && Math.abs(on.yawRate) < .01);
    assert.ok(off.slip > 2 * on.slip && off.pressure === 0);
  }
});

function sabine(kmh, scale, setup) {
  const car = createCar(190, kmh / 3.6, setup);
  // Left handwheel degrees every 10 m. Only the throttle reacts to speed.
  const angles = [0, 0, 30, 74, 96, 98, 104, 103, 86, 39, 19, 11, 12, 10];
  for (let tick = 0; tick < 600 && car.s < 312; tick++) {
    const p = (car.s - 190) / 10, i = Math.floor(p);
    const hand = scale * (angles[i] + (angles[i + 1] - angles[i]) * (p - i));
    const steer = wheel(-hand);
    const throttle = Math.min(1, Math.max(0, .275 + .65 * (kmh + 1 - car.speed * 3.6)));
    const invalid = stepCar(car, dt, {steer, handwheelDeg: -hand, throttle}, sample);
    if (invalid) return invalid;
    const d = car.dynamics;
    if (kmh === 60) {
      assert.ok(Math.abs(car.offset) < 3 && car.speed * 3.6 > 59.9);
      assert.ok(d.escCut < .15 && Math.max(...d.escBrake) < .02);
    }
    if (setup?.chassis === 'track') {
      assert.ok(Math.abs(car.offset) < 3.2 && car.speed * 3.6 > kmh - 1);
    }
    for (let j = 0; j < 4; j++) {
      assert.ok(Math.hypot(d.wheelFx[j] / d.wheelLongGrip[j], d.wheelFy[j] / d.wheelGrip[j]) <= 1 + 1e-9);
    }
  }
  assert.ok(car.s >= 312);
  return '';
}

test('Sabine at 60 km/h with simulated T300 steering and pedal inputs', () => {
  assert.equal(sabine(60, 1), '');
  assert.equal(sabine(60, 1, {tuning: {}}), '');
});

test('Sabine A/B with the same wheel trace and speed controller at 70 km/h', () => {
  for (const esp of [true, false]) {
    assert.equal(sabine(70, 1.21, {chassis: 'stock', esp}), '驶出赛道');
    assert.equal(sabine(70, 1.21, {chassis: 'track', esp}), '');
    assert.equal(sabine(70, 1.21, {chassis: 'stock', esp, tuning: {}}), '驶出赛道');
    assert.equal(sabine(70, 1.21, {chassis: 'track', esp, tuning: {}}), '');
  }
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

// Test-only driver. At 10 Hz it chooses keys or a continuous wheel input.
// All motion, including grade, tyre forces and the heading at the wrap,
// must come from stepCar. No teleporting or writing back a desired pose.
function keysFor(c, digital = true) {
  let target = 46;
  for (let m = 0; m <= 280; m += 7.5) {
    const k = Math.abs(sample(c.s + m).curvature);
    target = Math.min(target, Math.sqrt(4 / k + (digital ? 8 : 5) * Math.max(m - 15, 0)));
  }
  const look = Math.max(7, .8 * c.speed);
  const a = sample(c.s + look).heading - sample(c.s).heading;
  const turn = Math.atan2(Math.sin(a), Math.cos(a));
  const error = c.angle + c.offset / look + c.dynamics.slipRatio + .5 * turn;
  return {
    digital, steer: digital ? (Math.abs(error) > .025 ? -Math.sign(error) : 0)
      : -error * (5.46 / look + .003 * c.speed) / .62,
    throttle: Number(c.speed < target), brake: Number(c.speed > target + 1)
  };
}

for (const tuning of [null, {camberF:-1.5, toeR:.08, pressureF:235, tempC:12}]) {
 test('binary inputs complete the circuit and produce a replayable PB ' + (tuning?'(lab)':'(stock)'), () => {
  const c = createCar(undefined, undefined, {tuning});
  let saved, keys, lap;
  const storage = {getItem: () => saved, setItem: (_, data) => { saved = data; }};
  const timer = new Hotlap({length: LENGTH, storage, setup:c.setup});
  timer.reset(c);
  for (let tick = 0; !lap && tick < 1800 / dt; ++tick) {
    if (tick % 6 === 0) keys = keysFor(c);
    const reason = stepCar(c, dt, keys, sample);
    assert.equal(reason, '', `${reason} at ${c.s.toFixed(2)} m`);
    lap = timer.tick(dt, c, reason);
  }
  assert.ok(lap?.pb && !lap.invalid && lap.distance === LENGTH);
  assert.ok(timer.ghost()?.speed > 0);
  const best = new Hotlap({length: LENGTH, storage, setup:c.setup}).best;
  assert.equal(best?.time, lap.time);
  assert.equal(!!best.rows[0].lab, !!tuning);
  if(tuning) assert.ok(saved.length < 3000000);
 });
}

test('both chassis complete the circuit on progressive wheel inputs without ESP', () => {
  for (const chassis of ['stock', 'track']) {
    const car = createCar(undefined, undefined, {chassis, esp: false});
    let input;
    for (let i = 0; i < 1800 / dt && car.s < LENGTH; i++) {
      if (i % 6 === 0) input = keysFor(car, false);
      assert.equal(stepCar(car, dt, input, sample), '');
      assert.equal(car.dynamics.escActive, false);
    }
    assert.ok(car.s >= LENGTH);
  }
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
