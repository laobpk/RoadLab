import {normalizeTune, tuneKey} from './tuning.js';
export {trackKit} from './tuning.js';

// Freeze the validated setup shared by the car, timing and ghost until restart.
export function raceSetup({chassis, esp, tuning, dynamicTyres} = {}) {
  const track = chassis === 'track', enabled = esp !== false;
  const kit = track ? 'track' : 'stock';
  const tune = tuning && typeof tuning === 'object' && !Array.isArray(tuning)
    ? normalizeTune(kit, tuning) : null;
  const name = tune ? (track ? '赛道调校' : '原厂调校') : (track ? '赛道套件' : '原厂底盘');
  const dynamic = !!tune && dynamicTyres === true;
  const version = dynamic ? '-lab2-' : '-lab1-';
  const id = kit + (enabled ? '-esp-on' : '-esp-off') + (tune ? version + tuneKey(tune) : '');
  return Object.freeze({chassis: kit, esp: enabled, tuning: tune, dynamicTyres: dynamic, id, name,
    label: name + (dynamic ? ' · 动态胎' : '') + (enabled ? ' · ESP ON' : ' · ESP OFF')});
}
