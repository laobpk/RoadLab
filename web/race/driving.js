// Race coordinates are continuous horizontal metres. The driver's right is
// positive for offset, steering and yaw. The map's heading increases LEFT.
import {advanceVehicle, resetDynamics, selectChassis, vehicleSpecs} from '../drive_dynamics.js';
import {raceSetup, trackKit} from './setup.js';
import {createKit} from './contact.js';
import {createEngine, updateEngine} from './powertrain.js';
import {Tyres} from './tyres.js';
import {Suspension} from './suspension.js';
import {Wheels} from './wheels.js';
import {sample as nordschleife, trackSurface} from './track.js';

const spec = vehicleSpecs['2025'];
const lock = .62; // Front wheel radians at full input in drive_dynamics.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const VERGE = 2.5;

export function createCar(s, speed = 55 / 3.6, options) {
  selectChassis(spec.id);
  const setup = raceSetup(options);
  const base = setup.chassis === 'track' ? trackKit : null;
  const kit = setup.tuning ? createKit(setup.tuning, base) : base;
  // T13 comes out of a tight right. Aim a rolling start towards the exit,
  // allowing time for the first input. Explicit stations spawn on the tangent.
  const start = s === undefined
    ? {s: -18, offset: -1.9, angle: .336}
    : {s, offset: 0, angle: 0};
  const dynamics = resetDynamics({
    x: 0, y: 0, z: 0, yaw: start.angle, v: speed, gear: 1, steer: 0, accel: 0, longitudinal: 0,
    grade: 0, directSteer: true, escEnabled: setup.esp, raceHandling: true, raceKit: kit,
    // Static load only. Combined slip and load transfer still apply.
    dryLateralGrip: kit?.dryLateralGrip ?? 1.12,
    // Effective front-drive launch limit fitted to the 2.0TD's 6.9 s 0–100.
    dryLaunchGrip: 1.027
  });
  if (setup.tuning) {
    dynamics.raceEngine = createEngine(setup.tuning);
    if (setup.dynamicTyres) dynamics.tyres = new Tyres(setup, kit);
    if (setup.suspension) dynamics.suspension = new Suspension(setup);
    if (setup.wheels) dynamics.wheels = new Wheels(setup, speed, spec.radius);
    // Three.js positive roll tilts the top left. Negative camber leans in.
    dynamics.wheelTilt = kit.contact.camber.map(v => -v);
    dynamics.wheelSteer = kit.contact.toe.slice();
  }
  return {
    ...start, setup, speed, steer: 0, throttle: 0, brake: 0,
    rpm: dynamics.rpm, gear: dynamics.driveGear, accel: 0, lateral: 0,
    surface: 'road', keySteer: 0, dynamics
  };
}

// A keyboard cannot hold a small fraction of a turn. Ramp towards a
// speed-dependent steering lock, releasing faster than applying it. There is
// no path-following component. Calibrated wheels drive the rack directly.
function steering(car, dt, input) {
  const target = clamp(input.steer ?? 0, -1, 1);
  if (!input.digital) {
    car.keySteer = 0;
    return target;
  }
  const release = target * car.keySteer < 0 || Math.abs(target) < Math.abs(car.keySteer);
  const rate = release ? 8 : 3.5;
  car.keySteer += clamp(target - car.keySteer, -rate * dt, rate * dt);
  // Single-track curvature plus an approximate steering allowance for
  // tyre slip at speed. The shared four-wheel solver still limits grip.
  const demand = Math.atan(10.6 * spec.wheelbase / (car.speed ** 2 + 25)) + .021;
  return car.keySteer * Math.min(1, demand / lock);
}

function project(car, road, sample) {
  const d = car.dynamics;
  // The shared solver integrated a short chord in the tangent frame.
  // Project onto the frame at its midpoint. A positive (left) curve is
  // longer on the right, hence the scale factor 1 + offset * curvature.
  const scale = (offset, k) => Math.max(.6, 1 + offset * k);
  const guess = -d.z / scale(car.offset, road.curvature);
  const turn = wrap(sample(car.s + guess).heading - road.heading);
  const cos = Math.cos(turn / 2), sin = Math.sin(turn / 2);
  const lateral = d.x * cos - d.z * sin;
  const curvature = Math.abs(guess) > .001 ? turn / guess : road.curvature;
  car.s += (-d.z * cos - d.x * sin) / scale(car.offset + lateral / 2, curvature);
  car.offset += lateral;
  const next = sample(car.s);
  car.angle = wrap(d.yaw + next.heading - road.heading);
  return next;
}

function contact(car, halfWidth) {
  const d = car.dynamics;
  const side = Math.sign(car.offset), distance = Math.abs(car.offset);
  // Support of the rotated body on the normal to the barrier. Reference
  // point is mid-wheelbase, not the geometric centre of the body.
  const nose = Math.sin(car.angle);
  const reach = spec.width / 2 * Math.abs(Math.cos(car.angle)) +
    spec.length / 2 * Math.abs(nose) + side * spec.centerForward * nose;
  if (distance + reach >= halfWidth + VERGE) {
    car.surface = 'rail';
    car.offset = side * (halfWidth + VERGE - reach - .05);
    // Glancing contact retains more tangential speed than a frontal hit.
    d.v *= .76 * Math.max(.2, Math.cos(car.angle));
    d.sideSpeed = d.yawRate = d.actuator = 0;
    car.angle = -side * .08;
    return '碰撞护栏';
  }
  car.surface = distance > halfWidth ? 'grass' : 'road';
  return car.surface === 'grass' ? '驶出赛道' : '';
}

// One fixed simulation tick (normally 1/60 s). Return the timing infringement
// on this tick. Hotlap owns latching and clearing it at the timing line.
export function stepCar(car, dt, input, sample) {
  const d = car.dynamics, road = sample(car.s);
  const grass = Math.abs(car.offset) > road.width / 2;
  d.grade = road.grade * Math.cos(car.angle);
  d.roadS = car.s;
  d.roadR = car.offset;
  d.handwheelDeg = input.handwheelDeg;
  d.x = d.z = 0;
  d.yaw = car.angle;
  // Preserve whole-car verge behaviour for earlier laps. With wheel
  // dynamics the Nordschleife samples grip per contact across the edge.
  const localGrip = d.wheels && sample === nordschleife;
  const gas = clamp(input.throttle ?? 0, 0, 1), brake = clamp(input.brake ?? 0, 0, 1);
  if (d.raceEngine) updateEngine(d, dt, gas, brake, road.y);
  advanceVehicle(d, dt, steering(car, dt, input), gas, brake, null,
    grass && !localGrip, 'sport', grass ? 'broken' : 'normal',
    (d.suspension || d.wheels) && sample === nordschleife ? trackSurface : null);
  if (grass) {
    const before = d.v;
    d.v *= Math.exp(-.15 * dt);
    if (dt > 0) d.longitudinal += (d.v - before) / dt;
  }
  const next = project(car, road, sample);
  const reason = contact(car, next.width / 2);
  d.x = d.z = 0;
  d.yaw = car.angle;
  const speed = Math.hypot(d.v, d.sideSpeed);
  car.accel = (speed - car.speed) / dt;
  car.speed = speed;
  car.lateral = d.lateral;
  car.rpm = d.rpm;
  car.gear = d.driveGear;
  car.steer = d.steer / lock;
  car.throttle = d.throttle;
  car.brake = d.braking;
  return reason;
}
