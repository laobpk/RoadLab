import {vehicleSpecs} from '../drive_dynamics.js';
import {trackAir} from './powertrain.js';
import {sample} from './track.js';
import {fields, normalizeTune, trackKit} from './tuning.js';
import {normalizeSuspension, suspensionFields} from './suspension.js';
import {mountSuspensionPreview} from './suspension-preview.js';
import {mountGuide, explain} from './guide.js';

const tips = {
  '悬架': '弹簧 K 越大，悬架越硬。阻尼越大，减振器越难快速压缩和回弹。',
  '随动定位': '每压缩 50 mm，外倾角和束角在静态定位值上增加下列角度。负外倾让轮顶内收，正束角让轮胎前端向内。',
  '减振器': '百分比以「悬架」里的阻尼为基准。低速和高速指减振器速度。超过 0.10 m/s 的部分按高速比例计算。',
  '轮胎': '冷胎压用表压，也会影响滚阻。μ 是干地抓地基准，刹车和转向共用轮胎的抓地力。',
  '车轮定位': '负外倾让轮顶向内。束角按单轮计算，正值让轮胎前端向内。阿克曼 0% 为平行转向，100% 为理想几何。',
  '进排气': '目标增压是满负荷时的表压。进气压损和排气背压越大，发动机的输出越低。',
  '环境': '气压随赛道海拔变化。气温、气压和湿度影响进气和风阻。提高湿度不会让赛道变湿。'
};

// One sprung mass per corner. This static estimate omits tyre compliance
// and cross-wheel coupling; the driving solver still includes both.
function suspension(tune, axle, unsprung, rates) {
  const m = vehicleSpecs['2025'].staticLoad[axle === 'F' ? 0 : 2] / 9.81 - unsprung;
  const k = 1000 * tune['spring' + axle], c = tune['damper' + axle];
  const hz = Math.sqrt(k / m) / (2 * Math.PI), ratio = c / (2 * Math.sqrt(k * m));
  const damping = rates ? ['bump','rebound'].map(k => (ratio * rates[k + axle] / 100).toFixed(2)).join(' / ') :
    ratio.toFixed(2);
  return hz.toFixed(2) + ' Hz / ' + damping;
}

function control({key, label, unit, min, max, step}) {
  const id = 'lab-' + key;
  const bounds = `min="${min}" max="${max}" step="${step}"`;
  return `<div class="lab-control">
    <div class="lab-line">
      <div class="lab-label">
        <label for="${id}">${label}</label>
        <button type="button" class="lab-why" aria-label="${label}说明" aria-expanded="false" aria-controls="${id}-help">?</button>
      </div>
      <input id="${id}" type="number" ${bounds} aria-describedby="${id}-unit ${id}-help">
      <span id="${id}-unit">${unit}</span>
    </div>
    <div id="${id}-help" class="lab-help" hidden>${explain(key)}</div>
    <input id="${id}-range" type="range" ${bounds} aria-label="${label}滑条" aria-describedby="${id}-unit ${id}-help">
    <div class="lab-scale"><span>${min}</span>
      <button title="恢复${label}的基准值"></button><span>${max}</span>
    </div>
  </div>`;
}

