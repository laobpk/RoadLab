import {setups, vehicleSpecs} from '../drive_dynamics.js';

const radians = Math.PI / 180;
const pair = (f, r) => Object.freeze([f, r]);
const mirrored = (f, r) => Object.freeze([-f, f, -r, r].map(v => v * radians));
const load = vehicleSpecs['2025'].staticLoad;
const frontShare = load[0] / (load[0] + load[2]);

// Convert a normalized lab tune to immutable per-car solver coefficients.
// Spring and damper data are effective values at the wheel (motion ratio 1).
// Pressure sensitivities are estimates about the 230 kPa cold reference.
// The carcass still carries load at reduced pressure. Small-signal lateral
// stiffness and peak grip are separate, so a firmer tyre can saturate sooner.
export function createKit(tune, base) {
  const kit = base ?? setups.sport;
  const f = (tune.pressureF - 230) / 230, r = (tune.pressureR - 230) / 230;
  return Object.freeze({
    ...kit,
    bar: pair(...kit.bar),
    spring: pair(Math.round(tune.springF * 1000), Math.round(tune.springR * 1000)),
    damper: pair(tune.damperF, tune.damperR),
    frontStiffness: (kit.frontStiffness ?? 54400) * (1 + .18 * f),
    rearStiffness: (kit.rearStiffness ?? 50800) * (1 + .18 * r),
    dryLateralGrip: tune.mu,
    contact: Object.freeze({
      // Dynamic tyres recompute pressure effects from this uncorrected pair.
      stiffness: pair(kit.frontStiffness ?? 54400, kit.rearStiffness ?? 50800),
      // Pressure-only sensitivity about the fitted road load. Use static
      // axle shares, not the friction coefficient or instantaneous hop.
      rollingScale: frontShare * (1 + f)**-.35 + (1 - frontShare) * (1 + r)**-.35,
      verticalScale: pair(1 + .62 * f, 1 + .62 * r),
      pressureGrip: pair(1 - .65 * f * f, 1 - .65 * r * r),
      // Retain each base tyre's calibrated lateral/longitudinal ratio.
      longScale: tune.mu / (kit.dryLateralGrip ?? 1.12),
      // FL, FR, RL, RR. Positive wheel heading or top lean points right.
      // Positive toe points inward, positive camber tilts outward.
      toe: mirrored(-tune.toeF, -tune.toeR),
      camber: mirrored(tune.camberF, tune.camberR),
      ackermann: tune.ackermann / 100
    })
  });
}
