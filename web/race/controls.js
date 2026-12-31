import {createInput} from '../drive_input.js';

const driveKeys = new Set([
  'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown', 'Space',
  'KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight'
]);

// Round the stock dead-zone edge over ±1% of half-travel. The parabola
// joins zero and the original straight line with matching slopes, so
// all angles beyond 11.88° (including full lock) remain unchanged.
const t300Center = {
  caption: '中位渐进 · 超过 1.08° 开始转向',
  magnitude(q) {
    const edge = .012, blend = .010;
    const x = q - edge;
    const travel = x < blend ? Math.max(0, x + blend) ** 2 / (4 * blend) : x;
    return Math.min(1, travel / (1 - edge));
  }
};

export function steeringProfile(cfg) {
  return cfg.mode === 't300' && cfg.rotation === 1080 && cfg.range === 1080 &&
    cfg.gain === 1 && cfg.curve === 1 && cfg.steer.dz === .012 ? t300Center : null;
}

// Reuse the RoadLab neutral interlock, T300 calibration, saved mappings,
// Gamepad acquisition and Windows read-only bridge. The driving-style
// recorder and ADAS commands are deliberately left out of the race loop.
export function createControls(input = createInput({steeringProfile,racePad:true}), target = window) {
  const keys = new Set();
  function setKey(code, down) {
    if (!driveKeys.has(code)) return;
    if (down && !input.modal()) keys.add(code);
    else keys.delete(code);
  }
  function reset() {
    keys.clear();
    input.unarm();
  }
  target.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !driveKeys.has(e.code) ||
        input.modal() || e.target.closest?.('input,select,textarea,dialog,[contenteditable]') ||
        (e.code === 'Space' && e.target.closest?.('button'))) return;
    e.preventDefault();
    setKey(e.code, true);
  });
  target.addEventListener('keyup', e => setKey(e.code, false));
  target.addEventListener('blur', reset);
  target.addEventListener('pagehide', reset);

  const held = (...codes) => codes.some(code => keys.has(code));
  // Force feedback must never use a steering command supplied by the keys.
  function wheelState() {
    const state = input.wheelState();
    return state.t300Steering && held('KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight')
      ? {...state, t300Steering: false} : state;
  }
  function read() {
    if (input.modal()) keys.clear();
    const pad = input.read(), state = input.wheelState();
    const left = held('KeyA', 'ArrowLeft'), right = held('KeyD', 'ArrowRight');
    return {
      ...(Number.isFinite(pad.handwheelDeg) && !left && !right ? {handwheelDeg: pad.handwheelDeg} : {}),
      steer: left || right ? Number(right) - Number(left) : pad.steer,
      digital: left || right || !state.armed || state.mode === 'pad',
      throttle: held('KeyW', 'ArrowUp') ? 1 : pad.gas,
      brake: held('KeyS', 'ArrowDown', 'Space') ? 1 : pad.brake,
      actions: pad.actions.filter(key => key !== 'toggle')
    };
  }
  return {
    read, reset, setKey, modal: input.modal, wheelState, refreshNative: input.refreshNative,
    selectPad(source) { reset(); return input.selectPad(source); },
    openT300() { reset(); input.openT300(); },
    openWheel() { reset(); input.openWheel(); }
  };
}
