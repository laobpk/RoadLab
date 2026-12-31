import test from 'node:test';
import assert from 'node:assert/strict';
import {keysFor, sabineInput} from './race_test_inputs.mjs';
import {advanceVehicle} from './web/drive_dynamics.js';
import {createCar, stepCar} from './web/race/driving.js';
import {dynamicGroups, groupsOf} from './web/race/instruments.js';
import {normalizeSuspension} from './web/race/suspension.js';
import {trackAir} from './web/race/powertrain.js';
import {Hotlap, atDistance} from './web/race/timing.js';
import {LENGTH, sample} from './web/race/track.js';

const dt = 1 / 60;
const trace = (row, group) => dynamicGroups[group].map(m => m.get(row));
const report = (label, data) => {
  if (process.env.RACE_REPORT) console.log(label, JSON.stringify(data, (_, value) =>
    typeof value === 'number' ? +value.toFixed(3) : value));
};

// Two uninterrupted laps with the same 10 Hz continuous-input driver. Its
// line and speed adapt, so this run measures thermal history, not lap gain.
function stint(setup) {
  const car = createCar(undefined, undefined, setup);
  const records = new Map();
  const storage = {getItem: k => records.get(k), setItem: (k, v) => records.set(k, v)};
  const timer = () => new Hotlap({length: LENGTH, setup: car.setup, storage});
  const clock = timer();
  clock.reset(car);
  const laps = [];
  let input;
  for (let tick = 0; laps.length < 2 && tick < 3600 / dt; ++tick) {
    if (tick % 6 === 0) input = keysFor(car, false);
    const reason = stepCar(car, dt, input, sample);
    assert.equal(reason, '', `${reason} at ${car.s.toFixed(2)} m`);
    const lap = clock.tick(dt, car, reason);
    if (lap) {
      assert.equal(lap.invalid, '');
      laps.push(lap);
    }
  }
  assert.equal(laps.length, 2);
  assert.deepEqual(laps[0].rows.at(-1).lab, laps[1].rows[0].lab);
  // Match the existing single-lap storage budget, including all wheel traces.
  const chars = records.get(clock.key).length;
  assert.ok(chars < 3000000);
  const saved = timer().best;
  assert.equal(saved?.time, Math.min(...laps.map(lap => lap.time)));
  const columns = Object.values(groupsOf(car.setup)).flat();
  assert.equal(columns.length, setup.suspension ? 72 : 52);
  assert.equal(saved.rows.length, clock.best.rows.length);
  for (const i of [0, saved.rows.findIndex(row => row.s >= 250), saved.rows.length - 1]) {
    for (const metric of columns) {
      const error = metric.get(saved.rows[i]) - metric.get(clock.best.rows[i]);
      assert.ok(Math.abs(error) <= .5 / metric.scale + 1e-9, metric.key);
    }
  }
  const label = setup.chassis + (setup.suspension ? ' suspension' : '');
  report(label + ' PB', {chars});
  for (const [i, lap] of laps.entries()) {
    const finish = atDistance(lap, LENGTH);
    const initial = trace(lap.rows[0], '轮胎磨损'), wearPct = trace(finish, '轮胎磨损');
    report(label + ' lap ' + (i + 1), {
      seconds: lap.time, treadC: trace(finish, '胎面温度'), coreC: trace(finish, '胎体温度'),
      kPa: trace(finish, '热态胎压'), wearPct, gripPct: trace(finish, '抓地倍率')
    });
    assert.ok(wearPct.every((x, w) => x > initial[w] && x < 100));
  }
  const cold = atDistance(laps[0], 250), warm = atDistance(laps[1], 250);
  for (const group of ['胎面温度', '胎体温度', '热态胎压', '轮胎磨损']) {
    const a = trace(cold, group), b = trace(warm, group);
    assert.ok(b.every((x, i) => x > a[i]), group);
  }
  return laps[0].rows.at(-1);
}

// Refit only the thermal and wear state on a fresh car. This holds initial
// speed, position, yaw, steering, slip memory and powertrain constant. Use
// the same 60 km/h pedal controller and handwheel-vs-distance trace within
// each chassis. The track kit needs a slightly smaller input to stay inside.
function sabine(setup, history, scale = setup.chassis === 'stock' ? 1 : .95) {
  const car = createCar(190, 60 / 3.6, setup), d = car.dynamics;
  if (history) {
    d.tyres.treadC = trace(history, '胎面温度');
    d.tyres.coreC = trace(history, '胎体温度');
    d.tyres.wear = trace(history, '轮胎磨损').map(p => p / 100);
  }
  d.tyres?.refresh(trackAir(car.setup.tuning, sample(190).y).kpa);
  let yaw250, kmh250, offset280, exitOffset = null, peakG = 0, firstOff = null;
  let camberFR250, toeFR250;
  for (let tick = 0; car.s < 312 && tick < 600; ++tick) {
    const s = car.s, yaw = d.yawRate, speed = car.speed, offset = car.offset;
    const camber = d.suspension?.camber[1], toe = d.suspension?.toe[1];
    const reason = stepCar(car, dt, sabineInput(car, 60, scale), sample);
    // Retain the original handwheel trace even when it runs wide. Stop at
    // the road edge so a grass excursion cannot bias the 312 m comparison.
    if (reason && setup.suspension) {
      assert.equal(reason, '驶出赛道');
      const clearance = sample(s).width / 2 - Math.abs(offset);
      const overshoot = Math.abs(car.offset) - sample(car.s).width / 2;
      firstOff = s + (car.s - s) * clearance / (clearance + overshoot);
      break;
    }
    assert.equal(reason, '');
    const at = (gate, a, b) => a + (b - a) * (gate - s) / (car.s - s);
    if (s < 250 && car.s >= 250) {
      yaw250 = at(250, yaw, d.yawRate) * 180 / Math.PI;
      kmh250 = at(250, speed, car.speed) * 3.6;
      if (d.suspension) {
        camberFR250 = at(250, camber, d.suspension.camber[1]) * 180 / Math.PI;
        toeFR250 = at(250, toe, d.suspension.toe[1]) * 180 / Math.PI;
      }
    }
    if (s < 280 && car.s >= 280) offset280 = at(280, offset, car.offset);
    if (car.s >= 312) exitOffset = at(312, offset, car.offset);
    peakG = Math.max(peakG, -d.lateral / 9.81);
  }
  assert.ok(Number.isFinite(offset280) && Math.abs(kmh250 - 60) < 1.5 && yaw250 < 0);
  assert.ok(Number.isFinite(exitOffset) || firstOff > 280);
  return {kmh250, yaw250, camberFR250, toeFR250, offset280, exitOffset, firstOff, peakG};
}