export function mountLab(root, onChange) {
  const definitions = [...fields, ...suspensionFields];
  const groups = ['悬架','随动定位','减振器','轮胎','车轮定位','进排气','环境'];
  const find = selector => root.querySelector(selector);
  root.innerHTML = `
    <button id="lab-toggle" aria-label="工程调校" aria-controls="lab-body" aria-expanded="false" aria-pressed="false">
      <svg aria-hidden="true"><use href="#settings"/></svg><b>工程调校</b>
      <span id="lab-summary"></span><strong></strong><span class="toggle"></span>
    </button>
    <div id="lab-guide"></div>
    <div id="lab-body" hidden>
      <div class="lab-tools">
        <div class="lab-groups" role="group" aria-label="调校类别">
          ${groups.map(group => `<button data-group="${group}">${group}</button>`).join('')}
        </div>
        <button id="dynamic-tyres" aria-pressed="false" aria-describedby="tyre-hint">
          动态轮胎<span class="toggle"></span>
        </button>
        <button id="dynamic-suspension" aria-pressed="false" aria-describedby="tyre-hint">
          动态悬架<span class="toggle"></span>
        </button>
        <button id="dynamic-wheels" aria-pressed="false" aria-describedby="tyre-hint">
          独立轮速<span class="toggle"></span>
        </button>
        <button id="wheel-abs" aria-pressed="true" aria-describedby="tyre-hint" hidden>
          ABS 防抱死<span class="toggle"></span>
        </button>
        <button id="lab-reset">全部复位</button>
      </div>
      <p id="tyre-hint"></p>
      <div class="lab-guidance">
        <p id="lab-tip"></p>
        <div id="lab-suspension" title="按单轮簧上质量估算，忽略轮胎变形和防倾杆耦合">
          <span id="lab-hz">固有频率 / 阻尼比估算</span>
          <span>前 <b id="lab-front"></b></span><span>后 <b id="lab-rear"></b></span>
        </div>
        <div id="lab-density">T13 起点估算 <b id="lab-rho"></b></div>
      </div>
      <div id="suspension-preview" hidden></div>
      <div id="bar-trial" hidden>
        <b>防倾杆对照</b>
        <div role="group" aria-label="防倾杆对照">
          <button data-shift="4">前硬后软</button>
          <button data-shift="0">基准</button>
          <button data-shift="-4">前软后硬</button>
        </div>
        <span>从基准在前后轴之间转移 4 N/mm，其他参数保持不变。</span>
      </div>
      <div class="lab-controls">${definitions.map(control).join('')}</div>
    </div>`;
  const toggle = find('#lab-toggle'), reset = find('#lab-reset');
  const buttons = root.querySelectorAll('[data-group]');
  const tyreButton = find('#dynamic-tyres');
  const motionButton = find('#dynamic-suspension');
  const wheelButton = find('#dynamic-wheels'), absButton = find('#wheel-abs');
  const preview = mountSuspensionPreview(find('#suspension-preview'));
  const trials = root.querySelectorAll('[data-shift]');
  let chassis, enabled, tune, baseline, dynamic, motion, rates, reference, selected = '悬架';
  let wheels, abs;
  wheelButton.onclick = () => onChange(true, tune, dynamic, motion, rates, !wheels, abs);
  absButton.onclick = () => onChange(true, tune, dynamic, motion, rates, wheels, !abs);
  toggle.onclick = () => onChange(!enabled, tune, dynamic, motion, rates);
  tyreButton.onclick = () => onChange(true, tune, !dynamic, motion, rates);
  motionButton.onclick = () => onChange(true, tune, dynamic, !motion, rates);
  reset.onclick = () => onChange(true, baseline, dynamic, motion, motion ? reference : rates);
  const changeRates = patch => onChange(true, tune, dynamic, motion, normalizeSuspension(chassis, {...rates, ...patch}));
  for (const b of trials) b.onclick = () => {
    const shift = +b.dataset.shift;
    changeRates({barF: reference.barF + shift, barR: reference.barR - shift});
  };

  // Build the controls only once so preference updates preserve pointer capture.
  const controls = definitions.map(({key, group, step}, index) => {
    const extra = index >= fields.length;
    const number = find('#lab-' + key), range = find('#lab-' + key + '-range');
    const row = number.closest('.lab-control'), restore = row.querySelector('.lab-scale button');
    const why = row.querySelector('.lab-why'), help = row.querySelector('.lab-help');
    why.onclick = () => {
      help.hidden = !help.hidden;
      why.setAttribute('aria-expanded', String(!help.hidden));
    };
    const precision = Math.max(0, Math.ceil(-Math.log10(step)));
    const change = value => extra ? changeRates({[key]: value}) :
      onChange(true, normalizeTune(chassis, {...tune, [key]: value}), dynamic, motion, rates);
    restore.onclick = () => change((extra ? reference : baseline)[key]);
    range.oninput = () => change(range.valueAsNumber);
    number.onchange = () => {
      if (Number.isFinite(number.valueAsNumber)) change(number.valueAsNumber);
    };
    number.onblur = () => { number.value = (extra ? rates : tune)[key].toFixed(precision); };
    number.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) number.blur();
    };
    return {key, group, row, number, range, restore, precision, extra};
  });
  function select(group) {
    const extraOnly = name => name === '减振器' || name === '随动定位';
    if (!motion && extraOnly(group)) group = '悬架';
    selected = group;
    for (const b of buttons) {
      b.hidden = !motion && extraOnly(b.dataset.group);
      b.setAttribute('aria-pressed', String(b.dataset.group === group));
    }
    for (const c of controls) c.row.hidden = c.group !== group || (c.extra && !motion);
    find('#lab-tip').textContent = motion && group === '悬架' ?
      '防倾杆根据左右轮行程差产生反向作用力。拖动右轮行程可预览力的变化。' : tips[group];
    find('#lab-suspension').hidden = group !== '悬架';
    find('#lab-density').hidden = group !== '环境';
    find('#bar-trial').hidden = !motion || group !== '悬架';
    preview(tune, motion ? rates : null, group);
  }
  for (const b of buttons) b.onclick = () => select(b.dataset.group);
  const updateGuide = mountGuide(root, select);

  return function render(kit, active, values, dynamicTyres, advanced, suspensionTune, independent, antiLock) {
    chassis = kit;
    enabled = active;
    dynamic = dynamicTyres;
    motion = advanced;
    rates = suspensionTune;
    wheels = independent;
    abs = antiLock;
    wheelButton.setAttribute('aria-pressed', String(wheels));
    absButton.hidden = !wheels;
    absButton.setAttribute('aria-pressed', String(abs));
    reference = normalizeSuspension(kit);
    tune = values;
    baseline = normalizeTune(kit);
    const changed = fields.filter(({key}) => tune[key] !== baseline[key]);
    if (motion) changed.push(...suspensionFields.filter(({key}) => rates[key] !== reference[key]));
    const name = kit === 'track' ? '赛道套件' : '原厂底盘';
    toggle.setAttribute('aria-pressed', String(active));
    toggle.setAttribute('aria-expanded', String(active));
    toggle.querySelector('strong').textContent = active ? '已开启' : '已关闭';
    find('#lab-summary').textContent = active ?
      `${name} · ${changed.length ? '已改 ' + changed.length + ' 项' : '基准值'} · 改动在重新发车后生效` :
      '悬架 · 轮胎 · 车轮定位 · 进排气 · 环境';
    find('#lab-body').hidden = !active;
    if (!active) { updateGuide(); return; }
    tyreButton.setAttribute('aria-pressed', String(dynamic));
    motionButton.setAttribute('aria-pressed', String(motion));
    find('#tyre-hint').textContent = (dynamic ?
      '冷胎发车，过线后延续胎温和磨损，重新发车换新胎。' : '使用固定胎压和即时侧向力。') +
      (motion ? '车轮角度随悬架行程变化。' : '开启动态悬架可调防倾杆和减振器。') +
      (wheels ? (abs ? '急刹时，ABS 会单独放松快要抱死的车轮。' : 'ABS 已关闭，急刹可能让车轮停止转动，转向变弱。') :
        '开启独立轮速可对比 ABS 开关。');
    reset.disabled = !changed.length;
    const unsprung = kit === 'track' ? trackKit.unsprung : 41;
    find('#lab-hz').textContent = motion ? '固有频率 / 低速压缩与回弹阻尼比' : '固有频率 / 阻尼比估算';
    find('#lab-front').textContent = suspension(tune, 'F', unsprung, motion && rates);
    find('#lab-rear').textContent = suspension(tune, 'R', unsprung, motion && rates);
    for (const b of trials) {
      const shift = +b.dataset.shift;
      const match = Math.abs(rates.barF - reference.barF - shift) < .001 &&
        Math.abs(rates.barR - reference.barR + shift) < .001;
      b.setAttribute('aria-pressed', String(match));
    }
    select(selected);
    updateGuide();
    const air = trackAir(tune, sample(0).y);
    find('#lab-rho').textContent = air.kpa.toFixed(1) + ' kPa · ' + air.density.toFixed(3) + ' kg/m³';
    for (const b of buttons) {
      b.classList.toggle('modified', changed.some(f => f.group === b.dataset.group));
    }
    for (const {key, row, number, range, restore, precision, extra} of controls) {
      const original = (extra ? reference : baseline)[key], current = (extra ? rates : tune)[key];
      const modified = current !== original;
      row.classList.toggle('modified', modified);
      restore.disabled = !modified;
      restore.textContent = '基准 ' + original.toFixed(precision);
      const value = current.toFixed(precision);
      if (number.value !== value) number.value = value;
      if (range.valueAsNumber !== current) range.value = value;
    }
  };
}
