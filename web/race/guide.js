import {lessonFigure} from './lesson-figure.js';

// Keep the short, per-control definitions alongside the practice sessions.
// The suffix on an axle field identifies the front or rear setting.
const definitions = {
  spring: '轮子上移 1 毫米，弹簧要多用多少力托住车身。数值大，过弯时车身较平，颠簸路面也更容易把冲击传给车身。',
  damper: '减振器给弹簧的伸缩加阻力。太小，过坎后车还晃几下。太大，轮子可能跟不上连续的起伏。开启动态悬架后，各档阻尼都以这里的数值为基准。',
  barF: '防倾杆把左右车轮连在一起。前杆越硬，过弯时两只前轮分担的重量差距越大，车头可能更容易往弯外跑。',
  barR: '后杆越硬，过弯时两只后轮分担的重量差距越大。车头可能更容易转进去，车尾也更容易向外滑。',
  pressure: '发车前轮胎里的气压。气压低些，轮胎更容易变形，滚动阻力也会增大。开启动态轮胎后，跑热的胎压还会上升。',
  mu: '模拟轮胎在干地上能提供多少抓地力。调大相当于换了更黏的胎，也会影响加速和刹车。比较底盘时先保持不变。',
  camber: '从车头看车轮，负值让轮顶向车内倾。合适的负外倾能让外侧轮在弯里更直，过大则会损失直线抓地力。',
  toe: '从上往下看，正值让同轴两轮的前端相互靠近，负值让它们分开。两轮的指向都会变，先试 0.01° 的差别。',
  ackermann: '转弯时，内侧轮走的圈更小。100% 让内轮按低速转弯的几何关系多转一点，0% 让左右前轮平行。按 T 看「车轮转角」。',
  camberGain: '轮子向上压缩 50 毫米时，在静态外倾角上再加多少。负值让轮顶进一步内收。拖动「右轮行程」可以预览，车身侧倾也会影响实跑结果。',
  toeGain: '轮子向上压缩 50 毫米时，束角要变多少。正值让轮子前端向内转。左右轮压缩量不同，即使方向盘不动，车也可能改变方向。',
  bump: '刹车点头、入弯侧倾时，减振器缓慢缩短。调高会让车身压下去的过程更慢。100% 表示沿用「悬架」里的阻尼。',
  rebound: '松刹车或出弯时，弹簧把车身托回去。调高让回弹慢些，过大则可能来不及恢复就遇到下一次起伏。',
  fastBump: '轮子突然压上路肩时，减振器迅速缩短。调低能缓和冲击，太低可能压到底。「高速」看减振器伸缩有多快，与车速无关。',
  fastRebound: '轮子离开路肩时，减振器迅速伸长。太慢，轮子可能来不及落回地面。太快，又可能多弹几下。',
  boostBar: '涡轮把空气压进发动机，这里设定全油门时希望增加的压力。调高可能增强动力，也会使进气更热。实际压力需要时间才能升起来。',
  intakeKpa: '空气经过进气管路时损失的压力。数值越大，发动机吸到的空气越少，高转速大油门时最明显。',
  exhaustKpa: '废气排出时遇到的阻力。数值越大，发动机要花更多力气排气，能用来加速的动力就少些。',
  tempC: '气温低时，同样体积的空气通常含有更多氧气，风阻也会变大。动态轮胎还会从更低的温度起跑。',
  kpa: '整条赛道都用这个值推算当地气压。海拔越高，气压越低。对照「T13 起点估算」就能看到起点的实际模拟值。',
  rh: '在气温、气压相同时，湿度升高，空气中可供燃烧的氧气会减少。这里的湿度只影响空气，赛道仍是干的。'
};

export const explain = key => definitions[key] ?? definitions[key.replace(/[FR]$/, '')];

