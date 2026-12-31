import {setups} from '../drive_dynamics.js';
import {engineReference} from './powertrain.js';

// Game estimates for a warm dry track. SI units, per corner, front/rear.
// Keep the 2025 engine, gearing, rolling radius and total test mass.
export const trackKit = Object.freeze({
  dryLateralGrip: 1.26,
  frontStiffness: 66000, rearStiffness: 62000,
  unsprung: 37,
  spring: Object.freeze([47000, 42500]),
  damper: Object.freeze([3900, 3430]),
  bar: Object.freeze([14200, 12500]),
  brake: Object.freeze({dryLong: 1.36, rise: 155, release: 142})
});

// Keep the field order and resolution fixed for lab1 PB keys. The reference
// alignment is the old solver's geometry, not a factory alignment sheet.
const field = (key, group, label, unit, min, max, step, stock, track = stock) =>
  Object.freeze({key, group, label, unit, min, max, step, stock, track});
const axle = (key, group, label, unit, min, max, step, value) =>
  ['F','R'].map((suffix,i) => field(key + suffix, group, (i ? '后' : '前') + label,
    unit, min, max, step, value(setups.sport,i), value(trackKit,i)));
export const fields = Object.freeze([
  ...axle('spring','悬架','弹簧 K','N/mm',18,75,.1,(kit,i)=>kit.spring[i]/1000),
  ...axle('damper','悬架','减振器阻尼','N·s/m',1100,6000,10,(kit,i)=>kit.damper[i]),
  ...axle('pressure','轮胎','冷胎压','kPa',160,310,1,()=>230),
  field('mu','轮胎','干地横向摩擦系数 μ','',.65,1.45,.01,1.12,trackKit.dryLateralGrip),
  ...axle('camber','车轮定位','外倾角','°',-4,1,.1,()=>0),
  ...axle('toe','车轮定位','轮束角','°',-.5,.5,.01,()=>0),
  field('ackermann','车轮定位','阿克曼比例','%',0,120,1,100),
  field('boostBar','进排气','目标增压表压','bar',0,1.6,.01,engineReference.boostBar),
  field('intakeKpa','进排气','进气压损','kPa',0,10,.1,engineReference.intakeKpa),
  field('exhaustKpa','进排气','排气背压','kPa',0,50,.5,engineReference.exhaustKpa),
  field('tempC','环境','气温','°C',-10,45,.5,engineReference.tempC),
  field('kpa','环境','海平面气压','kPa',75,105,.1,engineReference.kpa),
  field('rh','环境','相对湿度','%',0,100,1,engineReference.rh)
]);

export function normalizeTune(chassis, raw = {}, definitions = fields) {
  const tune = {};
  for (const {key, min, max, step, stock, track} of definitions) {
    const v = raw?.[key];
    const value = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) :
      (chassis === 'track' ? track : stock);
    tune[key] = +(min + Math.round((value - min) / step) * step).toFixed(2);
  }
  return Object.freeze(tune);
}

export function tuneKey(tune, definitions = fields) {
  return definitions.map(({key, min, step}) => Math.round((tune[key] - min) / step).toString(36)).join('-');
}
