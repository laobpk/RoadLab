import {runStability,advanceVehicle,resetDynamics,chassisSpec} from './drive_dynamics.js';
import {createFacility} from './drive_facility.js';

const hz=60,deg=180/Math.PI;
const degrees=v=>(v*deg).toFixed(1)+'°';
const stateName={normal:'姿态稳定',understeer:'前轮推头',oversteer:'车尾侧滑'};
const tireNames=['左前','右前','左后','右后'];
const markup=`
<div class="pf-head"><div><small>ROADLAB　/　DYNAMICS　　1.8</small><h2>极限试车场</h2></div>
 <div class="pf-group"><button data-pf-blind title="盲区横穿">鬼探头</button><button data-pf-pass>智驾超车　↗</button><button data-pf-exit>返回驾驶　×</button></div></div>
<div class="pf-main">
 <div class="pf-left">
  <div class="pf-screen">
   <canvas data-pf-view aria-label="封闭试验场与两辆车的实际运动轨迹"></canvas>
   <div class="pf-overlay"><span data-pf-tag></span><span data-pf-kmh></span></div>
   <div class="pf-bottom"><span data-pf-state></span><button data-pf-camera>俯视　C</button></div>
   <div data-pf-ready hidden></div>
  </div>
  <div class="pf-axis"><b>车身侧偏角</b><span>开启 ESC</span><span>关闭 ESC</span><output data-pf-angle></output></div>
  <canvas data-pf-chart width="1360" height="164" aria-label="质心侧偏角绝对值对照，可点击跳转"></canvas>
  <div class="pf-player"><button data-pf-play>播放</button><input aria-label="试车场回放" type="range" min="0" max="300" value="0" step="1" data-pf-time><output data-pf-clock></output><button data-pf-rate>½ ×</button></div>
 </div>
 <div class="pf-right">
  <div class="pf-sub"><b>同一组方向与踏板输入</b><span data-pf-model></span></div>
  <div class="pf-table"><div><span>跟随车辆</span><span>最大侧偏</span><span>最终航向差</span></div>
   <button data-car="0"><b>ESC 开</b><span></span><span></span></button>
   <button data-car="1"><b>ESC 关</b><span></span><span></span></button></div>
  <div class="pf-sub"><b>轮胎附着利用率</b><span>橙条为稳定系统制动</span></div>
  <div class="pf-wheels">${tireNames.map(n=>'<div><span>'+n+'</span><b></b><i></i><em></em></div>').join('')}</div>
  <div class="pf-numbers"><div>前轮转角<b data-pf-steer></b></div><div>横摆角速度<b data-pf-yaw></b></div><div>ESC 力矩<b data-pf-moment></b></div></div>
  <div class="pf-settings"><label>路面<select data-pf-wet><option value="1">湿地</option><option value="0">干地</option></select></label>
  <label>初速<select data-pf-speed><option>60</option><option selected>80</option><option>100</option></select> km/h</label></div>
  <p data-pf-message></p>
  <div class="pf-group"><button data-pf-reset>标准试验</button><button class="primary" data-pf-drive>我来控车　→</button></div>
  <div class="pf-links"><span data-pf-device></span><button data-pf-save>导出数据</button></div>
 </div>
</div>`;

function manualRun(esc,config){
 const {speed}=config;
 const car=resetDynamics({v:speed/3.6,gear:1,x:0,y:0,z:0,yaw:0,steer:0,accel:0,escEnabled:esc,directSteer:true});
 const stats={peakSlip:0,finalHeading:0,escTime:0,finalOffset:0,minSpeed:speed};
 const run={esc,...config,frames:[],duration:7,stats};
 function add(input){
  const {frames}=run,time=frames.length/hz;
  if(time)advanceVehicle(car,1/hz,input.steer,input.gas,input.brake,null,run.wet,run.setup,'flat');
  const speedKmh=Math.hypot(car.v,car.sideSpeed)*3.6;
  stats.peakSlip=Math.max(stats.peakSlip,Math.abs(car.slipRatio)*deg);
  stats.finalHeading=Math.abs(car.yaw)*deg;stats.finalOffset=car.x;
  stats.minSpeed=Math.min(stats.minSpeed,speedKmh);
  stats.escTime+=car.escActive?1/hz:0;
  frames.push({...structuredClone(car),input,time,speedKmh});
 }
 add({steer:0,gas:0,brake:0});
 return {run,add};
}

