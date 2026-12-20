import {simulateCrossing,sceneAt} from './drive_blind.js';
import {drawBlindMap} from './drive_blind_map.js';
import {lastBlind,saveBlind,eraseBlind} from './drive_records.js';

const markup=`
 <div class="bz-head">
  <div><small>ROADLAB　/　URBAN　　1.9.1</small><h2>鬼探头 <span>盲区横穿</span></h2></div>
  <div class="bz-row bz-history"><button data-bz-load hidden>上次试驾</button><button data-bz-delete hidden>清除</button><button data-bz-save>导出数据</button><button data-bz-close>返回驾驶　×</button></div>
 </div>
 <div class="bz-main">
  <section class="bz-replay">
   <div class="bz-shot">
    <canvas data-bz-scene aria-label="遮挡横穿三维复盘"></canvas>
    <div class="bz-top"><span data-bz-status></span><button data-bz-camera title="切换镜头 (C)">侧后　C</button></div>
    <div class="bz-bottom"><div><b data-bz-kmh></b> km/h</div><span data-bz-room></span></div>
   </div>
   <div class="bz-strip">
    <div><span>油门</span><i><i data-bz-gasbar></i></i><b data-bz-gas></b></div>
    <div><span>制动</span><i><i data-bz-brakebar></i></i><b data-bz-brake></b></div>
    <div><span data-bz-margin-label>预计停车余量</span><b data-bz-reserve></b></div>
   </div>
   <div class="bz-sub"><b>车速对照　km/h</b><div data-bz-legend></div></div>
   <canvas data-bz-chart aria-label="横轴为仿真时间，点击曲线回看"></canvas>
   <div class="bz-controls">
    <button data-bz-play>▶ 播放</button><input type="range" data-bz-time min="0" max="540" step="1" aria-label="横穿复盘时间">
    <output data-bz-clock></output><button data-bz-rate>½ ×</button>
   </div>
  </section>
  <section class="bz-side">
   <div class="bz-sub"><b>视线分析</b><span class="bz-key" data-bz-shadow><i></i> 条纹为遮挡区</span></div>
   <canvas data-bz-map aria-label="复盘全景，虚线圈标出遮挡中的目标"></canvas>
   <div class="bz-sub bz-read"><span data-bz-view></span><span data-bz-acc></span></div>
   <div class="bz-table"><div><span>切换复盘</span><span>首次制动</span><span>盲区最小余量</span><span>结果</span></div><div data-bz-rows></div></div>
   <div class="bz-marks">
    <button data-bz-ready>备刹 <b></b></button><button data-bz-seen>人露出 <b></b></button>
    <button data-bz-track>确认目标 <b></b></button><button data-bz-clear>看清入口 <b></b></button>
    <button data-bz-end>通过 <b></b></button>
   </div>
   <p data-bz-explain></p>
   <details class="bz-math"><summary>停车余量怎么算？</summary><div data-bz-math></div></details>
  </section>
 </div>
 <div class="bz-foot">
  <div class="bz-row bz-options">
   <div class="bz-types" aria-label="横穿目标"><button data-kind="ped" aria-pressed="true">行人</button><button data-kind="bike" aria-pressed="false">骑行者</button><button data-kind="empty" aria-pressed="false">无人</button></div>
   <select data-bz-speed aria-label="初速"><option value="40">40 km/h</option><option value="50" selected>50 km/h</option><option value="60">60 km/h</option></select>
   <select data-bz-delay aria-label="横穿时机"><option value="-0.55">早 0.55 秒</option><option value="0" selected>标准时机</option><option value="0.55">晚 0.55 秒</option><option value="4">先等再走</option></select>
   <select data-bz-sight aria-label="入口视野"><option value="van">货车遮挡</option><option value="open">视野开阔</option></select>
   <label title="固定低附着压力测试"><input type="checkbox" data-bz-wet> 雨天低附着</label>
  </div>
  <div class="bz-row bz-actions"><button data-bz-auto>智驾实跑</button><button data-bz-human>我来开</button><button class="primary" data-bz-quiz>随机盲测　→</button></div>
 </div>
 <div class="bz-caption"><span data-bz-info></span><span data-bz-note role="status"></span></div>`;
