import {vehicleSpecs} from '../drive_dynamics.js';
import {trackAir} from './powertrain.js';
import {sample} from './track.js';
import {fields, normalizeTune, trackKit} from './tuning.js';

const tips = {
  '悬架': '弹簧 K 越大，悬架越硬。阻尼越大，减振器越难快速压缩和回弹。',
  '轮胎': '冷胎压用表压，也会影响滚阻。μ 是干地抓地基准，刹车和转向共用轮胎的抓地力。',
  '车轮定位': '负外倾让轮顶向内。束角按单轮计算，正值让轮胎前端向内。阿克曼 0% 为平行转向，100% 为理想几何。',
  '进排气': '目标增压是满负荷时的表压。进气压损和排气背压越大，发动机的输出越低。',
  '环境': '气压随赛道海拔变化。气温、气压和湿度影响进气和风阻。提高湿度不会让赛道变湿。'
};

// One sprung mass per corner. This static estimate omits tyre compliance
// and cross-wheel coupling; the driving solver still includes both.
function suspension(tune, axle, unsprung) {
  const m = vehicleSpecs['2025'].staticLoad[axle === 'F' ? 0 : 2] / 9.81 - unsprung;
  const k = 1000 * tune['spring' + axle], c = tune['damper' + axle];
  const hz = Math.sqrt(k / m) / (2 * Math.PI), ratio = c / (2 * Math.sqrt(k * m));
  return hz.toFixed(2) + ' Hz / ' + ratio.toFixed(2);
}

function control({key, label, unit, min, max, step}) {
  const id = 'lab-' + key;
  const bounds = `min="${min}" max="${max}" step="${step}"`;
  return `<div class="lab-control">
    <div class="lab-line">
      <label for="${id}">${label}</label>
      <input id="${id}" type="number" ${bounds} aria-describedby="${id}-unit">
      <span id="${id}-unit">${unit}</span>
    </div>
    <input id="${id}-range" type="range" ${bounds} aria-label="${label}滑条" aria-describedby="${id}-unit">
    <div class="lab-scale"><span>${min}</span>
      <button title="恢复${label}的基准值"></button><span>${max}</span>
    </div>
  </div>`;
}

export function mountLab(root, onChange) {
  const groups = [...new Set(fields.map(f => f.group))];
  const find = selector => root.querySelector(selector);
  root.innerHTML = `
    <button id="lab-toggle" aria-label="工程调校" aria-controls="lab-body" aria-expanded="false" aria-pressed="false">
      <svg aria-hidden="true"><use href="#settings"/></svg><b>工程调校</b>
      <span id="lab-summary"></span><strong></strong><span class="toggle"></span>
    </button>
    <div id="lab-body" hidden>
      <div class="lab-tools">
        <div class="lab-groups" role="group" aria-label="调校类别">
          ${groups.map(group => `<button data-group="${group}">${group}</button>`).join('')}
        </div>
        <button id="dynamic-tyres" aria-pressed="false" aria-describedby="tyre-hint">
          动态轮胎<span class="toggle"></span>
        </button>
        <button id="lab-reset">全部复位</button>
      </div>
      <p id="tyre-hint"></p>
      <div class="lab-guidance">
        <p id="lab-tip"></p>
        <div id="lab-suspension" title="按单轮簧上质量估算，忽略轮胎变形和防倾杆耦合">
          <span>固有频率 / 阻尼比估算</span>
          <span>前 <b id="lab-front"></b></span><span>后 <b id="lab-rear"></b></span>
        </div>
        <div id="lab-density">T13 起点估算 <b id="lab-rho"></b></div>
      </div>
      <div class="lab-controls">${fields.map(control).join('')}</div>
    </div>`;
  const toggle = find('#lab-toggle'), reset = find('#lab-reset');
  const buttons = root.querySelectorAll('[data-group]');
  const tyreButton = find('#dynamic-tyres');
  let chassis, enabled, tune, baseline, dynamic;
  toggle.onclick = () => onChange(!enabled, tune, dynamic);
  tyreButton.onclick = () => onChange(true, tune, !dynamic);
  reset.onclick = () => onChange(true, baseline, dynamic);

  // Build the controls only once so preference updates preserve pointer capture.
  const controls = fields.map(({key, group, step}) => {
    const number = find('#lab-' + key), range = find('#lab-' + key + '-range');
    const row = number.closest('.lab-control'), restore = row.querySelector('button');
    const precision = Math.max(0, Math.ceil(-Math.log10(step)));
    const change = value => onChange(true, normalizeTune(chassis, {...tune, [key]: value}), dynamic);
    restore.onclick = () => change(baseline[key]);
    range.oninput = () => change(range.valueAsNumber);
    number.onchange = () => {
      if (Number.isFinite(number.valueAsNumber)) change(number.valueAsNumber);
    };
    number.onblur = () => { number.value = tune[key].toFixed(precision); };
    number.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) number.blur();
    };
    return {key, group, row, number, range, restore, precision};
  });
  function select(group) {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.group === group));
    for (const c of controls) c.row.hidden = c.group !== group;
    find('#lab-tip').textContent = tips[group];
    find('#lab-suspension').hidden = group !== '悬架';
    find('#lab-density').hidden = group !== '环境';
  }
  for (const b of buttons) b.onclick = () => select(b.dataset.group);
  select(groups[0]);

  return function render(kit, active, values, dynamicTyres) {
    chassis = kit;
    enabled = active;
    dynamic = dynamicTyres;
    tune = values;
    baseline = normalizeTune(kit);
    const changed = fields.filter(({key}) => tune[key] !== baseline[key]);
    const name = kit === 'track' ? '赛道套件' : '原厂底盘';
    toggle.setAttribute('aria-pressed', String(active));
    toggle.setAttribute('aria-expanded', String(active));
    toggle.querySelector('strong').textContent = active ? '已开启' : '已关闭';
    find('#lab-summary').textContent = active ?
      `${name} · ${changed.length ? '已改 ' + changed.length + ' 项' : '基准值'} · 改动在重新发车后生效` :
      groups.join(' · ');
    find('#lab-body').hidden = !active;
    if (!active) return;
    tyreButton.setAttribute('aria-pressed', String(dynamic));
    find('#tyre-hint').textContent = dynamic ?
      '冷胎发车，胎温、热压和磨损随驾驶变化。过线后延续，重新发车换新胎。' :
      '沿用固定胎压和即时侧向力。开启动态轮胎可体验暖胎过程，成绩单独记录。';
    reset.disabled = !changed.length;
    const unsprung = kit === 'track' ? trackKit.unsprung : 41;
    find('#lab-front').textContent = suspension(tune, 'F', unsprung);
    find('#lab-rear').textContent = suspension(tune, 'R', unsprung);
    const air = trackAir(tune, sample(0).y);
    find('#lab-rho').textContent = air.kpa.toFixed(1) + ' kPa · ' + air.density.toFixed(3) + ' kg/m³';
    for (const b of buttons) {
      b.classList.toggle('modified', changed.some(f => f.group === b.dataset.group));
    }
    for (const {key, row, number, range, restore, precision} of controls) {
      const modified = tune[key] !== baseline[key];
      row.classList.toggle('modified', modified);
      restore.disabled = !modified;
      restore.textContent = '基准 ' + baseline[key].toFixed(precision);
      const value = tune[key].toFixed(precision);
      if (number.value !== value) number.value = value;
      if (range.valueAsNumber !== tune[key]) range.value = value;
    }
  };
}
