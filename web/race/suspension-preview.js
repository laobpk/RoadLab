import {alignment, damperForce} from './suspension.js';

const axles = ['F', 'R'];
const name = axle => axle === 'F' ? '前轮' : '后轮';
const signed = (value, places = 0) => {
  const magnitude = Math.abs(value).toFixed(places);
  return (+magnitude ? (value < 0 ? '−' : '+') : '') + magnitude;
};

function scrubber(key, label, limit, step, initial, note) {
  return `<div class="sp-controls">
    <div><b>${label}</b><output></output><button type="button" title="将预览值归零">归零</button></div>
    <input type="range" data-${key} aria-label="${label}预览" min="-${limit}" max="${limit}" step="${step}" value="${initial}">
    <div class="sp-scale"><span>${key === 'travel' ? '伸长' : '回弹'} −${limit}</span><span>0</span><span>压缩 +${limit}</span></div>
    <small>${note}</small>
  </div>`;
}

// Rear view of the right wheel for camber, overhead for toe. Positive
// toe-in turns the front edge left. Only the drawing magnifies the angle.
function wheel(top) {
  return `<svg viewBox="-20 -21 40 42" aria-hidden="true">
    <g>
      <rect x="-7" y="-15" width="14" height="30" rx="3" stroke="currentColor" fill="currentColor" fill-opacity=".14"/>
      <path d="M-3-14V14M3-14V14" stroke="currentColor" opacity=".55"/>
      ${top ? '<path d="M-4 -8L0 -12L4 -8" stroke="currentColor" fill="none"/>' : '<circle r="3" fill="currentColor"/>'}
    </g>
    <path d="M0 -21V21" stroke="#d1dbe4" stroke-dasharray="3 3"/>
  </svg>`;
}

export function mountSuspensionPreview(root) {
  root.classList.add('suspension-preview');
  root.hidden = true;
  root.innerHTML = `
    <div class="sp-panel">
      ${scrubber('travel', '右轮行程', 70, 1, 50, '左轮固定，车身水平。图中角度放大，力为相对静载的变化量。')}
      <table class="sp-table">
        <thead><tr><th>右侧</th><th>外倾角</th><th>束角</th><th>弹簧 N</th><th>防倾杆 N</th></tr></thead>
        <tbody>${axles.map(a => `<tr data-axle="${a}">
          <th scope="row">${name(a)}</th>
          <td><div title="后视，图示放大 5 倍">${wheel(false)}<b data-camber></b></div></td>
          <td><div title="俯视，图示放大 40 倍">${wheel(true)}<b data-toe></b></div></td>
          <td data-spring></td><td data-bar></td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="sp-panel">
      ${scrubber('velocity', '减振器速度', .8, .01, .2, '阴影为低速区。超过 0.55 m/s 叠加缓冲力。')}
      <div class="sp-dyno">
        <div class="sp-legend">${axles.map(a => `<div data-axle="${a}">${name(a)} <b data-force></b></div>`).join('')}</div>
        <div class="sp-plot">
          <span class="sp-max"></span><span class="sp-min"></span>
          <svg viewBox="-80 -50 160 100" preserveAspectRatio="none" role="img" aria-label="前后减振器力随速度的变化">
            <rect x="-10" y="-50" width="20" height="100" fill="#799cc91f"/>
            <path d="M-80 -25H80 M-80 25H80 M-40 -50V50 M40 -50V50" stroke="#ffffff19"/>
            <path d="M-80 0H80 M0 -50V50" stroke="#9caec28a"/>
            ${axles.map(a => `<path fill="none" stroke="currentColor" stroke-width="2" data-axle="${a}"/>`).join('')}
            <line y1="-50" y2="50" stroke="white" stroke-dasharray="3 3"/>
          </svg>
          <div class="sp-scale"><span>−0.8</span><span>0</span><span>+0.8 m/s</span></div>
        </div>
      </div>
    </div>`;

  let tune, setup;
  const panels = root.querySelectorAll('.sp-panel');
  const plot = root.querySelector('.sp-plot');
  const rows = root.querySelectorAll('.sp-table tbody tr');
  const forces = root.querySelectorAll('[data-force]');
  const cursor = plot.querySelector('line');

  function travel(mm) {
    axles.forEach((a, i) => {
      const row = rows[i];
      const {camber, toe} = alignment(tune, setup, a, mm);
      row.querySelector('[data-camber]').textContent = signed(camber, 2) + '°';
      row.querySelector('[data-toe]').textContent = signed(toe, 3) + '°';
      row.querySelector('[data-spring]').textContent = signed(tune['spring' + a] * mm);
      row.querySelector('[data-bar]').textContent = signed(setup['bar' + a] * mm);
      const [rear, top] = row.querySelectorAll('svg g');
      rear.setAttribute('transform', 'rotate(' + camber * 5 + ')');
      top.setAttribute('transform', 'rotate(' + toe * -40 + ')');
    });
  }
  function velocity(speed) {
    for (const key of ['x1', 'x2']) cursor.setAttribute(key, speed * 100);
    axles.forEach((a, i) => {
      forces[i].textContent = signed(damperForce(tune, setup, a, speed)) + ' N';
    });
  }
  function plotForces() {
    // Each x unit is 0.01 m/s. Both axes use the same signed force scale.
    const curves = axles.map(a => Array.from({length: 161}, (_, i) =>
      damperForce(tune, setup, a, (i - 80) / 100)));
    const limit = 500 * Math.ceil(Math.max(...curves.flat().map(Math.abs)) / 500);
    plot.querySelector('.sp-max').textContent = '+' + limit + ' N';
    plot.querySelector('.sp-min').textContent = '−' + limit + ' N';
    plot.querySelectorAll('path[data-axle]').forEach((path, i) => {
      path.setAttribute('d', 'M' + curves[i].map((v, x) => (x - 80) + ' ' + (-50 * v / limit).toFixed(2)).join('L'));
    });
  }

  const updates = [travel, velocity].map((draw, i) => {
    const range = panels[i].querySelector('input'), output = panels[i].querySelector('output');
    const update = () => {
      const v = range.valueAsNumber;
      output.value = i ? signed(v, 2) + ' m/s' : signed(v) + ' mm';
      range.setAttribute('aria-valuetext', output.value);
      draw(v);
    };
    range.oninput = update;
    panels[i].querySelector('button').onclick = () => {range.value = 0; update()};
    return update;
  });
  return function render(tuning, suspension, group) {
    root.hidden = !suspension || !['悬架', '随动定位', '减振器'].includes(group);
    if (root.hidden) return;
    tune = tuning;
    setup = suspension;
    const graph = group === '减振器';
    panels[0].hidden = graph;
    panels[1].hidden = !graph;
    if (graph) plotForces();
    updates[Number(graph)]();
  };
}
