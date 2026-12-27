import {airDensity, engineTorqueAt, relativeEngineLoad, roadSpec, vehicleSpecs} from '../drive_dynamics.js';

// The existing 2025 torque curve is our reference at steady demand. These
// pressure losses, turbo time constants and efficiencies are modelling
// assumptions, not measured values for a particular engine or turbo.
export const engineReference = Object.freeze({
  tempC: 20, kpa: 101.3, rh: 50, boostBar: 1.2, intakeKpa: 2, exhaustKpa: 15
});
const spec = vehicleSpecs['2025'];
const compressorEfficiency = .72, intercoolerEffectiveness = .72;
const clamp01 = x => Math.max(0, Math.min(x, 1));

function atmosphere(tune) {
  const {tempC, kpa} = tune, kelvin = tempC + 273.15;
  const density = airDensity(tune);
  // Invert the same ideal dry-air / water-vapour mixture used by airDensity.
  // Only the dry component supplies oxygen. Assume no condensation.
  const gasRatio = 287.05 / 461.5;
  const dryFraction = (density * 287.05 * kelvin / (kpa * 1000) - gasRatio) / (1 - gasRatio);
  return {kpa, kelvin, density, dryFraction, vapourKpa:kpa*(1-dryFraction)};
}
const reference = atmosphere(engineReference);

// Isothermal hydrostatic balance over one circuit. At constant temperature
// and RH the water vapour partial pressure is constant, so dρ/dp = 1/(Rd T).
// Always start from the reference, never integrate drift over multiple laps.
function atElevation(sea, elevation, air) {
  const rt = 287.05 * sea.kelvin;
  air.density = sea.density * Math.exp(-9.81 * elevation / rt);
  air.kpa = sea.kpa + (air.density - sea.density) * rt / 1000;
  air.dryFraction = 1 - sea.vapourKpa / air.kpa;
  return air;
}
export function trackAir(tune, elevation) {
  const sea = atmosphere(tune);
  return atElevation(sea, elevation, {...sea});
}

function chargeKelvin(air, boostBar) {
  // Absolute compressor pressure ratio, gamma = 1.4. The intercooler
  // rejects a fixed fraction of the compression heat above ambient.
  const ratio = 1 + boostBar * 100 / air.kpa;
  const rise = (ratio ** (2 / 7) - 1) / compressorEfficiency;
  return air.kelvin * (1 + rise * (1 - intercoolerEffectiveness));
}

// Each car owns a fresh pressure state. The setup is validated at the
// Racing boundary; neither the stored settings nor the road cars are mutated.
export function createEngine(tune = engineReference) {
  const air = atmosphere(tune);
  return {
    sea: {...air}, air, density: air.density, targetBar: tune.boostBar,
    intakeKpa: tune.intakeKpa, exhaustKpa: tune.exhaustKpa,
    boostBar: 0, manifoldKpa: air.kpa, chargeC: tune.tempC,
    powerFactor: air.kpa * air.dryFraction / air.kelvin /
      (reference.kpa * reference.dryFraction / reference.kelvin)
  };
}

// One update before each gearbox step. The pedal already scales torque in
// drive_dynamics. Compare charges at matching rpm and demand so throttle
// travel and the low-rpm torque ramp aren't applied a second time.
export function updateEngine(d, dt, gas = 0, brake = 0, elevation = 0) {
  const e = d.raceEngine;
  if (!e) return;
  const air = atElevation(e.sea, elevation, e.air);
  e.density = air.density;
  d.dragFactor = .5 * e.density * roadSpec.cd * roadSpec.area;
  const load = relativeEngineLoad(d.v ?? 0, clamp01(gas) * (1 - clamp01(brake * 5)));
  const demand = load * clamp01((d.rpm - 820) / (spec.torqueRpm[0] - 820));
  const target = e.targetBar * demand, base = engineReference.boostBar * demand;
  const tau = target > e.boostBar ? .16 + .26 * clamp01((3500 - d.rpm) / 2500) : .09;
  e.boostBar += (target - e.boostBar) * -Math.expm1(-dt / tau);

  // Intake and exhaust restrictions are specified at rated rpm, full load.
  // Approximate relative flow by rpm and load; both losses scale as flow².
  const speed = d.rpm / spec.powerRpm, flow2 = (speed * load) ** 2;
  const temperature = chargeKelvin(air, e.boostBar);
  e.chargeC = temperature - 273.15;
  e.manifoldKpa = air.kpa + 100 * e.boostBar - e.intakeKpa * flow2;
  // A closing throttle bypasses residual boost. Retain its heat and shaft
  // response for the next tip-in, without commanding extra drive torque.
  const pressure = Math.min(e.manifoldKpa, air.kpa + 100 * target - e.intakeKpa * flow2);
  const basePressure = reference.kpa + 100 * base - engineReference.intakeKpa * flow2;
  const charge = pressure * air.dryFraction / temperature;
  const baseCharge = basePressure * reference.dryFraction / chargeKelvin(reference, base);

  // Four-stroke pumping work per two crank revolutions: Δp · Vd. Remove
  // only the difference from reference backpressure. One factor of load
  // in the squared-flow term is already supplied by the gearbox pedal map.
  const lossNm = (e.exhaustKpa - engineReference.exhaustKpa) * 1000 *
    spec.displacementCc * 1e-6 * speed ** 2 * load / (4 * Math.PI);
  e.powerFactor = Math.max(0, charge / baseCharge - lossNm / Math.max(100, engineTorqueAt(d.rpm)));
}
