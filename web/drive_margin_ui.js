import {marginPlan,marginLabels,marginDefaults,rainDemo} from './drive_margin.js';
import {brakeReference,vehicleSpecs} from './drive_dynamics.js';

const $=id=>document.getElementById(id);
const tyre=vehicleSpecs['2025'];
const identity=tyre.tireModel+' '+tyre.serviceDescription;
const round=n=>Math.round(n);
const fixed=n=>n.toFixed(1);
function speed(plan){return round(plan.cap*3.6)}
function lane(letter,plan,scale){
 const width=n=>(100*n/scale).toFixed(3)+'%';
 const needed=plan.response+plan.braking+plan.reserve;
 const deficit=plan.surplus<0;
 const detail='反应 '+fixed(plan.response)+' m，制动 '+fixed(plan.braking)+' m，缓冲 '+plan.reserve+' m';
 return `<div class="mg-lane">
  <div class="row"><b>${letter}　需 ${fixed(needed)} m</b><span class="${deficit?'mg-deficit':''}">${deficit?'差':'余'} ${fixed(Math.abs(plan.surplus))} m</span></div>
  <div class="mg-bar" role="img" aria-label="${detail}" title="${detail}">
   <i style="width:${width(plan.response)}"></i><i style="width:${width(plan.braking)}"></i><i style="width:${width(plan.reserve)}"></i>
   <em style="left:${width(plan.available)}"></em>
  </div>
 </div>`;
}
function result(letter,plan){
 return `<article><b>${letter}　${marginLabels[plan.basis]}</b>
   <div><strong>${speed(plan)}</strong> km/h</div>
   <small>预留 ${plan.delay.toFixed(2)} s　·　${fixed(plan.decel)} m/s²</small>
  </article>`;
}

