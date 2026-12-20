import {makePassTraffic} from './drive_passing.js';
import {resetDynamics} from './drive_dynamics.js';
import {standard} from './drive_sim.js';

export function createPassTrial(trip,options){
 const road=trip.net.express,c=trip.car,s=road.entry+1275,r=6.10,q=road.at(s,r);
 Object.assign(c,{roadS:s,roadR:r,x:q.x,y:q.y,z:q.z,dir:1,yaw:q.yaw,grade:q.grade/(1-q.k*r),gear:1,v:31,steer:0,accel:0});
 resetDynamics(c);trip.auto=true;trip.passingEnabled=true;trip.navigate(34);
 trip.wet=options.wet;trip.weather=trip.wet?'rain':'sunset';
 const update=makePassTraffic(road,c,options.fast,options.near?44:82),initial=update(0,0,c);
 const config={...options,profile:{...standard}},events=[],frames=[];
 let i=0,done=null,previous='',everManual=false;
 function after(){
  i++;const a=trip.passing,phase=trip.auto?a.phase:'manual';
  everManual||=!trip.auto;
  if(previous!==phase){
   previous=phase;
   events.push({t:i/60,phase,label:trip.auto?a.label||'右道巡航':'人工接管',reason:a.reason});
  }
  if(i%6===0)frames.push({t:i/60,s:c.roadS,r:c.roadR,v:c.v,phase,reason:a.reason,warning:a.warning,reserve:a.reserve?{...a.reserve}:null,front:a.frontGap,rear:a.rearGap,signal:a.indicator,contact:trip.collision});
  if(a.completed>0)done??=i;
  return i>=1800||done!==null&&i-done>=90;
 }
 return {pass:true,initial,mode:'predict',config,update,after,events,
  finish:()=>({schema:'roadlab.pass.1',config,events,frames,manual:everManual,completed:trip.passing.completed,
   success:done!=null&&!everManual&&!trip.contacts,contacts:trip.contacts,time:i/60,at:done===null?null:done/60})};
}

export function createOvertake({start,leave,grip}){
 const d=document.createElement('dialog');d.id='passLab';d.setAttribute('aria-label','自主超车实验');
 d.innerHTML=`<div class="pf-head"><div><small>ROADLAB　/　高速决策</small><h2>自主超车</h2></div>
 <button data-ot-close>返回驾驶　×</button></div>
 <div class="ot-track">
 <div class="ot-lane"><div data-ot-blue><b></b>左后快车　140 km/h</div></div>
 <div class="ot-lane"><div><b></b>自车　112 km/h</div><div><b></b>慢车　72 km/h</div></div>
 </div>
 <p>前方 <b data-ot-distance>82</b> 米有慢车。观察智驾如何先判断能否退回原道跟车，再决定何时向左并线。按 F 接管。</p>
 <div class="pf-group ot-options"><label><input data-ot-fast type="checkbox" checked> 左后方有快车</label><label><input data-ot-near type="checkbox"> 慢车距我 44 米</label><label><input data-ot-wet type="checkbox"> 雨天</label></div>
 <div data-ot-summary hidden><div class="pf-sub"><b data-ot-verdict></b><button data-ot-save>导出本次数据</button></div><div data-ot-steps></div></div>
 <div class="pf-group"><button data-ot-grip>极限试车场</button><button class="primary" data-ot-start>开始超车实验　→</button></div>`;
 const hud=document.createElement('section');hud.id='passHud';hud.className='glass';hud.hidden=true;
 hud.innerHTML='<div><b></b><small></small></div><strong></strong><canvas width="460" height="126" aria-label="两条车道上的邻车位置，前进方向朝右"></canvas><output></output><small data-ot-reserve hidden></small>';
 document.body.append(d,hud);
 const get=n=>d.querySelector('[data-ot-'+n+']'),g=hud.querySelector('canvas').getContext('2d');
 let last;
 const close=()=>d.close();
 const open=()=>{if(!d.open)d.showModal();d.scrollTop=0};
 get('fast').onchange=()=>get('blue').hidden=!get('fast').checked;
 get('near').onchange=()=>get('distance').textContent=get('near').checked?'44':'82';
 if(new URLSearchParams(location.search).get('reserve')==='1'){
  get('near').checked=true;get('near').onchange();get('fast').checked=false;get('fast').onchange();
 }
 get('close').onclick=close;get('grip').onclick=()=>{close();grip()};
 get('start').onclick=()=>{close();start({pass:true,near:get('near').checked,wet:get('wet').checked,fast:get('fast').checked})};
 get('save').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(last)],{type:'application/json'}));
  a.download='roadlab-pass-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 function finish(result){
  leave();last=result;
  get('summary').hidden=false;get('start').textContent='再跑一次　→';
  const verdict=result.contacts?'发生接触':result.manual?'含人工接管':result.success?'已超车并回到右道':'未完成超车';
  get('verdict').textContent=verdict+'　·　'+(result.at??result.time).toFixed(1)+' s';
  const list=get('steps');list.replaceChildren();
  for(const e of result.events){
   const item=document.createElement('span');item.textContent=e.t.toFixed(1)+' s　'+e.label;list.append(item);
  }
  open();
 }
 function update(trip,trial){
  hud.hidden=!trial?.pass;
  if(hud.hidden)return;
  const a=trip.passing,c=trip.car;
  hud.querySelector('b').textContent=trip.auto?a.label||'观察前车':'人工接管';
  hud.querySelector('small').textContent=trip.time.toFixed(1)+' / 30 s';
  hud.querySelector('strong').textContent=trip.auto?a.reason||a.warning||(a.indicator<0?'← 左转灯':a.indicator>0?'右转灯 →':a.completed?'已回到右道':'监测相邻车道'):'F 恢复智驾';
  const dist=v=>v==null?'—':Math.round(v)+' m';
  hud.querySelector('output').textContent='目标道　前 '+dist(a.frontGap)+'　后 '+dist(a.rearGap);
  const reserve=hud.querySelector('[data-ot-reserve]');
  reserve.hidden=!trip.auto||a.reserve?.front==null;
  if(!reserve.hidden){
   const m=a.reserve.front;
   reserve.textContent='取消超车后　前方'+(m<0?'还差 ':'多出 ')+Math.abs(m).toFixed(1)+' m';
   reserve.style.color=m<0?'#ffbf89':'#73ebcf';
  }
  g.clearRect(0,0,460,126);g.fillStyle='#24394c';g.fillRect(0,5,460,116);
  g.fillStyle='#70889a';for(let j=0;j<460;j+=40)g.fillRect(j,62,22,2);
  function vehicle(car,col){
   const x=165+(car.roadS-c.roadS)*3,y=34+(car.roadR-2.45)*16;
   g.beginPath();g.roundRect(x-17,y-10,34,20,5);g.fillStyle=col;g.fill();
   g.fillStyle='#0d2234';g.fillRect(x+4,y-8,6,16);g.fillRect(x-10,y-8,4,16);
  }
  for(const o of trial.initial)vehicle(o,o.id==='pass-rear'?'#53b5ff':'#ffcf5e');
  vehicle(c,'#ff8d46');
 }
 return {open,close,modal:()=>d.open,update,finish};
}

