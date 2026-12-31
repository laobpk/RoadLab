// Estimated wheel rates and alignment gradients. Travel is relative to
// static ride height. Front and rear wheels have independent travel.
import {setups} from '../drive_dynamics.js';
import {normalizeTune, trackKit} from './tuning.js';

const pair = (key, group, label, unit, min, max, step, stock, track = stock) =>
  ['F','R'].map((axle,i) => Object.freeze({
    key: key + axle, group, label: (i ? '后' : '前') + label, unit, min, max, step,
    stock: stock[i], track: track[i]
  }));
const barRates = kit => kit.bar.map(k => k / 1000);
export const suspensionFields = Object.freeze([
  ...pair('bar','悬架','防倾杆刚度','N/mm',0,28,.1,barRates(setups.sport),barRates(trackKit)),
  ...pair('camberGain','随动定位','外倾变化','°/50 mm',-2.5,.5,.05,[-.85,-1.25]),
  ...pair('toeGain','随动定位','束角变化','°/50 mm',-.25,.25,.01,[-.04,.07]),
  ...pair('bump','减振器','低速压缩','%',45,140,1,[90,90]),
  ...pair('rebound','减振器','低速回弹','%',60,180,1,[112,112]),
  ...pair('fastBump','减振器','高速压缩','%',30,125,1,[62,60],[72,70]),
  ...pair('fastRebound','减振器','高速回弹','%',35,135,1,[80,78],[90,88])
]);
export const normalizeSuspension = (chassis, raw) => normalizeTune(chassis, raw, suspensionFields);

// Approximate a parallel wheel-travel test with a constant local gradient.
// Only the kinematic fit stops at +/-80 mm. The bump stops still see full travel.
export function alignment(tune, suspension, axle, travelMm) {
  const u = Math.max(-80, Math.min(80, travelMm)) / 50;
  return {
    camber: tune['camber' + axle] + u * suspension['camberGain' + axle],
    toe: tune['toe' + axle] + u * suspension['toeGain' + axle]
  };
}

// Signed force on the sprung mass. The two slopes join continuously.
// Beyond ordinary kerb speeds the last term provides impact damping.
export function damperForce(tune, suspension, axle, speed) {
  const low = suspension[(speed < 0 ? 'rebound' : 'bump') + axle];
  const fast = suspension[(speed < 0 ? 'fastRebound' : 'fastBump') + axle];
  const v = Math.abs(speed), first = Math.min(.1, v), impact = Math.max(0, v - .55);
  const force = tune['damper' + axle] * .01 * (low * first + fast * (v - first));
  return Math.sign(speed) * (force + 3000 * impact * impact / (impact + .25));
}

const rad = Math.PI / 180;
const four = () => [0, 0, 0, 0];
export class Suspension {
  constructor({tuning, suspension}) {
    this.tune = tuning;
    this.settings = suspension;
    this.camber = four();
    this.toe = four();
    this.speed = four();
    this.damperForce = four();
    this.barForce = four();
    for (let i = 0; i < 4; i++) this.locate(i, 0, 0);
  }

  locate(i, travel, roll) {
    const angles = alignment(this.tune, this.settings, i < 2 ? 'F' : 'R', travel * 1000);
    // Local positive camber = top out. Positive roll lifts the right
    // side and leans both wheel tops left. Toe is positive inward.
    this.camber[i] = angles.camber * rad + (i % 2 ? -roll : roll);
    this.toe[i] = angles.toe * rad;
  }

  forces(i, speed, differential) {
    const axle = i < 2 ? 'F' : 'R';
    this.speed[i] = speed;
    this.damperForce[i] = damperForce(this.tune, this.settings, axle, speed);
    this.barForce[i] = this.settings['bar' + axle] * 1000 * differential;
  }
}