const colors=['#69f0d2','#ffb46b','#a4b6ff'];
const names=['预判备刹','见人再刹','我的驾驶'];
const kinds={ped:'行人',bike:'骑行者',empty:'无人'};
const sec=t=>t==null?'—':t.toFixed(2)+' s';
const km=v=>(v*3.6).toFixed(1);
const metres=m=>m==null?'—':(m>0?'+':'')+m.toFixed(2)+' m';
function pedals(f){
 if(!f.t)return '初始状态';
 const gas=f.inputGas??f.gas,brake=f.inputBrake??f.brake;
 if(gas>.02&&brake>.02)return '同时踩下';
 if(brake>.02)return '制动中';
 if(gas>.02)return '给油中';
 if(f.auto&&f.cover)return f.v<.01?'停车等待':'松油备刹';
 return f.auto?'滑行':'两踏板松开';
}
const crossed=stats=>stats.passed!=null;
function plot(canvas,runs,chosen,frame){
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio);
 if(w<2||h<2)return;
 const W=Math.round(w*dpr),H=Math.round(h*dpr);
 if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
 const g=canvas.getContext('2d'),tMax=Math.max(...runs.map(r=>r.stats.elapsed));
 const top=Math.max(60,...runs.map(r=>Math.ceil(Math.max(...r.frames.map(f=>f.v*3.6))/10)*10));
 const x=t=>30+(w-41)*t/tMax,y=k=>10+(h-22)*(1-k/top);
 g.setTransform(W/w,0,0,H/h,0,0);g.clearRect(0,0,w,h);
 // Show only the selected vehicle's geometrically blocked interval.
 const series=runs[chosen].frames;
 g.fillStyle='#f8b75716';
 for(let j=0;j<series.length;){
  if(!series[j].blind){j++;continue}
  const a=x(series[j].t);
  while(j<series.length&&series[j].blind)j++;
  g.fillRect(a,5,x((series[j]??series.at(-1)).t)-a,h-13);
 }
 g.font='11px Consolas,monospace';g.textAlign='right';
 for(const k of [0,top/2,top]){
  g.fillStyle='#a3bac9';g.fillText(k,22,y(k)+3);
  g.fillStyle='#314453';g.fillRect(30,y(k),w-41,1);
 }
 for(let t=1;t<tMax;t++){g.fillStyle='#ffffff0c';g.fillRect(x(t),9,1,h-21)}
 for(const i of runs.map((_,i)=>i).sort((a,b)=>(a===chosen)-(b===chosen))){
  const run=runs[i],last=run.frames.at(-1);
  g.strokeStyle=colors[i];g.lineWidth=i===chosen?2.6:1.7;
  g.beginPath();for(const f of run.frames)g.lineTo(x(f.t),y(f.v*3.6));g.stroke();
  if(last.contact){
   const X=x(last.t),Y=y(last.v*3.6);
   g.strokeStyle='#ff8178';g.lineWidth=2.6;g.beginPath();g.moveTo(X-4,Y-4);g.lineTo(X+4,Y+4);g.moveTo(X-4,Y+4);g.lineTo(X+4,Y-4);g.stroke();
  }
 }
 g.fillStyle='#ecf7ffcb';g.fillRect(x(frame.t),3,1,h-5);
 g.fillStyle=colors[chosen];g.beginPath();g.arc(x(frame.t),y(frame.v*3.6),4,0,2*Math.PI);g.fill();
}
export function createBlindUI(net,{start,leave,recording,getTrip,preview,restore}){
 const d=document.createElement('dialog'),hud=document.createElement('section');
 d.id='blindLab';d.setAttribute('aria-label','盲区横穿');d.innerHTML=markup;
 hud.id='blindHud';hud.hidden=true;hud.className='glass';
 hud.innerHTML='<div><b>盲区横穿</b><span></span></div><canvas aria-label="视线内目标"></canvas><output></output>';
 document.body.append(d,hud);
 const el=k=>d.querySelector('[data-bz-'+k+']'),text=(k,s)=>el(k).textContent=s;
 const time=el('time'),types=[...d.querySelectorAll('[data-kind]')];
 let runs=[],chosen=0,kind='ped',angle='street',rate=.5,raf=null,epoch=0,saved=null,asking=false;
 const config=()=>({kind,wet:el('wet').checked,speed:+el('speed').value,delay:+el('delay').value,openView:el('sight').value==='open'});
 const active=()=>runs[chosen];
 const frame=()=>active().frames[+time.value];
 const render=()=>{
  if(!d.open||!active())return;
  const f=frame(),run=active();
  preview(el('scene'),sceneAt(net,f),angle);
  drawBlindMap(el('map'),f,{truth:true});plot(el('chart'),runs,chosen,f);
  text('view',(f.blind?'入口遮挡':f.blind===false?'入口可见':'旧版记录')+' · '+
   (!f.person?'无人':f.visible?(f.detected?'已确认'+kinds[kind]:'目标确认中'):'目标被遮挡'));
  el('shadow').hidden=f.openView;
  for(const [k,value] of [['gas',f.inputGas??f.gas],['brake',f.inputBrake??f.brake]]){
   text(k,Math.round(value*100)+'%');el(k+'bar').style.width=100*value+'%';
  }
  const current=f.blind||f.checking||f.cover;
  const margin=current?f.reserve:run.stats.minReserve;
  text('margin-label',current?'预计停车余量':'盲区最小余量');
  text('reserve',metres(margin));el('reserve').classList.toggle('bz-neg',margin<0);
  text('acc',f.accel.toFixed(2)+' m/s²');
  text('status',names[chosen]+'　/　'+(f.auto?f.phase:pedals(f)));
  text('room',f.room>=0?'距横道中心 '+f.room.toFixed(1)+' m':'车头已越过横道中心');
  text('kmh',km(f.v));text('clock',f.t.toFixed(2)+' / '+sec(run.stats.elapsed));
 };
 function stop(){
  if(raf!==null)cancelAnimationFrame(raf);
  raf=null;text('play','▶ 播放');
 }
 function play(){
  if(raf!==null)return stop();
  if(time.value===time.max)time.value=0;
  let prev=performance.now(),cursor=+time.value;
  function tick(now){
   cursor+=Math.min(140,Math.max(0,now-prev))*.06*rate;prev=now;
   time.value=Math.min(+time.max,Math.floor(cursor));render();
   if(!d.open||time.value===time.max)return stop();
   raf=requestAnimationFrame(tick);
  }
  text('play','Ⅱ 暂停');raf=requestAnimationFrame(tick);
 }
 function seek(t){stop();time.value=Math.min(+time.max,Math.max(0,Math.round(t*60)));render()}
 function select(i,at){
  stop();chosen=i;
  const run=active(),s=run.stats;
  [...el('rows').children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  time.max=run.frames.length-1;
  for(const [key,t,label] of [i===2?['ready',s.pedals?.firstLift,'首次松油']:['ready',s.firstCover,'开始备刹'],
    ['seen',s.firstVisible,'首次可见'],['track',s.detected,'确认目标'],['clear',s.clearAt,'看清入口'],
    ['end',s.contacts?s.elapsed:s.passed??s.elapsed,s.contacts?'接触':crossed(s)?'通过':'结束']]){
   const b=el(key);b.firstChild.nodeValue=label+' ';b.querySelector('b').textContent=sec(t);
   b.disabled=t==null;b.onclick=()=>seek(t);
  }
  const {openView,delay,stop:assumptions}=run.config;
  text('math',assumptions?'车头到斑马线近边的距离，减去 '+assumptions.delay.toFixed(2)+' 秒内按当前车速行驶的距离，再减去以 '+assumptions.decel+
   ' m/s² 匀减速到停车的距离。负数表示按此假设会越过近边。表中取入口被挡期间的最小值，曲线底色标出这段时间。仅作直线仿真估计。':'旧版试驾未记录停车余量。');
  let msg='';
  if(s.contacts)msg='首次接触时车速 '+s.impact.toFixed(1)+' km/h。';
  if(i===2){
   const p=s.pedals;
   if(run.config.quiz)msg='盲测揭晓 · '+kinds[kind]+'。'+msg;
   if(!p)msg+='旧版记录缺少原始踏板数据。';
   else if(p.brakeGap!=null)msg+='松油到首次踩刹间隔 '+p.brakeGap.toFixed(2)+' 秒。';
   else if(p.beganOff)msg+='接手时油门已松开。';
   else if(p.firstBrake!=null)msg+='首次制动前没有完整的松油记录。';
   else msg+='未记录到人工制动。';
   msg+='踏板读数无法判断脚是否悬在刹车上。';
  }else if(i===1){
   msg+=s.minReserve<0?'按当前估算，遮挡期间一度来不及在横道前停住。':
    '对照策略等到确认目标并预测到冲突才减速。';
  }else if(openView){
   msg+=kind==='empty'?'横道入口全程可见，无人横穿。切换「货车遮挡」，看同样的空横道如何改变驾驶决策。':
    '入口全程可见。确认有人在横道入口等待，智驾会留出让行空间。';
  }else{
   msg+=kind==='empty'?'即使无人，入口被挡也会先收油备刹。':delay===4?'目标在横道边等待。智驾会等对方离开本车道再起步。':
    '看到货车挡住横道就收油备刹，目标露出后再判断是否需要让行。';
   if(s.clearKmh!=null)msg+='看清入口时车速 '+s.clearKmh.toFixed(1)+' km/h。';
  }
  text('explain',msg);
  seek(at);
 }
 function compare(actual=null){
  stop();
  const settings={...config(),setup:actual?.config.setup??getTrip().setup,terrain:actual?.config.terrain??getTrip().terrain};
  types.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===kind)));
  el('delay').disabled=kind==='empty';
  runs=['cautious','reactive'].map(mode=>simulateCrossing(net,{...settings,mode}));
  if(actual?.stats.manual)runs.push(actual);
  else if(actual)runs[actual.config.mode==='reactive'?1:0]=actual;
  el('rows').replaceChildren();el('legend').replaceChildren();
  runs.forEach(({stats:s},i)=>{
   const btn=document.createElement('button'),mark=document.createElement('span');
   btn.dataset.run=i;btn.style.setProperty('--line-color',colors[i]);
   const last=runs[i].frames.at(-1);
   const verdict=s.contacts?'接触':crossed(s)?'已通过':last.v>=0&&last.v<.15&&last.room>1.3?'已停等':'结束';
   const braking=i===2&&s.pedals?s.pedals.firstBrake:s.firstBrake;
   for(const label of [names[i],sec(braking),metres(s.minReserve),verdict]){
    const item=document.createElement('span');item.textContent=label;btn.append(item);
   }
   btn.classList.toggle('bz-hit',!!s.contacts);
   btn.children[2].classList.toggle('bz-neg',s.minReserve<0);
   btn.onclick=()=>select(i,+time.value/60);el('rows').append(btn);
   mark.textContent='━ '+names[i];mark.style.color=colors[i];el('legend').append(mark);
  });
  text('info',getTrip().car.modelId+' 款 03　·　视线几何仿真　·　盲测随机选择目标和时机');
  const i=actual?runs.indexOf(actual):0;
  const at=actual?.stats.contacts?actual.stats.elapsed:actual?.stats.pedals?.firstBrake??actual?.stats.firstBrake??
   (kind==='empty'?(runs[0].stats.clearAt??1.75):settings.delay===4?5.5:3.25);
  select(i,at);
 }
 function restoreResult(run){
  const cfg=run.config;
  kind=cfg.kind;el('wet').checked=cfg.wet;el('speed').value=cfg.speed;el('delay').value=cfg.delay;
  el('sight').value=cfg.openView?'open':'van';
  compare(run);
 }
 function historyButtons(){
  el('load').hidden=el('delete').hidden=!saved;asking=false;text('delete','清除');
 }
 async function history(){
  const current=++epoch;saved=null;historyButtons();
  try{
   const old=await lastBlind(getTrip().car.modelId);
   if(current!==epoch||!old)return;
   saved=old.run;historyButtons();
  }catch{}
 }
 function open(){
  if(d.open)return;
  d.showModal();d.scrollTop=0;
  if(!runs.length||runs[0].config.model!==getTrip().car.modelId||runs[0].config.setup!==getTrip().setup||runs[0].config.terrain!==getTrip().terrain)compare();
  else render();
  text('note',recording()?'本机保留最近一次人工试驾，不参与风格学习':'驾驶记录已暂停，本次可手动导出');
  history();
 }
 function close(){
  if(!d.open)return;
  stop();d.close();restore();
  if(location.hash==='#blind')window.history.replaceState(null,'','#'+getTrip().expedition);
 }
 function launch(mode,quiz=false){
  const options={...config(),mode,quiz,crosswalk:true};
  if(quiz){options.kind=['ped','bike','empty'][Math.floor(Math.random()*3)];options.delay=[-.55,0,.55,4][Math.floor(Math.random()*4)]}
  close();start(options);
 }
 async function finish(result){
  leave();d.showModal();d.scrollTop=0;restoreResult(result);
  const current=++epoch;
  if(!result.stats.manual||!recording()){
   text('note',result.stats.manual?'驾驶记录已暂停，本次可手动导出':'完成实跑 · 点选另一行对照');history();return;
  }
  text('note','正在保存本次试驾…');
  try{
   await saveBlind(result);
   if(epoch!==current)return;
   saved=result;historyButtons();text('note','人工试驾已存本机 · 不参与风格学习');
  }catch{if(epoch===current)text('note','浏览器未能保存，请导出数据')}
 }
 function update(trip,trial){
  hud.hidden=!trial?.blind;
  if(hud.hidden)return;
  const f=trial.frames.at(-1);
  hud.querySelector('b').textContent=trial.config.quiz?'人工盲测':'鬼探头';
  hud.querySelector('span').textContent=f.blind?'预计停车余量 '+metres(f.reserve):f.room>1.3?'距横道 '+(f.room-1.3).toFixed(1)+' m':'正在通过';
  hud.querySelector('output').textContent=(f.detected?'已确认目标':f.visible?'确认中':f.blind?'入口遮挡':'入口可见')+' · '+
   (f.auto&&f.cover?f.phase:pedals(f))+' · '+km(f.v)+' km/h';
  drawBlindMap(hud.querySelector('canvas'),f);
 }
 el('play').onclick=play;time.oninput=()=>{stop();render()};
 el('rate').onclick=()=>{rate=rate===1?.25:rate*2;text('rate',rate===1?'1 ×':rate===.25?'¼ ×':'½ ×')};
 el('camera').onclick=()=>{
  angle=angle==='street'?'eye':angle==='eye'?'above':'street';
  text('camera',({eye:'前视',above:'高位',street:'侧后'})[angle]+'　C');render();
 };
 el('chart').onclick=e=>{
  const box=el('chart').getBoundingClientRect();
  seek((e.clientX-box.left-30)/(box.width-41)*Math.max(...runs.map(r=>r.stats.elapsed)));
 };
 for(const b of types)b.onclick=()=>{kind=b.dataset.kind;compare()};
 for(const id of ['wet','speed','delay','sight'])el(id).onchange=()=>compare();
 el('close').onclick=close;
 el('human').onclick=()=>launch('human');
 el('quiz').onclick=()=>launch('human',true);
 el('auto').onclick=()=>launch(chosen===1?'reactive':'cautious');
 el('load').onclick=()=>{if(saved){restoreResult(saved);historyButtons();text('note','已载入上次人工试驾')}};
 el('delete').onclick=async()=>{
  if(!asking){asking=true;text('delete','确认清除');return}
  try{
   await eraseBlind(getTrip().car.modelId);saved=null;historyButtons();compare();text('note','已清除此车型的横穿试驾');
  }catch{text('note','清除失败，请重试')}
 };
 el('save').onclick=()=>{
  const data={schema:'roadlab.crossing.1',hz:60,units:'s, m, m/s, rad',selected:chosen,runs};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  a.download='roadlab-crossing-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 d.oncancel=e=>{e.preventDefault();close()};
 d.onkeydown=e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
  if(e.key.toLowerCase()==='c')el('camera').click();
  if(e.key.toLowerCase()==='x')close();
  if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();play()}
 };
 new ResizeObserver(render).observe(el('scene'));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 return {open,close,update,finish,modal:()=>d.open};
}
