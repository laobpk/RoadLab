import test from 'node:test';
import assert from 'node:assert/strict';
import {keysFor, sabineInput} from './race_test_inputs.mjs';
import {createCar, stepCar} from './web/race/driving.js';
import {dynamicGroups} from './web/race/instruments.js';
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
  // Match the existing single-lap storage budget, including all 52 channels.
  const chars = records.get(clock.key).length;
  assert.ok(chars < 3000000);
  const saved = timer().best;
  assert.equal(saved?.time, Math.min(...laps.map(lap => lap.time)));
  for (const metric of dynamicGroups['轮胎磨损']) {
    const error = metric.get(saved.rows.at(-1)) - metric.get(clock.best.rows.at(-1));
    assert.ok(Math.abs(error) <= .5 / metric.scale + 1e-9);
  }
  report(setup.chassis + ' PB', {chars});
  for (const [i, lap] of laps.entries()) {
    const finish = atDistance(lap, LENGTH);
    const initial = trace(lap.rows[0], '轮胎磨损'), wearPct = trace(finish, '轮胎磨损');
    report(setup.chassis + ' lap ' + (i + 1), {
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
function sabine(setup, history) {
  const car = createCar(190, 60 / 3.6, setup), d = car.dynamics;
  if (history) {
    d.tyres.treadC = trace(history, '胎面温度');
    d.tyres.coreC = trace(history, '胎体温度');
    d.tyres.wear = trace(history, '轮胎磨损').map(p => p / 100);
  }
  d.tyres?.refresh(trackAir(car.setup.tuning, sample(190).y).kpa);
  const scale = setup.chassis === 'stock' ? 1 : .95;
  let yaw250, kmh250, exitOffset, peakG = 0;
  for (let tick = 0; car.s < 312 && tick < 600; ++tick) {
    const s = car.s, yaw = d.yawRate, speed = car.speed, offset = car.offset;
    assert.equal(stepCar(car, dt, sabineInput(car, 60, scale), sample), '');
    const at = (gate, a, b) => a + (b - a) * (gate - s) / (car.s - s);
    if (s < 250 && car.s >= 250) {
      yaw250 = at(250, yaw, d.yawRate) * 180 / Math.PI;
      kmh250 = at(250, speed, car.speed) * 3.6;
    }
    if (car.s >= 312) exitOffset = at(312, offset, car.offset);
    peakG = Math.max(peakG, -d.lateral / 9.81);
  }
  assert.ok(car.s >= 312 && Math.abs(kmh250 - 60) < 1.5 && yaw250 < 0);
  return {kmh250, yaw250, exitOffset, peakG};
}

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
}
