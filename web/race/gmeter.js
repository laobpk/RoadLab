// Show the driver's inertial load, opposite to the car's acceleration.
// SVG y grows downward, so forward acceleration moves the ball down.
// Only the plot clips at 1.5 g. The numeric readings keep their magnitude.
export function dialPoint(right, forward) {
  const scale = 90 / Math.max(1.5, Math.hypot(right, forward));
  return {x: -right * scale, y: forward * scale};
}

export function createGMeter(root) {
  const get = id => root.querySelector('#' + id);
  const ball = get('g-ball'), vector = get('g-vector'), trail = get('g-trail');
  const lateral = get('lateral-g'), longitudinal = get('longitudinal-g');
  const dots = Array.from({length: 14}, (_, i) => {
    const dot = document.createElementNS(trail.namespaceURI, 'circle');
    dot.setAttribute('r', 2 + i * .2);
    dot.setAttribute('opacity', .09 + i * .05);
    trail.append(dot);
    return dot;
  });
  let right = 0, forward = 0, elapsed = 0, trailChanged = true;
  const history = [];
  function reset() {
    right = forward = elapsed = 0;
    history.length = 0;
    trailChanged = true;
  }
  // Sample in simulation time so the trail freezes when paused and lasts
  // the same 0.7 s on fast and slow displays.
  function sample({lateral, longitudinal}, dt) {
    const weight = 1 - Math.exp(-dt / .065);
    right += (lateral / 9.81 - right) * weight;
    forward += (longitudinal / 9.81 - forward) * weight;
    elapsed += dt;
    if (elapsed >= .05) {
      elapsed -= .05;
      history.push(dialPoint(right, forward));
      if (history.length > dots.length) history.shift();
      trailChanged = true;
    }
  }
  function value(node, g) {
    const number = Math.abs(g).toFixed(2);
    if (node.textContent !== number) node.textContent = number;
  }
  function draw() {
    const {x, y} = dialPoint(right, forward);
    ball.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
    vector.setAttribute('x2', x);
    vector.setAttribute('y2', y);
    value(lateral, right);
    value(longitudinal, forward);
    if (!trailChanged) return;
    trailChanged = false;
    for (let i = 0; i < dots.length; i++) {
      const p = history[history.length - dots.length + i];
      dots[i].style.display = p ? '' : 'none';
      if (p) {
        dots[i].setAttribute('cx', p.x);
        dots[i].setAttribute('cy', p.y);
      }
    }
  }
  return {sample, draw, reset};
}
