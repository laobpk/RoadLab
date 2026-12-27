import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceVehicle, airDensity, engineTorqueAt, resetDynamics, roadSpec, selectChassis
} from './web/drive_dynamics.js';
import {createEngine, engineReference, updateEngine, trackAir} from './web/race/powertrain.js';
import {createCar, stepCar} from './web/race/driving.js';
import {sample} from './web/race/track.js';
import {normalizeTune} from './web/race/tuning.js';

const spec = selectChassis('2025');
const close = (x, y, tolerance = 1e-9) => assert.ok(Math.abs(x - y) <= tolerance, x + ' vs ' + y);
const engine = (settings, rpm = spec.powerRpm) =>
  ({rpm, raceEngine: createEngine(normalizeTune('stock', settings))});
function steady(settings, rpm, gas = 1) {
  const d = engine(settings, rpm);
  updateEngine(d, 15, gas);
  return d.raceEngine;
}

test('the reference charge preserves the steady torque curve at matched rpm and load', () => {
  for (const rpm of [820, 1450, 1800, 3200, 5500, 6200]) {
    for (const gas of [0, .25, .75, 1]) close(steady({}, rpm, gas).powerFactor, 1);
  }
  const e = steady({});
  close(e.boostBar, engineReference.boostBar);
  close(e.manifoldKpa, 219.3);
  close(e.chargeC, 48.518, .001);
  close(e.density, 1.19857, .00001);
  const off = steady({boostBar: 0});
  close(off.chargeC, 20);
  close(off.manifoldKpa, 99.3);
  assert.ok(off.powerFactor < .51);
});

test('Nordschleife elevation changes drag and charge without accumulating pressure drift', () => {
  const c=createCar(0,20,{tuning:{}}), d=c.dynamics;
  const air=trackAir(engineReference,sample(0).y);
  stepCar(c,1/60,{throttle:1},sample);
  close(air.kpa,94.265,.001);
  close(d.raceEngine.density,air.density);
  close(air.density,airDensity({...engineReference,kpa:air.kpa}));
  close(d.aeroN,.5*air.density*roadSpec.area*roadSpec.cd*400);
  const dyno=engine({});
  updateEngine(dyno,15,1,0,620);
  const top=dyno.raceEngine.powerFactor;
  updateEngine(dyno,15,1,0,335);
  assert.ok(dyno.raceEngine.powerFactor>top && dyno.raceEngine.density>air.density);
  updateEngine(dyno,15,1,0,620);
  close(dyno.raceEngine.powerFactor,top);
  updateEngine(dyno,15,1,0,0);
  close(dyno.raceEngine.powerFactor,1);
});

test('spool is time-based per car, with pressure decay on lift or brake override', () => {
  const a = engine(), b = engine();
  updateEngine(a, .16, 1);
  close(a.raceEngine.boostBar, 1.2 * (1 - Math.exp(-1)));
  assert.ok(a.raceEngine.powerFactor < 1);
  close(b.raceEngine.boostBar, 0);
  for (let i = 0; i < 16; i++) updateEngine(b, .01, 1);
  close(a.raceEngine.boostBar, b.raceEngine.boostBar);
  updateEngine(a, .09, 1, 1);
  updateEngine(b, .09, 0);
  close(a.raceEngine.boostBar, 1.2 * (1 - Math.exp(-1)) / Math.E);
  close(a.raceEngine.boostBar, b.raceEngine.boostBar);
  assert.ok(a.raceEngine.powerFactor <= 1);
  const road = {dragFactor: .6};
  updateEngine(road, 1, 1);
  assert.deepEqual(road, {dragFactor: .6});
});

test('total moist density sets drag, dry charge sets output and pressure losses cost torque', () => {
  const hot = {tempC: 35, rh: 100}, dry = steady({...hot, rh: 0}), humid = steady(hot);
  close(humid.density, airDensity({...engineReference, ...hot}));
  assert.ok(humid.density < dry.density);
  assert.ok(humid.powerFactor / dry.powerFactor < humid.density / dry.density);
  assert.ok(steady({tempC: -10}).powerFactor > dry.powerFactor);
  assert.ok(steady({kpa: 80}).powerFactor < 1);
  close(steady({intakeKpa: 10}).powerFactor, 211.3 / 219.3);
  const loss = (1 - steady({exhaustKpa: 50}).powerFactor) * engineTorqueAt(spec.powerRpm);
  close(loss, 35000 * .001969 / (4 * Math.PI));
});

test('a low-boost tune cannot lose torque as the high-speed pedal map saturates', () => {
  const output = gas => {
    const d = engine({boostBar: 0}, 4500);
    d.v = 120 / 3.6;
    updateEngine(d, 15, gas);
    return Math.min(gas, roadSpec.fullLoadFactor) * d.raceEngine.powerFactor;
  };
  assert.ok(output(.75) < output(.9));
  close(output(.9), output(1));
});

function pull(settings, seconds, hz = 60) {
  const d = resetDynamics({x: 0, z: 0, yaw: 0, v: 0, gear: 1, steer: 0, raceHandling: true,
    dryLaunchGrip: 1.027, dryLateralGrip: 1.12, ...engine(settings)});
  let zero100, peakKw = 0, maxTorque = 0;
  for (let i = 0; i < seconds * hz; i++) {
    const v = d.v;
    updateEngine(d, 1 / hz, 1);
    advanceVehicle(d, 1 / hz, 0, 1, 0, null, false, 'sport', 'flat');
    if (v < 100 / 3.6 && d.v >= 100 / 3.6) zero100 = (i + (100 / 3.6 - v) / (d.v - v)) / hz;
    const {density, powerFactor} = d.raceEngine;
    const kw = d.wheelTorque * d.v / (spec.radius * 1000 * roadSpec.efficiency);
    close(d.aeroN, .5 * density * roadSpec.area * roadSpec.cd * v ** 2);
    assert.ok(kw <= spec.maxPowerKw * powerFactor + 1e-6);
    assert.ok(d.engineTorque <= Math.min(spec.maxTorqueNm * powerFactor, 420 * d.clutch) + 1e-6);
    peakKw = Math.max(kw, peakKw);
    maxTorque = Math.max(d.engineTorque, maxTorque);
  }
  return {zero100, peakKw, maxTorque, kmh: d.v * 3.6};
}

test('ambient and turbo reach the gearbox, retaining the clutch and 215 km/h governor', () => {
  const base = pull({}, 16), low = pull({boostBar: 0}, 16);
  close(base.zero100, 6.9, .03);
  close(pull({}, 8, 120).zero100, base.zero100, .02);
  assert.ok(low.zero100 > base.zero100 + 3 && low.peakKw < 100);
  const high = pull({tempC: -10, rh: 0, kpa: 105, boostBar: 1.6, intakeKpa: 0, exhaustKpa: 0}, 35);
  assert.ok(high.peakKw > 187 && high.zero100 < base.zero100);
  close(high.maxTorque, 420);
  close(high.kmh, 215, .001);
  const thin = pull({tempC: 45, rh: 100, kpa: 75, boostBar: 0, intakeKpa: 10, exhaustKpa: 50}, 25);
  assert.ok(thin.zero100 > low.zero100 && thin.kmh < 130);
});
