import {practice} from './practice.js';
import {sample} from './track.js';

// All coordinates are in metres. Project the recorded offset on the
// centreline normal so the same marker position is used on both traces.
const point = ({s, offset}) => {
  const {x, z} = sample(s, offset);
  return [x, z];
};
function cornerDiagram(runs) {
  const road = Array.from({length:123}, (_, i) => i + 190);
  const side = sign => road.map(s => point({s, offset:sign * sample(s).width/2}));
  const boundary = [...side(1), ...side(-1).reverse()];
  const xs = boundary.map(p => p[0]), ys = boundary.map(p => p[1]);
  const x = Math.min(...xs)-3, y = Math.min(...ys)-3;
  const w = Math.max(...xs)+3-x, h = Math.max(...ys)+3-y;
  return `<svg viewBox="${x} ${y} ${w} ${h}" aria-label="Sabine 俯视图，从右下方入弯，左下方出弯">
    <polygon points="${boundary.join(' ')}" fill="#394552" stroke="#c8d5dc" stroke-width=".38"/>
    <polyline points="${side(0).join(' ')}" fill="none" stroke="#c8d5dc" stroke-width=".23" stroke-dasharray="1 1"/>
    ${runs.map((rows,i) => `<polyline class="run-${i}" points="${rows.map(point).join(' ')}"
      fill="none" stroke="currentColor" stroke-width=".55" ${i?'':'stroke-dasharray="1.4 1"'}/>`).join('')}
    <circle class="run-0" r="1.9" fill="none" stroke="currentColor" stroke-width=".7"/>
    <circle class="run-1" r="1.1" fill="currentColor"/></svg>`;
}
function position(rows, station) {
  const i = rows.findIndex(p => p.s >= station);
  if (i < 0) return rows.at(-1);
  if (i === 0) return rows[0];
  const a = rows[i-1], b = rows[i];
  return {s:station, offset:a.offset+(b.offset-a.offset)*(station-a.s)/(b.s-a.s)};
}
function speedBars() {
  return [0,1].map(i => `<div class="run-${i} stop-run"><b>ABS ${i?'开':'关'}</b>
    ${['车速','左前轮'].map(label => `<div><span>${label}</span><i></i><b></b></div>`).join('')}</div>`).join('');
}
export function lessonFigure(root, name) {
  root.hidden = !name;
  if (!name || root.dataset.lesson === name) return;
  root.dataset.lesson = name;
  const turn = name === 'corner', runs = practice(name);
  const extent = Math.max(...runs.map(rows => rows.length)) - 1;
  root.innerHTML = `<div class="trial-picture">${turn ? cornerDiagram(runs) : speedBars()}</div>
    <div class="trial-read">
      <b>${turn?'同样打方向，车头走哪条线？':'100 km/h 全刹时，轮子还在转吗？'}</b>
      <small>${turn?'Sabine 左弯 · 右下进，左下出 · 入弯 60 km/h':'平直干地 · ESP 关 · 速度单位 km/h'} · 原厂冷胎示例</small>
      <label for="trial-slider">${turn?'拖动查看弯道位置':'拖动查看刹车过程'}<output></output></label>
      <input id="trial-slider" type="range" min="${turn?190:0}" max="${turn?312:extent}" value="${turn?302:60}">
      ${(turn?['○ 基准','● 前软后硬']:['ABS 关','ABS 开']).map((label,i) =>
        `<div class="run-${i}"><strong>${label}</strong><span data-result></span></div>`).join('')}
      <p></p>
    </div>`;
  const range = root.querySelector('input');
  const values = root.querySelectorAll('[data-result]');
  const update = () => {
    const index = range.valueAsNumber;
    const title = turn ? index+' m' : (index/60).toFixed(2)+' 秒';
    root.querySelector('output').textContent = title;
    range.setAttribute('aria-valuetext', title);
    const both = runs.map((rows, i) => {
      if (turn) {
        const p = position(rows,index);
        const marker = root.querySelector('circle.run-'+i);
        marker.setAttribute('transform', 'translate('+point(p).join(' ')+')');
        values[i].textContent = p.off ? Math.round(p.s)+' m 处驶出' :
          '车中心距右边线 '+(sample(p.s).width/2-p.offset).toFixed(2)+' m';
        return p;
      }
      const p = rows[Math.min(index,rows.length-1)];
      const bars = root.querySelectorAll('.stop-run.run-'+i+' i');
      [p.kmh,p.wheel].forEach((v,j) => {
        bars[j].style.setProperty('--value', Math.max(0,v)+'%');
        bars[j].nextElementSibling.textContent = v.toFixed(1);
      });
      const state = p.kmh<.1?'已停稳':p.kmh>8&&p.wheel<.1?'前轮抱死':'行驶中';
      values[i].textContent = p.s.toFixed(2)+' m · '+state;
      return p;
    });
    const [a,b] = both;
    root.querySelector('p').textContent = turn ?
      (index<252?'两条线几乎重合。往出口拖，看看哪条更靠近弯外。':
        '只调前后防倾杆，绿色轨迹在出口多留了空间。图中圆点表示车中心。') :
      (a.kmh<.1&&b.kmh<.1?'这次模拟中，开 ABS 少滑了 '+(a.s-b.s).toFixed(2)+' 米。':
        a.kmh>8&&a.wheel<.1?'看上面那组，车轮停了，车身还在往前滑。':
        '对比车速和左前轮的速度。拖到末尾，看看两次分别滑了多远。');
  };
  range.oninput = update;
  update();
}