const motion = ['#dynamic-suspension', '动态悬架'];
const lessons = [
  {
    title: '弯里转不进', figure:'corner', needs: motion, group: '悬架', target: ['#bar-trial', '防倾杆对照'],
    steps: [
      ['先跑一次 Sabine', '选原厂底盘，打开动态轮胎和动态悬架，在「悬架」选防倾杆「基准」。约 60 km/h 进左弯，留意出口离右边线有多远。'],
      ['再试「前软后硬」', '这次只换防倾杆组合。重新发车，用相近的车速、路线和方向盘角度再过一次弯。'],
      ['观察出口', '离右边线更远，说明车头更容易转进去。后杆变硬，车尾也可能更容易甩出去，若要频繁修正就先换回「基准」。']
    ]
  },
  {
    title: '重刹抱死', figure:'brake', needs: ['#dynamic-wheels', '独立轮速'], target: ['#wheel-abs', 'ABS 防抱死'],
    steps: [
      ['在游戏里直线全刹', '打开独立轮速和 ABS 防抱死。发车驶过方格线，稍加速，保持直行踩满刹车。留意仪表上的「ABS 减压」。'],
      ['看轮子有没有停转', '按 T，选「本圈」→「轮周速度」。白色点线是车速。车还在走，某个轮子的速度却降到零，就叫抱死。'],
      ['只关 ABS 再试', '保持 ESP 不变，重新发车，在同一位置、同样车速全刹。对比轮速和「ABS 减压」。试完再打开 ABS。']
    ]
  },
  {
    title: '冷胎打滑', needs: ['#dynamic-tyres', '动态轮胎'], group: '轮胎', target: ['#lab-pressureF', '前冷胎压'],
    steps: [
      ['看看胎温', '打开动态轮胎。跑过一个弯，按 T 看「胎面温度」和「抓地倍率」。冷胎还没热起来，先慢一点进弯。'],
      ['只改前胎压', '记下前冷胎压，试着加 5 kPa。例如从 230 改到 235。保留后胎压和摩擦系数，重新发车。'],
      ['对比同一个弯', '看相同里程的「热态胎压」和「抓地倍率」。胎压升高也会让胎更硬，若更容易滑就调回原值。']
    ]
  },
  {
    title: '压路肩太颠', needs: motion, group: '减振器', target: ['#lab-fastBumpF', '前高速压缩'],
    steps: [
      ['感受第一次冲击', '打开动态悬架，轻压同一段红白路肩。轮子突然被顶起，减振器迅速缩短，这就是「高速压缩」。'],
      ['减小前轮阻力', '只把「前高速压缩」降低 5 个百分点，例如从 62% 改到 57%。让轮子更容易向上移动。'],
      ['看余下的晃动', '同速再试，车头撞击感有没有变轻？按 T 看「悬架行程」。若压得很深、随后晃得更厉害，就调回原值。']
    ]
  },
  {
    title: '弯里轮子外斜', needs: motion, group: '车轮定位', target: ['#lab-camberF', '前外倾角'],
    steps: [
      ['找到弯外的轮子', '打开动态悬架。左弯里右轮承受更多重量，按 T 看「动态外倾角」。右前轮读数为正，说明轮顶向外倾。'],
      ['试一点负外倾', '若弯里右前轮一直向外斜，只把「前外倾角」减小 0.5°，例如从 0° 改到 −0.5°。'],
      ['兼顾直线', '同速过弯，观察右前轮是否更接近直立。角度过大可能让直线刹车变差，试跑时也检查刹车表现。']
    ]
  },
  {
    title: '颠簸时跑偏', needs: motion, group: '随动定位', target: ['#lab-toeGainF', '前束角变化'],
    steps: [
      ['先拖动预览', '打开动态悬架。到「随动定位」拖动「右轮行程」，看轮子前端会不会左右转。这个滑块只做演示。'],
      ['让前轮少转一点', '把「前束角变化」设为 0，保留静态束角。这会让前轮的朝向不再跟着悬架压缩量改变。'],
      ['再走同一段路', '按 T 看「动态束角」。若车轮指向更稳定，车仍跑偏，说明还有别的因素。先恢复原值再试下一项。']
    ]
  },
  {
    title: '出弯提速慢', group: '进排气', target: ['#lab-boostBar', '目标增压表压'],
    steps: [
      ['等方向回正', '出弯后直线加速，按 T 看「进气与动力」。从踩油门到「实际增压」升起来需要一点时间。'],
      ['只调增压目标', '把「目标增压表压」提高 0.05 bar，例如从 1.20 改到 1.25。进气压损和排气背压先保持原值。'],
      ['比同一段加速', '从同一速度开始，看相同里程处的车速和「动力倍率」。动力更大、前轮却开始打滑时，加速未必更快。']
    ]
  },
  {
    title: '气温的影响', group: '环境', target: ['#lab-tempC', '气温'],
    steps: [
      ['记下空气密度', '在「环境」查看「T13 起点估算」。kg/m³ 表示每立方米空气有多重。'],
      ['只改气温', '把气温从 20 °C 改到 30 °C，保持气压和湿度不变。看起点空气密度如何变化。'],
      ['上直道验证', '热空气较稀，风阻减小，发动机能吸到的氧气也少。按 T 看「进气与动力」，对照相同路段的动力倍率。']
    ]
  }
];

