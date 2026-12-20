import {splitRuns,splitChoices,splitPolicies,splitDefaults,splitHz,splitConfig} from './drive_split.js';
import {splitMap} from './drive_split_map.js';

const nudge=()=>1+Math.floor(Math.random()*999999);
const labels={approach:'沿第 4 道直行',observe:'减速并复核两侧',brake:'保持方向减速',left:'向左并入主路',right:'向右并入辅路'};
const fixed=n=>n.toFixed(2)+' s';
export function createSplit({resume}){
 const d=document.createElement('dialog');d.id='split';d.setAttribute('aria-labelledby','splitTitle');
 d.innerHTML=`
 <div class="spHead"><div><small>ROADLAB　/　路口推演</small><h2 id="splitTitle">绿带分流</h2></div>
 <div class="spTools"><button id="spOriginal">图示场景</button><button id="spCompare">16 米对照</button><button id="spRandom">随机一局</button>
 <button id="spQuiz" class="primary">决策盲测</button><button id="spClose" aria-label="返回驾驶" title="返回驾驶 (Esc)">×</button></div></div>
 <div class="spGrid">
  <div class="spViewer">
   <div class="spScene"><canvas id="spMap" aria-label="五车道与绿化带俯视复盘"></canvas></div>
   <div id="spReserve" aria-label="原车道停车余量">
    <div class="spBudget"><strong id="spBudget"></strong><span id="spWait"></span></div>
    <div class="spTrackLine" aria-hidden="true"><i></i><i></i><em></em></div>
    <div class="spLimits"><span id="spMild"></span><span id="spHard"></span><span id="spFront">橙点为车头</span><span>绿带</span></div>
   </div>
   <div class="spTelemetry"><span><i class="spDot orange"></i>领克 03 <b id="spSpeed"></b></span>
    <span><i class="spDot yellow"></i>主路黄车 <b id="spLeftSpeed"></b></span>
    <span><i class="spDot blue"></i>辅路 SUV <b id="spRightSpeed"></b></span><small>km/h</small></div>
   <div class="spPlaybar"><button id="spPlay"></button>
    <div class="spTrack"><div><b id="spTime"></b><span id="spState"></span></div>
     <input type="range" min="0" step="1" id="spTimeRange" aria-label="回放时间"></div>
    <select id="spRate" aria-label="回放速度"><option value=".25">0.25×</option><option value=".5">0.5×</option><option value="1" selected>1×</option></select>
   </div>
  </div>
  <div class="spPane">
   <div id="spEvent"><div class="spSection"><small id="spPhase"></small><span id="spRoom"></span></div>
    <strong id="spHeadline"></strong><p id="spCaption"></p></div>
   <div class="spSection"><h3 id="spPick">同一车流，换个操作</h3><button id="spDecision">回到决策点</button></div>
   <div id="spCases"></div>
   <div id="spControls">
    <div class="spSection"><h3>车流设定</h3><label id="spNumber">局号 <input id="spSeed" aria-label="推演局号" type="number" min="1" max="999999" placeholder="自定"><button id="spLoad">载入</button></label></div>
    <div class="spSelects">
    <label>主路黄车<select id="sp-left"></select></label><label>辅路蓝车<select id="sp-right"></select></label>
    <label>蓝车自动制动<select id="sp-assist"></select></label></div>
    <label class="spSlider">起步时蓝车落后<input id="sp-lag" type="range" min="1" max="12" step=".1"><output id="spLag"></output></label>
    <label class="spSlider">起步速度<input id="sp-kmh" type="range" min="32" max="60" step=".2" aria-label="起步速度（公里每小时）"><output id="spKmh"></output></label>
    <label class="spSlider">原定决策距离<input id="sp-room" type="range" min="16" max="50" step="1"><output id="spDistance"></output></label>
   </div>
   <div id="spHidden" hidden><b>右后方尚未复核</b><p>问号遮住了辅路的车辆信息。现在可能有车，也可能空着。选择一种操作后再看结果。</p></div>
   <div id="spMarks" aria-label="跳转到关键帧"></div>
   <div class="spNote" id="spNote"></div>
  </div>
 </div>`;
 document.body.append(d);
 const $=s=>d.querySelector('#sp'+s);
 for(const [k,list] of Object.entries(splitChoices))
  for(const [v,label] of Object.entries(list))$('-'+k).add(new Option(label,v));
 let config,runs,selected=0,i=0,anim=0,hidden=false,edited=false;
 const current=()=>runs[selected];
 const rows=Object.entries(splitPolicies).map(([key,label],j)=>{
  const b=document.createElement('button');b.dataset.strategy=key;
  b.innerHTML='<span>'+label+'</span><b></b>';
  b.onclick=()=>{
   const wasHidden=hidden;
   cancel();hidden=false;selected=j;
   controls();
   // Paired comparisons start at the same instant, before either decision.
   const start=wasHidden?current().decision:Math.min(current().decision,runs.at(-1).decision);
   show(Math.max(0,start-(wasHidden?0:45)));play();
  };
  $('Cases').append(b);return b;
 });
 function controls(){
  $('Controls').hidden=hidden;$('Hidden').hidden=!hidden;$('Decision').hidden=hidden;
  $('Pick').textContent=hidden?'此刻你会怎么做？':'同一车流，换个操作';
  $('Quiz').textContent=hidden?'换一局盲测':'决策盲测';
  $('Seed').value=hidden?'':config.seed||'';
  $('Seed').placeholder=edited?'自定':'图示';
  $('Load').textContent=edited&&config.seed?'还原':'载入';
  $('Load').disabled=!config.seed;
  $('Load').title=edited?'载入该局原始设定，放弃手动调整':'输入 1 至 999999 的局号重现车流';
  for(const key of ['left','right','assist','room','lag','kmh'])$('-'+key).value=config[key];
  const empty=config.right==='empty';
  $('-assist').disabled=$('-lag').disabled=empty;
  $('Lag').textContent=empty?'—':config.lag.toFixed(1)+' m';
  $('Distance').textContent=config.room+' m';
  $('Kmh').textContent=config.kmh.toFixed(1)+' km/h';
  rows.forEach((b,j)=>{
   // The earlier intervention can be replayed only after the blind choice.
   b.hidden=hidden&&runs[j].policy==='reserve';
   b.setAttribute('aria-pressed',String(!hidden&&j===selected));
   b.querySelector('b').textContent=hidden?'选择 →':runs[j].result;
   b.classList.toggle('impact',!hidden&&!!runs[j].hit);
  });
  $('TimeRange').disabled=$('Play').disabled=$('Rate').disabled=hidden;
  const marks=$('Marks'),r=current();
  marks.replaceChildren();marks.hidden=hidden;
  const titles={early:'提前复核','left-close':'黄车加速','left-yield':'黄车礼让','right-close':'蓝车提速','right-contest':'蓝车抢位',
   'right-yield':'蓝车礼让',aeb:'自动制动','check-left':'选主路','check-right':'选辅路','check-brake':'放弃并线',brake:'自车制动',contact:'接触'};
  if(!hidden){
   const keys=r.events.filter(e=>titles[e.kind]&&!(e.kind==='brake'&&r.early));
   if(!r.early){
    for(const [field,kind,title] of [['margin','soft','过平稳线'],['hardMargin','hard','过强刹线']]){
     const frame=r.frames.findIndex(f=>f.reserve&&f.reserve[field]<-.001&&f.i<=r.decision);
     if(frame>=0){keys.push({kind,frame});titles[kind]=title}
    }
   }
   keys.sort((a,b)=>a.frame-b.frame);
   if(!r.hit)keys.push({kind:'end',frame:r.frames.length-1});
   for(const {kind,frame} of keys){
    const mark=document.createElement('button');
    mark.textContent=(titles[kind]||'结束')+' '+fixed(frame/splitHz);
    mark.onclick=()=>{cancel();show(frame)};
    marks.append(mark);
   }
  }
  $('Note').textContent=hidden?'盲测只隐藏信息，车辆仍会参与物理判定。':'绿线按平稳制动、黄线按较强制动计算，都预留 2.5 米。仿真未含同道后车。'+(edited&&config.seed?' 已修改原局设定。':'');
 }
 function instrument(f,r){
  const p=f.reserve,box=$('Reserve');
  const x=m=>Math.max(0,Math.min(100,100-m))+'%';
  const caps=p||r.frames[r.decision].reserve;
  box.style.setProperty('--normal',x(caps.normal));
  box.style.setProperty('--firm',x(caps.firm));
  box.style.setProperty('--front',x(p?f.room:r.frames[r.decision].room));
  const late=caps.margin<-.001,hard=caps.hardMargin<-.001;
  box.dataset.level=!p?'past':hard?'short':late?'tight':'open';
  let msg=hard?'强刹也达不到预留距离':late?'已过平稳线，需要加大制动':'仍有平稳停车的余量';
  let hint='距平稳线 '+Math.max(0,caps.margin).toFixed(1)+' m';
  if(!p){
   msg='回看决策时的停车余量';hint='当时距绿带 '+r.frames[r.decision].room.toFixed(1)+' m';
  }else if(hard||late){
   hint='已过'+(hard?'强刹':'平稳')+'线 '+Math.abs(hard?p.hardMargin:p.margin).toFixed(1)+' m';
  }else if(f.action==='approach'||hidden||f.action==='right'){
   hint='按当前速度还能等 '+fixed(caps.wait);
  }else if(f.action==='observe'){
   msg='边减速边观察';hint='复核还需 '+fixed(caps.looking);
  }else if(f.action==='brake'){
   msg='保持原道减速';hint='目标留出 2.5 m';
  }
  $('Budget').textContent=msg;$('Wait').textContent=hint;
  $('Mild').textContent='平稳线 '+caps.normal.toFixed(1)+' m';
  $('Hard').textContent='强刹线 '+caps.firm.toFixed(1)+' m';
 }
 function show(frame){
  const r=current(),last=r.frames.length-1;
  i=Math.max(0,Math.min(last,frame));
  const f=r.frames[i],atEnd=i===last,atDecision=i===r.decision;
  const speed=a=>(a.v*3.6).toFixed(1);
  $('TimeRange').max=hidden?i:last;$('TimeRange').value=i;
  $('Time').textContent=fixed(f.t);$('Play').textContent=anim?'暂停':atEnd?'重播':'播放';
  $('Speed').textContent=speed(f.ego);$('LeftSpeed').textContent=speed(f.queue[1]);
  $('RightSpeed').textContent=hidden?'?':f.blue?speed(f.blue):'—';
  $('Room').textContent=f.room>=0?'车头距绿带 '+f.room.toFixed(1)+' m':'已到绿带起点';
  $('Phase').textContent=hidden?'决策盲测':f.hit?'首次接触':atEnd?'推演完成':atDecision?'决策点':'实时推演';
  $('Event').classList.toggle('impact',!!f.hit);
  const brake=r.events.find(e=>e.kind==='aeb'&&e.frame<=i);
  const assist=brake?'蓝车在 '+fixed(brake.frame/splitHz)+' 启动模拟自动制动。':
   !f.blue?'辅路无车。':config.assist==='off'?'本次未启用蓝车自动制动。':'蓝车自动制动尚未触发。';
  const a=f.blue?f.blue.z-f.ego.z:0;
  const rel=f.blue?'蓝车中心在我车'+(a>=0?'后方 ':'前方 ')+Math.abs(a).toFixed(1)+' m。':'辅路无车。';
  let headline=labels[f.action],caption=(f.left==='steady'?'主路黄车保持速度。':f.left==='close'?'主路黄车已加速收口。':'主路黄车已减速让行。')+rel;
  if(hidden){
   headline='第 4 道即将结束';caption='左侧是三条主路，右侧是辅路。前方绿化带占据本车道。';
  }else if(f.hit){
   headline=f.hit.id==='median'?'车身触及绿带':'03 '+f.hit.side+' · '+(f.hit.id==='blue'?'蓝车':'黄车')+f.hit.other;
   caption=assist+'画面停在车身轮廓首次重叠的一帧。';
  }else if(atEnd){
   headline=r.result+' · 未接触';
   caption=f.ego.v<.01?'距绿带 '+f.room.toFixed(1)+' m 停住，峰值减速度 '+r.peak.toFixed(1)+' m/s²。未模拟同道后车。':assist+'本次只观察到绿带起点后 7 米。';
  }else if(f.action==='observe'){
   caption='复核两侧需要 0.55 秒。这段时间内先减速，并保持当前方向。';
  }else if(f.action==='brake'){
   caption=(r.policy==='check'?'没有足够的并线余量。':'保持当前车道。')+'按剩余距离减速，目标停在绿带前 2.5 米。';
  }else if(f.action==='right'&&brake)caption=assist+rel;
  if(!f.hit&&!atEnd&&!hidden&&!f.aeb&&f.right==='contest')caption='蓝车观察到右移动作后开始加速。'+rel;
  if(!hidden&&r.policy==='reserve'&&!f.hit){
   const at=r.frames[r.decision].room.toFixed(1);
   if(!atEnd&&f.action==='approach'){
    headline='现在放弃并线，还能停住吗？';
    caption='绿线是留出平稳停车距离的最晚复核位置。'+(f.reserve.left>0?'左侧有空隙，右侧待确认。':'左侧空间不足，右侧待确认。');
   }else if(!atEnd&&f.action==='observe'){
    headline=r.early?'提前减速，复核两侧':'按原计划复核两侧';
    caption='原定距绿带 '+config.room+' 米再决定，实际在 '+at+' 米开始观察。'+(f.reserve.left>0?'左侧暂有空间。':'左侧空隙不足。');
   }else if(!atEnd&&f.action==='brake'){
    headline='放弃并线，留在第 4 道';
    caption=(r.choice.length<0?'余下路程不够车尾移出。':'两侧都没有足够的并线空间。')+'继续减速，争取在绿带前留出 2.5 米。';
   }else if(!atEnd&&r.choice){
    caption='已复核两侧，'+(f.action==='left'?'主路有空间。':'辅路有空间。')+'开始横移后停止更新原道停车线。';
   }else if(atEnd&&f.ego.v<.01){
    caption='在 '+at+' 米处开始复核，停在绿带前 '+f.room.toFixed(1)+' 米。峰值减速度 '+r.peak.toFixed(1)+' m/s²。';
   }
  }
  if(f.hit?.id==='median')caption='在距绿带 '+config.room+' 米处开始操作，剩余空间不足。点「提前留余量」对照。';
  instrument(f,r);
  $('Headline').textContent=headline;$('Caption').textContent=caption;
  $('State').textContent=hidden?'待选择':f.hit?'首次接触':atEnd?r.result:f.aeb?'蓝车自动制动':atDecision?'决策点':labels[f.action];
  splitMap($('Map'),r,i,hidden);
 }
 function cancel(){cancelAnimationFrame(anim);anim=0}
 function play(){
  if(hidden)return;
  if(anim){cancel();show(i);return}
  let cursor=i===current().frames.length-1?0:i,last=performance.now();
  function update(now){
   cursor+=Math.min(100,now-last)/1000*splitHz*Number($('Rate').value);last=now;
   const next=Math.floor(cursor);
   anim=next>=current().frames.length-1?0:requestAnimationFrame(update);
   if(next!==i||!anim)show(next);
  }
  anim=requestAnimationFrame(update);show(cursor);
 }
 function reset(opts={},quiz=false,change=false){
  cancel();edited=change;hidden=quiz;config=splitConfig(opts);runs=splitRuns(config,true);
  if(!change)selected=0;
  controls();
  const r=current();
  show(quiz?r.decision:r.policy==='reserve'?Math.max(0,r.decision-36):r.frames.length-1);
 }
 function random(quiz){
  let seed=nudge();if(seed===config.seed)seed=seed%999999+1;
  reset({seed},quiz);if(!quiz)play();
 }
 $('Random').onclick=()=>random(false);$('Quiz').onclick=()=>random(true);
 $('Load').onclick=()=>{
  const n=$('Seed');
  if(!n.value)return reset();
  if(n.reportValidity())reset({seed:Number(n.value)});
 };
 $('Seed').oninput=()=>{
  $('Load').disabled=!$('Seed').value;
  $('Load').textContent=edited&&config.seed&&+$('Seed').value===config.seed?'还原':'载入';
 };
 $('Seed').onkeydown=e=>{if(e.key==='Enter')$('Load').click()};
 function comparison(){
  selected=Object.keys(splitPolicies).indexOf('reserve');
  reset({room:16},false,true);
 }
 $('Compare').onclick=comparison;
 $('Original').onclick=()=>reset();
 $('Decision').onclick=()=>{cancel();show(current().decision)};
 $('TimeRange').oninput=e=>{cancel();show(+e.target.value)};
 $('Play').onclick=play;
 for(const key of ['left','right','assist','room','lag','kmh']){
  const el=$('-'+key);
  el.oninput=()=>reset({...config,[key]:el.type==='range'?+el.value:el.value},false,true);
 }
 d.addEventListener('keydown',e=>{
  if(e.target.closest('input,select')||hidden)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   e.preventDefault();cancel();show(i+(e.key==='ArrowLeft'?-1:1));
  }else if(e.key.toLowerCase()==='p'){e.preventDefault();if(!e.repeat)play()}
 });
 const resize=new ResizeObserver(()=>{if(d.open&&runs)show(i)});resize.observe($('Map'));
 document.addEventListener('visibilitychange',()=>{if(d.open&&document.hidden&&anim){cancel();show(i)}});
 $('Close').onclick=()=>d.close();
 d.addEventListener('close',()=>{cancel();resume()});
 return {open(){
  if(d.open)return;
  d.showModal();d.scrollTop=0;
  selected=0;
  const example=new URLSearchParams(location.search).get('split');
  if(example==='reserve')comparison();
  else if(example==='press')reset({lag:5.5,right:'contest'},false,true);
  else reset(splitDefaults);
 },close(){if(d.open)d.close()},modal:()=>d.open};
}

