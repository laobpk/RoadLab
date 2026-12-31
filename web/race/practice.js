import {steeringProfile} from './controls.js';
import {advanceVehicle} from '../drive_dynamics.js';
import {createCar, stepCar} from './driving.js';
import {sample} from './track.js';
import {updateEngine} from './powertrain.js';

export const preset = {mode: 't300', rotation: 1080, range: 1080, curve: 1, gain: 1, steer: {dz: .012}};
export const wheel = degrees => Math.sign(degrees) * steeringProfile(preset).magnitude(Math.abs(degrees) / 540);

// Left handwheel degrees every 10 m, starting at 190 m. Only the throttle
// reacts to speed. The fixed trace is valid up to the 312 m exit gate.
const angles = [0, 0, 30, 74, 96, 98, 104, 103, 86, 39, 19, 11, 12, 10];
export function sabineInput(car, kmh, scale = 1) {
  const p = (car.s - 190) / 10, i = Math.floor(p);
  const hand = scale * (angles[i] + (angles[i + 1] - angles[i]) * (p - i));
  const throttle = Math.min(1, Math.max(0, .275 + .65 * (kmh + 1 - car.speed * 3.6)));
  return {steer: wheel(-hand), handwheelDeg: -hand, throttle};
}

// Isolated teaching runs. No inputs, storage, timer, renderer or FFB.
// The same reference handwheel trace is exercised by the stint tests.
const dt = 1 / 60;
const cold = {chassis:'stock', tuning:{}, dynamicTyres:true, suspension:{}};
function corner(balanced) {
  const setup = balanced ? {...cold, suspension:{barF:7.2, barR:12.4}} : cold;
  const car = createCar(190, 60/3.6, setup), rows = [];
  const record = () => ({s:car.s, offset:car.offset});
  rows.push(record());
  while (car.s < 312 && rows.length < 600) {
    const invalid = stepCar(car, dt, sabineInput(car, 60), sample);
    const a = rows.at(-1), b = record();
    if (invalid || b.s >= 312) {
      const gap = p => sample(p.s).width/2 - p.offset;
      const t = invalid ? gap(a)/(gap(a)-gap(b)) : (312-a.s)/(b.s-a.s);
      rows.push({s:a.s+t*(b.s-a.s), offset:a.offset+t*(b.offset-a.offset), off:!!invalid});
      break;
    }
    rows.push(b);
  }
  return rows;
}
function stop(abs) {
  const d = createCar(0, 100/3.6, {...cold, wheels:true, abs, esp:false}).dynamics;
  const rows = [];
  for (let i=0; i<=360; i++) {
    rows.push({s:d.bodyDistance, kmh:d.v*3.6, wheel:d.wheels.speed[0]*3.6});
    if (d.v === 0) break;
    updateEngine(d, dt, 0, 1, 0);
    advanceVehicle(d, dt, 0, 0, 1, null, false, 'sport', 'flat');
  }
  return rows;
}

const demos = new Map();
export function practice(name) {
  if (!demos.has(name)) {
    const run = name === 'corner' ? corner : stop;
    demos.set(name, [run(false), run(true)]);
  }
  return demos.get(name);
}
