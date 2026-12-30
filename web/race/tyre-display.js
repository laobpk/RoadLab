const corners = ['FL', 'FR', 'RL', 'RR'];

// Read temperatures in the same orientation as the contact solver. The
// colour bands are visual cues relative to the fitted compound's optimum.
export function createTyreDisplay(root) {
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', '四轮胎面温度和胎压，前轮在上');
  root.innerHTML = `<div class="tyre-caption">
    <span>胎面 °C　胎压 kPa</span><span>参考 <b></b>°</span>
  </div>` + corners.map(name => `<div data-wheel="${name}">
    <span>${name}</span><b class="tyre-temp"></b><span class="tyre-pressure"></span>
  </div>`).join('');
  const target = root.querySelector('.tyre-caption b');
  const wheels = Array.from(root.querySelectorAll('[data-wheel]'), node => ({
    node, temp: node.querySelector('.tyre-temp'), pressure: node.querySelector('.tyre-pressure')
  }));
  function update(node, value) {
    const text = String(Math.round(value));
    if (node.textContent !== text) node.textContent = text;
  }
  return function drawTyres(tyres) {
    if (!tyres) {
      if (!root.hidden) root.hidden = true;
      return;
    }
    if (root.hidden) root.hidden = false;
    update(target, tyres.optimumC);
    for (let i = 0; i < wheels.length; i++) {
      const {node, temp, pressure} = wheels[i];
      const diff = Math.round(tyres.treadC[i]) - Math.round(tyres.optimumC);
      const band = diff < -15 ? 'cold' : diff <= 15 ? 'ready' : diff <= 30 ? 'warm' : 'hot';
      if (node.dataset.band !== band) node.dataset.band = band;
      update(temp, tyres.treadC[i]);
      update(pressure, tyres.pressureKpa[i]);
    }
  };
}
