// Racing-only longitudinal contact. Force is positive in the wheel's
// forward direction. Torque inputs are expressed as force at the tread.
const {abs, min, max, sign, sqrt, hypot} = Math;
const clamp = (x, lo, hi) => max(lo, min(x, hi));
const four = (v = 0) => [v, v, v, v];
const ratio = (w, v) => clamp((w - v) / max(1.5, abs(v), abs(w)), -1, 1);

// Hypothetical force curve. At a slip of 4%, 9%, 14%, 100% reach
// 65%, 93%, 100% and the sliding limit respectively. Solve at the
// END of the wheel step to avoid oscillations as road speed tends to zero.
function force(s, peak, locked) {
  if (s < .04) return peak * (.65 / .04) * s;
  if (s < .09) return peak * (.65 + .28 * (s - .04) / .05);
  if (s < .14) return peak * (.93 + .07 * (s - .09) / .05);
  return peak + (locked - peak) * min(1, (s - .14) / .86);
}

// Invert q = |w - v| + a * |Fx|, with w = R * omega, by interpolating
// the same knots in q space. a = dt * R² / I. The normalising speed is
// held for one short step. q is monotone even on the falling branch.
function reaction(q, scale, a, peak, locked) {
  const p = abs(q), u = a * peak;
  const first = .04 * scale + .65 * u;
  const second = .09 * scale + .93 * u;
  const third = .14 * scale + u;
  const last = scale + a * locked;
  let f;
  if (p < first) f = .65 * peak * p / first;
  else if (p < second) f = peak * (.65 + .28 * (p - first) / (second - first));
  else if (p < third) f = peak * (.93 + .07 * (p - second) / (third - second));
  else if (p < last) f = peak + (locked - peak) * (p - third) / (last - third);
  else f = locked;
  return sign(q) * f;
}

export class Wheels {
  constructor(setup, speed, radius) {
    this.abs = setup.abs;
    this.radius = radius;
    // Rim, tyre, disc and hub, kg·m². No measured inertia for either kit.
    this.inertia = setup.chassis === 'track' ? 1.08 : 1.24;
    this.speed = four(speed);
    this.omega = four(speed / radius);
    this.slip = four();
    this.lastSlip = four();
    this.release = four();
    this.brakeTorque = four();
    this.sliding = four();
    this.cut = 0;
  }

  get drivenSpeed() { return (this.speed[0] + this.speed[1]) / 2; }

  hold(i, force) {
    this.speed[i] = this.omega[i] = this.slip[i] = this.lastSlip[i] = 0;
    this.release[i] = this.sliding[i] = 0;
    this.brakeTorque[i] = this.radius * abs(force);
    return force;
  }

  // Shared torque cut for an open front differential, separate from ABS.
  // Use the quicker wheel and relax the cut once traction returns.
  traction(dt, enabled) {
    if (!enabled) return this.cut = 0;
    // A wheel recovering from lock travels from negative slip toward zero.
    // Don't interpret this recovery as excessive acceleration under power.
    const k = max(0, this.slip[0], this.slip[1]);
    const last = max(0, this.lastSlip[0], this.lastSlip[1]);
    const rate = clamp(24 * (k - .12), -1.8, 15);
    this.cut = clamp(this.cut + dt * rate + .55 * (k - last), 0, 1);
    return this.cut;
  }

  // Separate increase / hold / dump valves. Brake slip uses local forward
  // speed (including yaw), never the steering target or the track line.
  regulate(i, dt, along, request) {
    if (!this.abs || abs(along) < 2.2 || request <= 1) return 0;
    const direction = -sign(along);
    const k = direction * ratio(this.speed[i], along);
    const trend = direction * (this.slip[i] - this.lastSlip[i]) / dt;
    const forecast = k + clamp(.009 * trend, -.05, .06);
    const rate = forecast > .145 ? -min(16, 4 + 55 * (forecast - .145)) :
      forecast < .105 ? 3.5 : 0;
    return clamp(this.release[i] - rate * dt, 0, 1);
  }

  step(i, dt, along, across, capacity, lateralUse, drive, drag, brake, commit = true) {
    const old = this.speed[i], r = this.radius;
    const a = dt * r * r / this.inertia;
    const peak = capacity * sqrt(max(0, 1 - .88 * lateralUse ** 2));
    // A fully sliding patch resists the direction of travel. This also
    // removes artificial steering authority from a locked front tyre.
    const locked = .79 * capacity * (drive || abs(old) > abs(along) ? 1 :
      abs(along) / max(.1, hypot(along, across)));
    const scale = max(1.5, abs(along), abs(old), 1.2 * a * (peak - locked));
    const free = old + a * drive;
    const release = this.regulate(i, dt, along, brake);
    const hydraulic = brake * (1 - release);
    const counter = -sign(along) * force(abs(along) / scale, peak, locked);
    // Solve the stopped-wheel constraint first. A brake may hold a wheel
    // stationary but can never drive it backwards through zero.
    const holding = free / a - counter;
    const torque = clamp(holding, -drag - hydraulic, drag + hydraulic);
    const stuck = abs(holding) <= drag + hydraulic;
    const fx = stuck ? counter : reaction(free - a * torque - along, scale, a, peak, locked);
    if (!commit) return fx;
    const next = stuck ? 0 : free - a * (torque + fx);
    this.lastSlip[i] = this.slip[i];
    this.speed[i] = next;
    this.omega[i] = next / r;
    this.slip[i] = ratio(next, along);
    this.release[i] = release;
    this.brakeTorque[i] = r * max(0, abs(torque) - drag);
    const fade = clamp((abs(this.slip[i]) - .14) / .72, 0, 1);
    this.sliding[i] = fade * fade * (3 - 2 * fade);
    return fx;
  }
}
