import {normalizeTune, tuneKey} from './tuning.js';
export {trackKit} from './tuning.js';

// Freeze the validated setup shared by the car, timing and ghost until restart.
export function raceSetup({chassis, esp, tuning} = {}) {
  const track = chassis === 'track', enabled = esp !== false;
  const kit = track ? 'track' : 'stock';
  const tune = tuning && typeof tuning === 'object' && !Array.isArray(tuning)
    ? normalizeTune(kit, tuning) : null;
  const name = tune ? (track ? '赛道调校' : '原厂调校') : (track ? '赛道套件' : '原厂底盘');
  const id = kit + (enabled ? '-esp-on' : '-esp-off') + (tune ? '-lab1-' + tuneKey(tune) : '');
  return Object.freeze({chassis: kit, esp: enabled, tuning: tune, id, name,
    label: name + (enabled ? ' · ESP ON' : ' · ESP OFF')});
}
