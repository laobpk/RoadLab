// Only these two choices are persisted. Never take solver parameters from
// storage. A car and its timing group keep the same setup until restart.
export function raceSetup({chassis, esp} = {}) {
  const track = chassis === 'track', enabled = esp !== false;
  const kit = track ? 'track' : 'stock';
  const name = track ? '赛道套件' : '原厂底盘';
  const id = kit + (enabled ? '-esp-on' : '-esp-off');
  return Object.freeze({chassis: kit, esp: enabled, id, name,
    label: name + (enabled ? ' · ESP ON' : ' · ESP OFF')});
}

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
