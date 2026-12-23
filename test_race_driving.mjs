import test from 'node:test';
import assert from 'node:assert/strict';
import {createCar, stepCar, VERGE} from './web/race/driving.js';
import {createControls} from './web/race/controls.js';
import {LENGTH, sample} from './web/race/track.js';
import {Hotlap} from './web/race/timing.js';

const dt = 1 / 60;
const straight = () => ({width: 10, heading: 0, curvature: 0, grade: 0});
function run(car, ticks, input, sample = straight) {
  for (let i = 0; i < ticks; ++i) assert.equal(stepCar(car, dt, input, sample), '');
  return car;
}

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
    assert.equal(c.dynamics.friction, .96);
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