// Readiness only determines where the guide points. Reading a lesson and
// following its shortcut must never change a driving preference or PB group.
export function mountGuide(root, select) {
  const find = selector => root.querySelector(selector);
  const guide = find('#lab-guide');
  const available = lessons.filter(l => !l.needs || find(l.needs[0]));
  guide.innerHTML = `
    <button id="guide-toggle" aria-controls="guide-body" aria-expanded="false">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>
      <b>调校入门</b><span>从 Sabine 弯开始，跟着试两次</span>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div id="guide-body" hidden>
      <div id="guide-topics" role="group" aria-label="试车教程">
        ${available.map(l => `<button aria-controls="guide-steps">${l.title}</button>`).join('')}
      </div>
      <div id="guide-figure" hidden></div>
      <ol id="guide-steps" aria-live="polite"></ol>
      <div id="guide-actions">
        <span>先记下原值，每次只改一项，改好后重新发车。点参数旁的问号看说明，点滑条下的「基准」恢复默认值。</span>
        <button id="guide-locate" title="只定位到对应设置，保留你的参数"></button>
      </div>
    </div>`;
  const toggle = find('#guide-toggle'), body = find('#guide-body'), jump = find('#guide-locate');
  const topics = [...guide.querySelectorAll('#guide-topics button')];
  let lesson = available[0];
  function destination() {
    const enabled = selector => find(selector)?.getAttribute('aria-pressed') === 'true';
    if (!enabled('#lab-toggle')) return ['#lab-toggle', '工程调校开关'];
    if (lesson.needs && !enabled(lesson.needs[0])) return lesson.needs;
    return lesson.target;
  }
  function refresh() {
    if (!body.hidden) jump.textContent = '定位到' + destination()[1] + ' →';
  }
  function show(index) {
    lesson = available[index];
    lessonFigure(find('#guide-figure'), lesson.figure);
    topics.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    find('#guide-steps').innerHTML = lesson.steps.map(([title, text]) =>
      `<li><b>${title}</b>${text}</li>`).join('');
    refresh();
  }
  topics.forEach((b, i) => b.onclick = () => show(i));
  toggle.onclick = () => {
    body.hidden = !body.hidden;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    if (!body.hidden) {
      show(available.indexOf(lesson));
      guide.scrollIntoView({block:'nearest'});
    }
  };
  jump.onclick = () => {
    const destinationNow = destination();
    if (destinationNow === lesson.target && lesson.group) select(lesson.group);
    const control = find(destinationNow[0]);
    // Focus the whole control to avoid popping up a touch keyboard on jump.
    const target = control.closest('.lab-control') || control;
    if (target.tagName !== 'BUTTON') target.tabIndex = -1;
    target.classList.add('guide-target');
    target.addEventListener('blur', () => target.classList.remove('guide-target'), {once: true});
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  };
  return refresh;
}
