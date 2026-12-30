import {steeringProfile} from './web/race/controls.js';
import {sample} from './web/race/track.js';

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

// Test-only driver. At 10 Hz it chooses keys or a continuous wheel input.
// All motion, including grade, tyre forces and the heading at the wrap,
// must come from stepCar. No teleporting or writing back a desired pose.
export function keysFor(c, digital = true) {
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
