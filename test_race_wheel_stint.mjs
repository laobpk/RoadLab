import test from 'node:test';
import assert from 'node:assert/strict';
import {keysFor, wheel} from './race_test_inputs.mjs';
import {advanceVehicle} from './web/drive_dynamics.js';
import {createCar, stepCar} from './web/race/driving.js';
import {groupsOf} from './web/race/instruments.js';
import {updateEngine} from './web/race/powertrain.js';
import {Hotlap} from './web/race/timing.js';
import {LENGTH, sample} from './web/race/track.js';

const dt = 1 / 60;
const setup = chassis => ({chassis, tuning: {}, dynamicTyres: true, suspension: {},
  wheels: true, abs: true, esp: true});
function report(label, data) {
  if (process.env.RACE_REPORT) console.log(label, JSON.stringify(data, (_, x) =>
    typeof x === 'number' ? +x.toFixed(3) : x));
}

// Level, smooth, dry surface at sea level. Use a fresh car per run. ESP
// stays off during braking so yaw correction cannot masquerade as ABS.
function bench(chassis, kmh, abs, esp = false) {
  const {dynamics: d} = createCar(0, kmh / 3.6, {...setup(chassis), abs, esp});
  assert.ok(d.wheels && d.tyres && d.suspension);
  return {d, step(gas, brake, hand = 0) {
    updateEngine(d, dt, gas, brake, 0);
    advanceVehicle(d, dt, wheel(hand), gas, brake, null, false, 'sport', 'flat');
    if (!esp) assert.ok(!d.escActive && d.escCut === 0);
    assert.ok(d.wheels.slip.every(x => Math.abs(x) <= 1));
    assert.ok(d.wheels.release.every(x => x >= 0 && x <= 1));
    assert.ok(d.wheels.brakeTorque.every(x => Number.isFinite(x) && x >= 0));
  }};
}

function launch(chassis, esp) {
  const {d, step} = bench(chassis, 0, true, esp);
  let front = 0, rear = 0, peakRpm = 0, spinSeconds = 0, peakCut = 0;
  for (let tick = 0; tick < 20 / dt; ++tick) {
    const before = d.v * 3.6;
    step(1, 0);
    assert.ok(d.wheels.release.every(x => x === 0));
    peakCut = Math.max(peakCut, d.escCut);
    peakRpm = Math.max(peakRpm, d.rpm);
    // Time above +20% slip over the full launch. Start peak comparisons
    // at 10 km/h to exclude regularisation around standstill.
    if (Math.max(d.wheels.slip[0], d.wheels.slip[1]) > .2) spinSeconds += dt;
    const after = d.v * 3.6;
    if (after >= 10) {
      front = Math.max(front, d.wheels.slip[0], d.wheels.slip[1]);
      rear = Math.max(rear, d.wheels.slip[2], d.wheels.slip[3]);
    }
    if (after >= 100) return {seconds: (tick + (100 - before) / (after - before)) * dt,
      peakRpm, spinSeconds, peakCutPct: 100 * peakCut, frontSpinPct: 100 * front, rearSpinPct: 100 * rear};
  }
  assert.fail('Failed to reach 100 km/h');
}

function stop(chassis, abs, turn) {
  const {d, step} = bench(chassis, 100, abs);
  let peakRelease = 0, lockSeconds = 0;
  for (let tick = 1; tick <= 10 / dt; ++tick) {
    // Apply steering after initial brake build, then compare at equal time.
    const hand = turn ? 42 * Math.max(0, Math.min(1, (tick - 18) / 18)) : 0;
    step(0, 1, hand);
    peakRelease = Math.max(peakRelease, ...d.wheels.release);
    // Count time with either front wheel near lock at >36 km/h. Ignore
    // deliberate low-speed cut-out as the car comes to rest.
    if (d.v > 10 && Math.min(d.wheels.slip[0], d.wheels.slip[1]) <= -.95) lockSeconds += dt;
    if (turn && tick === 66) {
      return {rightM: d.x, yawDeg: d.yaw * 180 / Math.PI, lockSeconds, peakReleasePct: peakRelease * 100};
    }
    if (!turn && d.v === 0) {
      assert.ok(Math.abs(d.x) < 1e-6);
      const metres = d.bodyDistance;
      // Hold for half a second, then release. No residual wheel spin or
      // ABS cycling should restart the stopped car on level ground.
      for (let frame = 0; frame < 60; ++frame) {
        step(0, frame < 30 ? 1 : 0);
        assert.equal(d.bodyDistance, metres);
        assert.ok(d.wheels.speed.every(x => x === 0) && d.wheels.release.every(x => x === 0));
      }
      return {metres, lockSeconds, peakReleasePct: peakRelease * 100};
    }
  }
  assert.fail('Full braking did not stop the car');
}

