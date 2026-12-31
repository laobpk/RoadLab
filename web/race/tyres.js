// Four independent tyres. Forces and work are sampled at the contact solver's
// rate. The two thermal masses advance once per physics frame, never per draw.
// All material values are hypotheses for comparison, without tyre rig data.
import {vehicleSpecs} from '../drive_dynamics.js';

const {abs, expm1, max, min, sqrt, tan} = Math;
const four = (v = 0) => [v, v, v, v];
const load = vehicleSpecs['2025'].staticLoad;
const total = 2 * (load[0] + load[2]);
const treadCapacity = 2800, coreCapacity = 12500; // J/K per wheel
const conductance = 48; // W/K between tread and carcass
const compounds = {
  stock: {optimumC: 60, length: .42, wearJ: 38e6, coldLoss: .05},
  track: {optimumC: 78, length: .35, wearJ: 24e6, coldLoss: .10}
};

export class Tyres {
  constructor({chassis, tuning}, kit) {
    const {pressureF, pressureR, tempC} = tuning;
    this.compound = compounds[chassis];
    this.optimumC = this.compound.optimumC;
    this.ambientC = tempC;
    this.fillKpa = null;
    this.cold = [pressureF, pressureF, pressureR, pressureR];
    this.baseStiffness = kit.contact.stiffness;
    this.treadC = four(tempC);
    this.coreC = four(tempC);
    this.pressureKpa = this.cold.slice();
    this.wear = four();
    this.gripScale = four();
    this.verticalScale = four();
    this.stiffness = four();
    this.length = four();
    this.lagged = four();
    this.effectiveSlip = four();
    this.slipJ = four();
    this.rollingJ = four();
    this.refresh();
  }

  refresh(ambientKpa) {
    // Fill at the first road sample. Constant volume, absolute pressure and
    // Kelvin temperature. Pressure relative to the air changes with altitude.
    if (ambientKpa != null) this.fillKpa ??= ambientKpa;
    this.rollingScale = 0;
    let grip = 0;
    for (let i=0; i<4; ++i) {
      const p = ambientKpa == null ? this.cold[i] :
        (this.cold[i] + this.fillKpa) * (273.15 + this.coreC[i]) / (273.15 + this.ambientC) - ambientKpa;
      this.pressureKpa[i] = p;
      // Limit extrapolation of stiffness and friction at extreme pressures.
      // Keep the actual calculated gauge pressure for the instruments.
      const pressure = min(380, max(140, p)), change = pressure / 230 - 1;
      const delta = this.treadC[i] - this.optimumC;
      const cold = this.compound.coldLoss * (delta / (this.optimumC - 20))**2;
      const heat = .13 * (delta / 40)**2;
      const thermal = 1 - (delta < 0 ? min(.25, cold) : min(.40, heat));
      const tread = 1 - .06 * this.wear[i] - .21 * this.wear[i]**3;
      const pressureGrip = 1 - .65 * ((pressure - 250) / 250)**2;
      this.gripScale[i] = thermal * pressureGrip * tread;
      this.stiffness[i] = this.baseStiffness[i>>1] * (1 + .18 * change) * sqrt(thermal * tread);
      this.verticalScale[i] = 1 + .62 * change;
      this.length[i] = this.compound.length * sqrt(230 / pressure);
      this.rollingScale += load[i] / total * (pressure / 230)**-.35;
      grip += load[i] / total * this.gripScale[i];
    }
    this.meanGrip = grip;
    this.frontGrip = .5 * (this.gripScale[0] + this.gripScale[1]);
    this.rearGrip = .5 * (this.gripScale[2] + this.gripScale[3]);
    this.frontStiffness = .5 * (this.stiffness[0] + this.stiffness[1]);
    this.rearStiffness = .5 * (this.stiffness[2] + this.stiffness[3]);
  }

  // First-order carcass compliance in distance, not a delay on the steering
  // wheel. The relaxed angle enters the brush BEFORE the friction ellipse.
  relax(i, dt, angle, speed, ratio, dynamic) {
    if (ratio <= 0 || dynamic === 0) {
      this.effectiveSlip[i] = this.lagged[i] = 0;
      return 0;
    }
    const sigma = this.length[i] * sqrt(min(2, max(.25, ratio)));
    const u = -expm1(-speed * dt / sigma);
    this.lagged[i] += (angle - this.lagged[i]) * u;
    this.effectiveSlip[i] = this.lagged[i] * dynamic;
    return tan(this.lagged[i]);
  }

  accumulate(i, dt, along, across, fx, fy, capacity, rollWork, surfaceSpeed) {
    // With a spinning wheel only relative motion heats the contact. Keep
    // the original force-based estimate for earlier engineering laps.
    let power;
    if (surfaceSpeed != null) power = max(0, fx * (surfaceSpeed - along));
    else {
      const usage = min(1, abs(fx) / max(1, capacity));
      power = abs(fx * along) * (.035 * usage + .055 * usage**4);
    }
    const sliding = max(0, -fy * across) + power;
    this.slipJ[i] += dt * sliding;
    this.rollingJ[i] += rollWork;
  }

  advance(dt, speed, ambientKpa) {
    const airflow = sqrt(abs(speed));
    const treadCooling = 12 + 2.6 * airflow, coreCooling = 4 + 1.35 * airflow;
    for (let i=0; i<4; ++i) {
      const surface = this.treadC[i], inside = this.coreC[i];
      const exchange = conductance * (surface - inside) * dt;
      const slip = this.slipJ[i], rolling = this.rollingJ[i];
      const surfaceJ = .65 * slip - exchange - treadCooling * (surface - this.ambientC) * dt;
      const coreJ = .60 * rolling + exchange - coreCooling * (inside - this.ambientC) * dt;
      this.treadC[i] = surface + surfaceJ / treadCapacity;
      this.coreC[i] = inside + coreJ / coreCapacity;
      const overheat = min(2, max(0, (surface - this.optimumC) / 40));
      this.wear[i] = min(1, this.wear[i] + slip * (1 + overheat**2) / this.compound.wearJ);
      this.slipJ[i] = this.rollingJ[i] = 0;
    }
    this.refresh(ambientKpa);
  }
}