export function createMarginUI(start){
 const dialog=$('marginLab');
 dialog.innerHTML=`
 <div class="row"><div><div class="mg-kicker">ROADLAB　 /　 S7　环湾高速</div>
 <h2 id="marginTitle">驾驶余量 <span>同车对照</span></h2></div><button id="marginClose">返回驾驶</button></div>
 <p class="mg-intro">两组都开 2025 款领克 03。保持车况和驾驶偏好相同，改变智驾掌握的车辆资料。</p>
 <div class="mg-main">
 <section class="mg-controls">
  <h3>B 组掌握的资料</h3>
  <div id="mgBasis" role="group" aria-label="轮胎与制动资料">
   <button data-basis="unknown">轮胎未知</button><button data-basis="label">仅知 ${identity}</button><button data-basis="reference">另有干地参考</button>
  </div>
  <label for="mgUnfamiliar"><span>B 组对这辆车不熟悉</span><input id="mgUnfamiliar" type="checkbox"></label>
  <h3>两组共用条件</h3>
  <label for="mgSky">路况<select id="mgSky"><option value="day">晴天干地</option><option value="damp">雨后湿路</option><option value="rain">持续降雨</option><option value="storm">大雨</option><option value="water">强雨积水</option></select></label>
  <label for="mgSight">可确认的前方距离<output id="mgSightVal"></output></label>
  <input type="range" id="mgSight" min="45" max="220" step="5">
  <label for="mgDemand">期望巡航<output id="mgDemandVal"></output></label>
  <input type="range" id="mgDemand" min="80" max="120" step="5">
 </section>
 <section class="mg-plot" aria-live="polite">
  <div class="row"><h3>模拟巡航目标</h3><small id="mgDelta"></small></div>
  <div id="mgResults"></div>
  <div class="row mg-sub"><b id="mgAt"></b><span id="mgMark"></span></div>
  <div id="mgLanes"></div>
  <div class="mg-legend"><i></i>反应距离<i></i>制动距离<i></i>固定缓冲</div>
  <p id="mgWhy"></p>
 </section></div>
 <div class="mg-foot row"><small>A 组熟悉车辆，知道胎型，有干地 100 → 0 的 ${brakeReference.distance} m 参考。<br>速度级别不参与计算。预留时间、减速度和视距均为仿真假设。</small>
 <div class="row"><button id="mgRunA">试驾 A</button><button class="primary" id="mgRunB">试驾 B</button></div></div>
 <div class="row mg-rain"><div><b>沿途阵雨 · 前视实验</b><small>独立预设，使用 A 组资料，观察水雾和画面质量如何影响决策。</small></div>
 <button id="mgRain">进入雨区　→</button></div>`;
 let basis=marginDefaults.basis;
 $('mgSight').value=marginDefaults.sight;$('mgDemand').value=marginDefaults.demand;
 const config=()=>({basis,familiar:!$('mgUnfamiliar').checked,weather:$('mgSky').value,
  sight:+$('mgSight').value,demand:+$('mgDemand').value,visual:false});
 const reference=()=>({...config(),basis:'reference',familiar:true});
 function paint(){
  const c=config(),a=marginPlan(reference()),b=marginPlan(c);
  const scale=Math.ceil(Math.max(c.sight,b.response+b.braking+b.reserve)/25)*25+5;
  for(const el of dialog.querySelectorAll('[data-basis]'))el.setAttribute('aria-pressed',String(el.dataset.basis===basis));
  $('mgSightVal').textContent=c.sight+' m';$('mgDemandVal').textContent=c.demand+' km/h';
  $('mgDelta').textContent=speed(b)===speed(a)?'两组相同':'B 组低 '+(speed(a)-speed(b))+' km/h';
  $('mgResults').innerHTML=result('A',a)+result('B',b);
  $('mgAt').textContent=c.demand+' km/h 停车预留';$('mgMark').textContent='白线　'+c.sight+' m';
  $('mgLanes').innerHTML=lane('A',a,scale)+lane('B',b,scale);
  const message=c.weather!=='day'?'两组共用湿路减速度假设，干地参考在此不生效。':
   basis==='reference'?'两组掌握相同的干地资料。':basis==='label'?'确认胎型后，B 组仍缺少制动参考。':'B 组缺少胎型与制动资料，实际抓地力和 A 组相同。';
  $('mgWhy').textContent=message+(b.extra?'B 组额外预留 '+b.extra.toFixed(2)+' 秒。':'两组预留时间相同。');
 }
 for(const el of dialog.querySelectorAll('[data-basis]'))el.onclick=()=>{basis=el.dataset.basis;paint()};
 dialog.oninput=paint;
 const run=c=>{dialog.close();start(c)};
 $('mgRunA').onclick=()=>run(reference());$('mgRunB').onclick=()=>run(config());
 $('mgRain').onclick=()=>run({...rainDemo});
 $('marginClose').onclick=()=>dialog.close();
 const open=()=>{if($('journeys').open)$('journeys').close();paint();dialog.showModal()};
 $('marginTrip').onclick=$('marginHud').onclick=open;
 const ctx=$('marginCam').getContext('2d');
 function hud(trip){
  const m=trip.margin,box=$('marginHud');
  box.hidden=!m;
  if(!m)return;
  $('marginBasis').textContent=m.eye?'前视实验':marginLabels[m.basis];
  $('marginTarget').textContent=(trip.auto?'规划 ':'参考 ')+speed(m)+' km/h';
  $('marginReason').textContent=m.reason;
  const eye=m.eye;
  $('marginCam').hidden=!eye;
  $('marginCues').textContent=!eye?'可用 '+fixed(m.available)+' m　·　时距 '+fixed(m.headway)+' s':
   eye.valid?'清晰 '+round(eye.visibility*100)+'　水迹 '+round(eye.water*100)+'　质量 '+round(eye.quality*100):'前视缺失或画质不足';
 }
 return {open,hud,frame:canvas=>ctx.drawImage(canvas,0,0,400,225)};
}
