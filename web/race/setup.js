import {normalizeTune, tuneKey} from './tuning.js';
import {normalizeSuspension, suspensionFields} from './suspension.js';
export {trackKit} from './tuning.js';

// Freeze the validated setup shared by the car, timing and ghost until restart.
export function raceSetup({chassis, esp, tuning, dynamicTyres, suspension, wheels, abs} = {}) {
  const track = chassis === 'track', enabled = esp !== false;
  const kit = track ? 'track' : 'stock';
  const tune = tuning && typeof tuning === 'object' && !Array.isArray(tuning)
    ? normalizeTune(kit, tuning) : null;
  const name = tune ? (track ? '赛道调校' : '原厂调校') : (track ? '赛道套件' : '原厂底盘');
  const dynamic = !!tune && dynamicTyres === true;
  const motion = tune && suspension && typeof suspension === 'object' && !Array.isArray(suspension)
    ? normalizeSuspension(kit, suspension) : null;
  const independent = !!tune && wheels === true, antiLock = independent && abs !== false;
  const version = motion ? (dynamic ? '-lab4-' : '-lab3-') : (dynamic ? '-lab2-' : '-lab1-');
  const id = kit + (enabled ? '-esp-on' : '-esp-off') + (tune ? version + tuneKey(tune) : '') +
    (motion ? '-' + tuneKey(motion, suspensionFields) : '') +
    (independent ? (antiLock ? '-w1-abs-on' : '-w1-abs-off') : '');
  return Object.freeze({chassis: kit, esp: enabled, tuning: tune, dynamicTyres: dynamic,
    wheels: independent, abs: antiLock,
    suspension: motion, id, name, label: name + (dynamic ? ' · 动态胎' : '') +
      (motion ? ' · 动态悬架' : '') + (independent ? (antiLock ? ' · ABS ON' : ' · ABS OFF') : '') +
      (enabled ? ' · ESP ON' : ' · ESP OFF')});
}
