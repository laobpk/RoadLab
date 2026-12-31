import {sample} from './web/race/track.js';
export {preset, wheel, sabineInput} from './web/race/practice.js';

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