// Move stiffness from one anti-roll bar to the other without changing the
// combined wheel rate. Compare load transfer on a level, smooth skidpad.
function balance(chassis, shift) {
  const {barF, barR} = normalizeSuspension(chassis);
  const suspension = {barF: barF + shift, barR: barR - shift};
  const {dynamics: d} = createCar(0, 60 / 3.6, {chassis, tuning: {}, dynamicTyres: true, suspension, esp: false});
  let front = 0, rear = 0, yaw = 0, roll = 0, kmh = 0, residual = 0, count = 0;
  for (let i = 0; i < 8 / dt; ++i) {
    const time = i * dt;
    const throttle = Math.min(1, Math.max(0, .2 + .5 * (60 - d.v * 3.6)));
    const steer = time < 5 ? -.145 * Math.min(1, time) : 0;
    advanceVehicle(d, dt, steer, throttle, 0, null, false, 'sport', 'flat');
    if (time >= 3 && time < 5) {
      const [fl, fr, rl, rr] = d.wheelLoad;
      front += fr - fl;
      rear += rr - rl;
      yaw += d.yawRate;
      roll += d.roll;
      kmh += d.v * 3.6;
      count++;
    }
    if (time >= 6.5) residual = Math.max(residual, Math.abs(d.yawRate));
  }
  assert.ok(front > 0 && rear > 0 && Math.abs(kmh / count - 60) < 1);
  assert.ok(residual < .01, 'residual yaw rate after returning the wheel to centre');
  const deg = 180 / Math.PI;
  return {...suspension, kmh: kmh / count, frontPct: 100 * front / (front + rear),
    yawDegS: deg * yaw / count, rollDeg: deg * roll / count, residualDegS: deg * residual};
}

test('stock cold tyres can clear Sabine with either more lock or a rearward bar adjustment', () => {
  const setup = {chassis: 'stock', tuning: {}, esp: true, dynamicTyres: true, suspension: {}};
  const {barF, barR} = normalizeSuspension('stock');
  const moreLock = sabine(setup, null, 1.06);
  const rearward = sabine({...setup, suspension: {barF: barF - 4, barR: barR + 4}});
  report('stock suspension Sabine alternatives', {moreLock, rearward});
  for (const result of [moreLock, rearward]) assert.equal(result.firstOff, null);
});

for (const chassis of ['stock', 'track']) {
  test(chassis + ' tyres persist through T13 and change the matched Sabine response', () => {
    const setup = {chassis, tuning: {}, esp: true, dynamicTyres: true};
    const history = stint(setup);
    const fixed = sabine({...setup, dynamicTyres: false});
    const cold = sabine(setup), warm = sabine(setup, history);
    report(chassis + ' Sabine', {fixed, cold, warm});
    // Left turns have negative yaw. Larger offsets mean running wider.
    assert.ok(cold.yaw250 > fixed.yaw250 && cold.yaw250 > warm.yaw250);
    assert.ok(cold.exitOffset > warm.exitOffset + .1);
    assert.ok(cold.peakG < warm.peakG);
  });

  test(chassis + ' suspension survives two full laps and changes matched cold and warm cornering', () => {
    const base = {chassis, tuning: {}, esp: true, dynamicTyres: true};
    const active = {...base, suspension: {}};
    const history = stint(active);
    // Both warm cars start on the exact same tyre state from this stint.
    for (const state of [null, history]) {
      const before = sabine(base, state), after = sabine(active, state);
      report(chassis + ' suspension Sabine ' + (state ? 'warm' : 'cold'), {before, after});
      assert.ok(Math.abs(before.kmh250 - after.kmh250) < 1);
      assert.ok(Math.abs(before.offset280 - after.offset280) > .01);
    }
  });

  test(chassis + ' anti-roll balance redistributes axle loads and yaw settles after release', () => {
    const rear = balance(chassis, -4), base = balance(chassis, 0), front = balance(chassis, 4);
    report(chassis + ' bar balance', {rear, base, front});
    assert.ok(rear.frontPct < base.frontPct && base.frontPct < front.frontPct);
    assert.ok(Math.abs(front.yawDegS - rear.yawDegS) > .1);
  });
}
