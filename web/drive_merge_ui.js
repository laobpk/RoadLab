import {cases,driveModes,simulate,seconds,assessLead,personalLead} from './drive_merge.js';
import {keepRun,createArchive} from './drive_records.js';
import {createDebrief} from './drive_debrief.js';
import {chassisSpec} from './drive_dynamics.js';

const markup=`
 <div class="ml-head">
  <div><small>ROADLAB　/　高速公路</small><h2>并线预判</h2></div>
  <div class="ml-tools"><button data-ml-records>驾驶记录</button><button data-ml-last hidden>上次复盘</button><button data-ml-close>返回驾驶　×</button></div>
 </div>
 <div class="ml-layout">
  <div class="ml-list" role="group" aria-label="选择右车行为"></div>
  <div class="ml-main">
   <div class="ml-scene">
    <canvas width="1340" height="480" aria-label="仿真预览，沿道路向右行驶，纵向距离压缩"></canvas>
    <div class="ml-caption"><span data-ml-stamp></span><span data-ml-time></span></div>
    <div class="ml-legend"><b data-ml-model></b><b>黄车　93 km/h</b></div>
   </div>
   <p data-ml-why></p>
   <div class="ml-tuning">
    <label>初始净距 <input type="range" min="24" max="74" value="44" step="1"><output>44 m</output></label>
    <div class="ml-group"><button data-wet="0">干地</button><button data-wet="1" title="固定低附着压力测试">雨天低附着</button></div>
   </div>
  </div>
 </div>
 <div class="ml-params">
  <div class="ml-group"><button data-pilot="predict">预判让行</button><button data-pilot="react">入道响应</button><button data-pilot="human">我来开</button></div>
  <label><input data-ml-profile type="checkbox"> 使用对应干湿地的高速风格</label>
 </div>
 <div class="ml-learning">
  <label><input data-ml-learn type="checkbox"> 学习我的让行时机</label>
  <span data-ml-leads></span><button data-ml-forget>清除样本</button>
 </div>
 <div class="ml-record"><b data-ml-record></b><span data-ml-wheel></span></div>
 <div class="ml-foot">
  <div><b data-ml-intro></b><small>完成后用黄车的同一条轨迹重跑对照。按 N 可提前退出。</small></div>
  <div class="ml-tools"><button data-ml-blind title="按所选天气，随机抽取右车行为和初始净距。全程人工驾驶，隐藏提示。">人工盲测</button><button class="primary" data-ml-start>开始　14 s　→</button></div>
 </div>`;