// Optional behaviour for the main 3D world. Changing the seed leaves the
// current trip and traffic locations intact, and resets only response history.
export function initTemper(traffic){
 const $=id=>document.getElementById(id);
 const seed=$('temperSeed'),on=$('temperOn');
 function refresh(){
  const {last,counts}=traffic.temperStats();
  $('temperInfo').textContent=last?
   '礼让 '+counts.yield+' · 稳速 '+counts.steady+' · 加速 '+counts.close+' · 迟响应 '+counts.late+' · 自动制动 '+counts.aeb+
   '　最近一次在 '+fixed(last.time)+'，'+last.side+'侧车辆'+last.label:
   '普通市区与高速，邻车看到并线动作后各自反应。相同局号保留每辆车的偏好。';
  $('temperRow').hidden=$('temperInfo').hidden=!on.checked;
 }
 function apply(){
  if(!seed.value||!seed.checkValidity())seed.value=nudge();
  traffic.setTemper(on.checked?Number(seed.value):null);refresh();
 }
 on.onchange=apply;seed.onchange=apply;
 $('temperNew').onclick=()=>{seed.value=nudge();apply()};
 const preset=Number(new URLSearchParams(location.search).get('traffic'));
 if(Number.isInteger(preset)&&preset>=1&&preset<=999999){
  seed.value=preset;on.checked=true;apply();
 }else refresh();
 return refresh;
}