for (const chassis of ['stock', 'track']) {
  test(chassis + ' front-drive traction control reduces wheelspin within the engine speed limit', () => {
    const on = launch(chassis, true), off = launch(chassis, false);
    report(chassis + ' launch', {on, off});
    assert.ok(on.peakRpm <= 6600 && off.peakRpm <= 6600);
    assert.ok(on.peakCutPct > 0 && off.peakCutPct === 0);
    assert.ok(on.frontSpinPct > on.rearSpinPct && off.frontSpinPct > off.rearSpinPct);
    assert.ok(on.frontSpinPct < off.frontSpinPct);
    assert.ok(on.spinSeconds < off.spinSeconds);
  });

  test(chassis + ' ABS controls front lock and preserves steering', () => {
    const on = stop(chassis, true, false), off = stop(chassis, false, false);
    const turnOn = stop(chassis, true, true), turnOff = stop(chassis, false, true);
    report(chassis + ' flat', {on, off, turnOn, turnOff});
    assert.ok(on.peakReleasePct > 0 && off.peakReleasePct === 0);
    assert.ok(on.lockSeconds < off.lockSeconds);
    assert.ok(on.metres > 0 && on.metres < off.metres);
    assert.ok(turnOn.peakReleasePct > 0 && turnOff.peakReleasePct === 0);
    assert.ok(turnOn.rightM > 0 && turnOn.rightM > turnOff.rightM);
    assert.ok(turnOn.yawDeg > 0 && turnOn.yawDeg > turnOff.yawDeg);
  });

  test(chassis + ' ABS, thermal tyres and suspension complete a clean Nordschleife lap with a reloadable PB', () => {
    const car = createCar(undefined, undefined, setup(chassis));
    const columns = Object.values(groupsOf(car.setup)).flat();
    assert.equal(columns.length, 88);
    const records = new Map();
    const storage = {getItem: k => records.get(k), setItem: (k, v) => records.set(k, v)};
    const timer = () => new Hotlap({length: LENGTH, setup: car.setup, storage});
    const clock = timer();
    clock.reset(car);
    let input, lap, absFrames = 0;
    for (let tick = 0; !lap && tick < 1800 / dt; ++tick) {
      if (tick % 6 === 0) input = keysFor(car, false);
      const reason = stepCar(car, dt, input, sample);
      assert.equal(reason, '', reason + ' at ' + car.s.toFixed(2) + ' m');
      if (car.dynamics.wheels.release.some(x => x > 0)) absFrames++;
      lap = clock.tick(dt, car, reason);
      assert.equal(clock.invalid, '');
    }
    assert.ok(lap && !lap.invalid && lap.pb && clock.stored);
    assert.ok(absFrames > 0);
    const saved = timer().best;
    assert.equal(saved?.time, lap.time);
    assert.equal(saved.rows.length, lap.rows.length);
    assert.equal(saved.rows.at(-1).s, LENGTH);
    for (let i = 0; i < lap.rows.length; ++i) {
      const a = saved.rows[i], b = lap.rows[i];
      assert.equal(a.lab.length, 88);
      for (const metric of columns) {
        const error = metric.get(a) - metric.get(b);
        assert.ok(Math.abs(error) <= .5 / metric.scale + 1e-9, metric.key);
      }
    }
    report(chassis + ' wheel PB', {seconds: lap.time, rows: saved.rows.length,
      chars: records.get(clock.key).length, absFrames});
  });
}