// Plan view in a moving road frame. The longitudinal scale is compressed,
// vehicle sprites enlarged for legibility. Positions come from the simulator.
function paint(g,frames,t,gap,rain,model){
 const f=frames[Math.round(t*10)],W=670;
 g.setTransform(2,0,0,2,0,0);
 const rect=(x,y,w,h,col,r=0)=>{
  g.fillStyle=col;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
 };
 const line=(x,y,X,Y,col,width=1)=>{
  g.strokeStyle=col;g.lineWidth=width;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke();
 };
 const m=(W-220)/Math.max(gap,40),dist=f.s-frames[0].s;
 const cx=108,tx=cx+75+f.gap*m,ty=85+(f.r-2.45)*18;
 const grad=g.createLinearGradient(0,0,0,240);
 grad.addColorStop(0,'#0c1925');grad.addColorStop(.45,rain?'#334459':'#2a3944');grad.addColorStop(1,'#081a22');
 rect(0,0,W,240,grad);
 rect(0,42,W,154,'#39485660');
 rect(0,50,W,2,'#e5f0fa88');rect(0,184,W,2,'#e5f0fa88');
 for(const y of [41,194]){
  rect(0,y,W,2,'#819daf65');
  for(let x=-(dist*m)%60;x<W;x+=60)rect(x,y-1,6,4,'#b9d9e2aa',1);
 }
 for(let x=-(dist*m)%91;x<W;x+=91)rect(x,117,49,2,'#d0e6ed80');
 for(let x=-(dist*m)%557;x<W;x+=557){
  for(const y of [85,151]){
   line(x,y-9,x+9,y,'#a2b7c034',3);line(x,y+9,x+9,y,'#a2b7c034',3);
  }
 }
 if(rain)for(let i=0;i<90;i++){
  let x=(i*101.7-dist*4)%700,y=(i*69.7+t*49)%240;
  line(x,y,x-17,y+6,'#c5e3ff35');
 }
 function car(x,y,body,hi,base,signal=false,brake=false,wing=false){
  g.save();g.translate(x,y);
  g.shadowBlur=19;g.shadowOffsetY=4;g.shadowColor='#000c';
  rect(-34,-14,68,28,base,8);g.shadowBlur=g.shadowOffsetY=0;
  for(const a of [-23,20])for(const b of [-15,12])rect(a-6,b,12,3,'#091019',1);
  rect(-33,-13,66,26,body,7);rect(-30,-12,62,3,hi,2);
  rect(-30,10,59,2,base,1);
  rect(-22,-11,40,22,'#101d28',5);
  rect(-19,-9,35,18,'#364c58',4);
  rect(-12,-10,20,20,body,3);rect(-11,-9,19,4,hi,2);
  line(12,-7,14,6,'#a0ccdc99',2);
  for(const s of [-1,1]){
   rect(10,s===1?12:-17,5,5,body,2);
   rect(29,s===1?6:-10,3,5,'#f0ffff',2);
   rect(-33,s===1?4:-11,3,7,brake?'#ff341a':'#aa3424',1);
   line(21,6*s,28,8*s,hi,1.5);
  }
  if(wing)rect(-30,-13,4,26,'#0c1521',1);
  if(signal&&t%.68<.37){
   g.shadowBlur=16;g.shadowColor='#ffa519';
   rect(-34,-14,6,7,'#ffdb54',2);
   for(let k=0;k<2;k++){
    const h=-24-k*7;line(-6,h,0,h-5,'#ffd359',2);line(0,h-5,6,h,'#ffd359',2);
   }
  }
  g.restore();
 }
 if(tx>cx+78){
  const a=cx+35,b=tx-35,y=85;
  line(a,y,b,y,'#83edd9bb',1.4);line(a,y-6,a,y+6,'#83edd9');line(b,y-6,b,y+6,'#83edd9');
  if(ty>y+18){g.setLineDash([3,3]);line(b,y,b,ty,'#83edd980');g.setLineDash([])}
  const mid=(a+b)/2;
  rect(mid-33,y-12,66,24,'#0d202b',7);
  g.textAlign='center';g.font='600 14px Segoe UI, sans-serif';g.fillStyle='#8df6db';g.fillText(f.gap.toFixed(1)+' m',mid,y+5);
 }
 car(cx,85,...(model==='2025'?['#f87c35','#ffb16b','#a63c18']:['#85c7e0','#c1e9f7','#376288']),false,f.brake>.04,true);
 car(tx,ty,'#fac543','#ffdf78','#bc7916',f.signal);
 rect(0,238,W*t/5.6,2,'#6ef2cc');
}
export function createMergeUI(net,{start,leave,input,getTrip}){
 const d=document.createElement('dialog');
 d.id='mergeLab';d.setAttribute('aria-label','并线预判实验');d.innerHTML=markup;document.body.append(d);
 const q=s=>d.querySelector(s),get=s=>q('[data-ml-'+s+']'),write=(s,v)=>get(s).textContent=v;
 const $=id=>document.getElementById(id);
 const memo='roadlab.merge.leads.1',opt='roadlab.merge.learn.1',gap=q('input[type=range]'),learn=get('learn');
 let choice=cases[0],mode='predict',wet=false,frames,review,lastOptions,recordedOptions,note='',anim=0,epoch=0,queue=0,leads=[],local=true;
 try{
  learn.checked=localStorage.getItem(opt)==='true';
  const v=JSON.parse(localStorage.getItem(memo));
  if(Array.isArray(v))leads=v.filter(n=>Number.isFinite(n)&&Math.abs(n)<=.5).slice(-15);
 }catch{}
 function store(){
  try{localStorage.setItem(memo,JSON.stringify(leads));local=true}catch{local=false}
 }
 function style(pilot=mode){
  const profile=get('profile').checked?input.profile('highway',wet):{};
  if(pilot==='predict'&&learn.checked&&input.recording()&&personalLead(leads)>0)profile.mergeLead=personalLead(leads);
  return profile;
 }
 const options=()=>({caseId:choice.id,mode,gap:+gap.value,wet,profile:style()});
 function hints(){
  const lead=personalLead(leads);
  learn.disabled=!input.recording();
  if(learn.disabled)learn.checked=false;
  const status=learn.disabled?'已暂停':!learn.checked?'未开启，不影响回放':lead==null?'满 3 次可用':lead>0?'习惯早 '+lead.toFixed(2)+' s 刹车，可提前轻收油':'保留默认让行时机';
  write('leads',(local?'有效让行 ':'会话让行 ')+leads.length+' 次　·　'+status);
  write('record',input.recording()?'● 我来开和盲测均自动记录，保留最近 12 趟':'记录已暂停，请在「驾驶风格」中恢复');
  get('record').classList.toggle('paused',!input.recording());
  get('forget').hidden=!leads.length;
  write('intro',mode==='human'?'方向盘或 WASD 驾驶，注意控制车距。':mode==='react'?'等黄车靠近本车道再响应。按 F 可接管。':'根据黄车的横移提前让行。按 F 可接管。');
 }
 const canvas=q('canvas'),g=canvas.getContext('2d');
 function play(now){
  if(!d.open)return;
  if(!epoch)epoch=now;
  const t=Math.min(5.6,(now-epoch)*.001%6.4);
  if(frames){
   paint(g,frames,t,+gap.value,wet,chassisSpec.id);
   write('time',t.toFixed(1)+' s　/　5.6 s');
  }
  anim=requestAnimationFrame(play);
 }
 function preview(){
  cancelAnimationFrame(queue);hints();
  write('why',choice.why);q('output').textContent=gap.value+' m';
  write('model',chassisSpec.id+' 款 03　120 km/h');
  write('stamp','仿真预览　·　'+driveModes[mode==='human'?'predict':mode]+'　/　纵向压缩');
  for(const el of d.querySelectorAll('[data-pilot],[data-wet],[data-case]')){
   const a=el.dataset;el.setAttribute('aria-pressed',a.pilot===mode||a.case===choice.id||a.wet===String(+wet));
  }
  queue=requestAnimationFrame(()=>{
   if(!d.open)return;
   const {setup,terrain}=getTrip();
   frames=simulate(net,{...options(),setup,terrain,mode:mode==='human'?'predict':mode}).runs[0].frames;
   epoch=0;
  });
 }
 for(const [i,spec] of cases.entries()){
  const b=document.createElement('button');b.dataset.case=spec.id;
  b.innerHTML='<span>0'+(i+1)+'</span><strong>'+spec.title+'</strong><small>'+spec.tag+'</small>';
  b.onclick=()=>{choice=spec;preview()};q('.ml-list').append(b);
 }
 for(const b of d.querySelectorAll('[data-pilot]'))b.onclick=()=>{mode=b.dataset.pilot;preview()};
 for(const b of d.querySelectorAll('[data-wet]'))b.onclick=()=>{wet=b.dataset.wet==='1';preview()};
 gap.oninput=get('profile').onchange=preview;
 learn.onchange=()=>{try{localStorage.setItem(opt,String(learn.checked))}catch{}preview()};
 get('forget').onclick=()=>{leads=[];store();preview()};
 function open(){
  if(d.open)return;
  d.showModal();d.scrollTop=0;get('last').hidden=!review;
  try{learn.checked=localStorage.getItem(opt)==='true'&&input.recording()}catch{}
  frames=null;preview();anim=requestAnimationFrame(play);
 }
 function close(){
  cancelAnimationFrame(anim);cancelAnimationFrame(queue);d.close();
 }
 get('close').onclick=close;d.oncancel=e=>{e.preventDefault();close()};
 function run(opts){close();lastOptions=opts;start(opts)}
 function blind(){
  const pool=cases.filter(c=>c.id!==(lastOptions?.blind&&lastOptions.caseId));
  const spec=pool[Math.floor(Math.random()*pool.length)];
  run({caseId:spec.id,mode:'human',blind:true,wet,gap:40+Math.floor(Math.random()*14),profile:style('human')});
 }
 get('blind').onclick=blind;
 get('start').onclick=()=>run(options());
 const report=createDebrief({retry:()=>run(recordedOptions),another:blind,exit:()=>{leave();open()},save:()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(review)],{type:'application/json'}));
  a.download='roadlab-merge-'+review.config.caseId+'-'+Date.now()+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 }});
 get('last').onclick=()=>{close();report.show(review,note)};
 const archive=createArchive(row=>{
  close();review=row.result;note=row.note;recordedOptions=row.options;
  report.show(review,note);
 });
 get('records').onclick=archive.show;
 // Retry reuses the current controls. Exit goes to the setup screen so a
 // second run can change one variable without unpausing the original road.
 function finish(result,styleSamples){
  review=result;recordedOptions=lastOptions;
  if(!result.manual){note='';report.show(result);return}
  if(!input.recording()){
   note='驾驶记录已暂停 · 仅本页可回看，请按需导出';
   report.show(result,note);return;
  }
  const {lead,reason}=assessLead(result);
  let learning='让行学习未开启';
  if(learn.checked&&lead!==null){
   leads.push(lead);leads=leads.slice(-15);store();
   learning='已计入人工样本 · '+(local?'本机':'会话')+' '+leads.length+' 次'+(leads.length>=3?'，可用于预判':'，还需 '+(3-leads.length)+' 次');
  }else if(learn.checked)learning='未计入学习 · '+reason;
  const info=' · '+result.manual.samples.length+' 帧 · 驾驶风格 +'+styleSamples+'（试验记录，日常拟合除外）　'+learning;
  const entry={at:Date.now(),result,options:recordedOptions,note:'已存本机'+info};
  note='正在保存'+info;
  report.show(review,note);
  const status=value=>{if(review===result){note=value;report.note(note)}};
  keepRun(entry).then(()=>status(entry.note),()=>status('回放未落盘，请导出'+info));
 }
 const hud=document.createElement('div');
 hud.id='mergeHud';hud.className='glass';hud.hidden=true;
 hud.innerHTML='<div><b></b><span></span></div><div><strong></strong><output></output></div><small></small><em></em><i></i>';
 document.body.append(hud);
 function update(trip,trial){
  if(d.open){
   const w=input.wheelState?.();
   write('wheel',!w?.enabled?'支持键盘与方向盘':(w.mode==='t300'?'T300':'外设')+' · '+(w.armed?'已就绪':w.waitingNeutral?'请回正并松踏板':'等待连接'));
  }
  const a=trip.intent,h=$('mergeHint');
  h.hidden=!!trial||!a||a.entered||a.stage==='观察';
  if(!h.hidden)h.textContent=(a.side>0?'右':'左')+'侧车辆 · '+a.stage+'　'+Math.max(0,a.clear).toFixed(0)+' m';
  hud.hidden=!trial;
  if(!trial)return;
  const c=trip.car,o=trial.actor,clear=o.roadS-c.roadS-(c.length+o.length)/2-c.centerForward;
  const blind=trial.config.blind;
  const badge=hud.querySelector('em');
  badge.hidden=trip.auto&&!trial.manualCount;
  badge.textContent=input.recording()?(trip.auto?'已采集':'● 记录中')+'　'+trial.manualCount+' 帧':'记录已暂停 · 仅可临时回看';
  hud.querySelector('b').textContent=blind?'人工盲测':trial.scenario.title;
  hud.querySelector('span').textContent=trip.time.toFixed(1)+' / '+seconds+' s';
  hud.querySelector('strong').textContent=trip.collision?'发生接触':blind?'自行观察路况':a?.stage==='跟车'?'已并入':a?.stage==='横移'?'向左横移':a?.stage==='回撤'?'正回到右道':o.indicator?'左转灯亮':'观察黄车';
  hud.querySelector('output').textContent=blind?'':clear>=0?'纵距 '+clear.toFixed(1)+' m':'黄车已到侧后方';
  const rate=a?.rate??0;
  hud.querySelector('small').textContent=(blind?'':(rate<-.005?'向右 ':'向左 ')+Math.abs(rate).toFixed(2)+' m/s　　')+'自车 '+c.accel.toFixed(2)+' m/s²';
  hud.querySelector('i').style.transform='scaleX('+Math.min(1,trip.time/seconds)+')';
 }
 return {open,close:()=>{archive.close();close();report.close()},modal:()=>d.open||report.modal(),update,finish};
}