export function createProving({input,getTrip,pass,blind}){
 const d=document.createElement('dialog');d.id='proving';
 d.innerHTML=markup;d.setAttribute('aria-label','极限试车场');document.body.append(d);
 const el=n=>d.querySelector('[data-pf-'+n+']'),set=(n,v)=>{if(el(n).textContent!==v)el(n).textContent=v};
 const chart=el('chart'),time=el('time'),cars=[...d.querySelectorAll('[data-car]')],tiles=[...d.querySelectorAll('.pf-wheels>div')];
 const keys=new Set();
 let draw,runs=null,selection=0,playing=false,air=false,rate=.5,index=0,current=-1,control=null,player=false;
 const config=()=>({speed:+el('speed').value,wet:el('wet').value==='1',setup:getTrip().setup});
 function graph(i){
  const g=chart.getContext('2d'),w=chart.width,h=chart.height;
  g.clearRect(0,0,w,h);
  const top=Math.max(10,Math.ceil(Math.max(...runs.map(r=>r.stats.peakSlip))/10)*10);
  const x=k=>k*(w-78)/+time.max+66,y=v=>h-18-v*(h-34)/top;
  g.font='21px Segoe UI';g.fillStyle='#96b1c2';g.textAlign='right';
  for(let j=0;j<=2;j++){
   const v=top*j*.5;
   g.fillText(v+'°',55,y(v)+7);g.fillStyle='#96b1c223';g.fillRect(66,y(v),w,2);g.fillStyle='#96b1c2';
  }
  for(let j=1;j<runs[0].duration;j++)g.fillRect(x(j*hz),h-18,2,7);
  for(const n of [1,0]){
   if(control&&n!==selection)continue;
   g.beginPath();g.lineWidth=n===selection?4.5:3;g.strokeStyle=n?'#ffba6a':'#6debc9';
   runs[n].frames.forEach((f,j)=>g.lineTo(x(j),y(Math.abs(f.slipRatio)*deg)));
   g.stroke();
  }
  g.fillStyle='#e1f8ffab';g.fillRect(x(i)-1,1,2,h-4);
  g.beginPath();g.arc(x(i),y(Math.abs(runs[selection].frames[i].slipRatio)*deg),7,0,2*Math.PI);g.fill();
 }
 function paint(force=false){
  if(!d.open||!draw||!runs)return;
  const i=Math.max(0,Math.min(Math.round(index),runs[0].frames.length-1));
  if(i===current&&!force)return;
  current=i;time.value=i;
  const f=runs[selection].frames[i];
  draw(runs,selection,i,air,!!control);graph(i);
  set('tag',(player?(control?'人工驾驶':'人工回放'):'正弦停留')+'　/　ESC '+(selection?'关':'开'));
  set('kmh',f.speedKmh.toFixed(1)+' km/h');
  set('state',stateName[f.stability]+(f.escActive?'　·　ESC 介入':''));
  el('state').classList.toggle('pf-warn',f.escActive||f.stability!=='normal');
  set('angle',degrees(Math.abs(f.slipRatio)));
  set('steer',degrees(f.steer));set('yaw',degrees(f.yawRate)+'/s');set('moment',Math.round(f.escMoment)+' Nm');
  set('clock',(i/hz).toFixed(2)+' / '+runs[0].duration+' s');
  tiles.forEach((tile,k)=>{
   const a=Math.min(1,f.wheelSlip[k]),bar=tile.querySelector('i');
   tile.querySelector('b').textContent=Math.round(100*a)+'%';
   bar.style.transform='scaleX('+a+')';bar.style.background=a>.92?'#ff8864':a>.76?'#fbd47d':'#6debc9';
   tile.querySelector('em').style.transform='scaleX('+f.escBrake[k]+')';
  });
 }
 function update(){
  cars.forEach((button,k)=>{
   const s=runs[k].stats;
   button.setAttribute('aria-pressed',k===selection);
   button.children[1].textContent=control?'—':s.peakSlip.toFixed(1)+'°';
   button.children[2].textContent=control?'—':s.finalHeading.toFixed(1)+'°';
  });
  for(const n of ['play','rate','time','speed','wet','save','pass'])el(n).disabled=!!control;
  for(const b of cars)b.disabled=!!control;
  set('drive',control?'结束试驾':player?'再开一次　→':'我来控车　→');
  set('play',playing?'暂停':index>=+time.max?'重播':'播放');
  set('model',chassisSpec.id+' 款 03');
  set('message',control?'用方向盘或 A / D 转向，W 加速，S 刹车。试车场内解除高速转角限制。':
   player?'两车重放你刚才的操作。点选上表，切换观察视角。':'两车执行相同操作。半透明车显示另一组结果。点选上表切换视角，或亲自试驾 7 秒。');
  el('ready').hidden=!control;
  paint(true);
 }
 function halt(){playing=false;keys.clear();set('play',index>=+time.max?'重播':'播放')}
 function standard(start=false){
  control=null;player=false;keys.clear();
  runs=[true,false].map(esc=>runStability({...config(),esc}));
  time.max=runs[0].frames.length-1;
  index=start?0:Math.round(2.65*hz);playing=start;update();
 }
 function finish(){
  if(!control)return;
  if(index<hz*.5)return standard();
  for(const r of runs)r.duration=+(index/hz).toFixed(2);
  time.max=index;
  control=null;input.unarm();halt();update();
 }
 function begin(){
  if(control)return finish();
  keys.clear();input.unarm();playing=false;player=true;
  const tests=[true,false].map(esc=>manualRun(esc,config()));
  runs=tests.map(t=>t.run);index=0;time.max=hz*runs[0].duration;
  control={tests,count:2.5,acc:0,rack:0,connected:false};
  update();el('ready').textContent='回正方向盘，松开踏板';
 }
 function tick(dt,pad){
  if(!d.open||!runs||document.hidden)return;
  const w=input.wheelState();
  set('device',w.enabled?(w.mode==='t300'?'T300':'外设')+' · '+(w.armed?'已就绪':w.waitingNeutral?'请回正松踏板':'等待连接'):'方向盘或 WASD');
  if(control){
   if(control.connected&&!pad.connected){finish();return}
   control.connected||=pad.connected;
   if(control.count>0){
    control.count=Math.max(0,control.count-dt);
    set('ready',w.waitingNeutral?'请回正并松踏板':'准备接车　'+Math.ceil(control.count));
    if(w.waitingNeutral)control.count=Math.max(1,control.count);
    el('ready').hidden=!control.count;
    return;
   }
   control.acc+=dt*hz;
   while(control.acc>=1&&index<+time.max){
    const wanted=(+keys.has('d')-keys.has('a'))*.235;
    control.rack+=Math.max(-.009,Math.min(.009,wanted-control.rack));
    const steer=Math.abs(control.rack)>Math.abs(pad.steer)?control.rack:pad.steer;
    const i={steer,gas:keys.has('w')?1:pad.gas,brake:keys.has('s')||keys.has(' ')?1:pad.brake,wheelDeg:pad.handwheelDeg??null};
    control.tests.forEach(t=>t.add(i));index++;control.acc--;
   }
   if(index>=+time.max)finish();
  }else if(playing){
   index=Math.min(+time.max,index+dt*rate*hz);if(index>=+time.max)halt();
  }
  paint();
 }
 el('camera').onclick=()=>{air=!air;set('camera',air?'跟随　C':'俯视　C');paint(true)};
 el('play').onclick=()=>{if(playing)return halt();if(index>=+time.max)index=0;playing=true;set('play','暂停')};
 el('rate').onclick=()=>{rate=rate===.5?1:rate===1?.25:.5;set('rate',rate+' ×')};
 el('wet').onchange=el('speed').onchange=()=>standard();
 el('reset').onclick=()=>standard(true);el('drive').onclick=begin;
 time.oninput=()=>{halt();index=+time.value;paint()};
 chart.onclick=e=>{
  if(control)return;
  const u=(e.offsetX*chart.width/chart.clientWidth-66)/(chart.width-78);
  time.value=Math.round(Math.min(1,Math.max(0,u))*time.max);time.oninput();
 };
 cars.forEach((button,k)=>button.onclick=()=>{selection=k;update()});
 el('save').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({schema:'roadlab.stability.1',hz,model:chassisSpec.id,player,runs})],{type:'application/json'}));
  a.download='roadlab-stability-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 function close(){halt();control=null;input.unarm();d.close()}
 el('blind').onclick=()=>{close();blind()};
 el('pass').onclick=()=>{close();pass()};
 el('exit').onclick=close;d.oncancel=e=>{e.preventDefault();close()};
 const key=e=>({ArrowLeft:'a',ArrowRight:'d',ArrowUp:'w',ArrowDown:'s'})[e.code]??e.key.toLowerCase();
 d.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const k=key(e);
  if(k==='c'){if(!e.repeat)el('camera').click();e.preventDefault()}
  if(control&&['a','d','w','s',' '].includes(k)){e.preventDefault();keys.add(k)}
 });
 d.addEventListener('keyup',e=>keys.delete(key(e)));
 window.addEventListener('blur',()=>{if(d.open){finish();halt()}});
 new ResizeObserver(()=>paint(true)).observe(el('view'));
 function open(){
  if(d.open)return;
  d.showModal();d.scrollTop=0;
  draw??=createFacility(el('view'));selection=0;
  standard();
 }
 return {open,close,modal:()=>d.open,tick};
}

