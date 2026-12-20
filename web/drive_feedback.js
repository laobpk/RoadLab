// Passive telemetry and offline DirectInput preview. No wheel output path.
const WHEELS=['FL','FR','RL','RR'], LABELS=['左前','右前','左后','右后'];
const PERIOD=8,Hz=60;
const SOURCES={drive:'最近驾驶',bends:'连续弯道',kerb:'单侧路肩',braking:'极限制动'};
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const signed=(x,digits=1)=>(x>0?'+':'')+x.toFixed(digits);
const fields=['wheelLoad','wheelSlip','wheelRoad'];
const columns=['source','t_s','align_nm','di_units',...['load_n','util','road_mm'].flatMap(k=>WHEELS.map(w=>w.toLowerCase()+'_'+k))];
export function feedbackFrame(car,t){
 if(!Number.isFinite(t)||t<0||!Number.isFinite(car?.alignTorque))return null;
 for(const key of fields){
  const values=car[key];
  if(values?.length!==4||typeof values[Symbol.iterator]!=='function')return null;
  for(const value of values)if(!Number.isFinite(value)||(key!=='wheelRoad'&&value<0))return null;
 }
 const torque=car.alignTorque;
 // ±8 simulated N·m maps to ±1,000 nominal units, for display and file checks only.
 const magnitude=Math.sign(torque)*Math.round(Math.min(1000,Math.abs(torque)*125));
 return {t,torque,magnitude,load:[...car.wheelLoad],slip:[...car.wheelSlip],road:Array.from(car.wheelRoad,x=>x*1000)};
}
export function feedbackCSV(source,frames){
 if(!Object.hasOwn(SOURCES,source)||!frames.length)throw Error('没有可导出的波形');
 return [columns.join(','),...frames.map(p=>[source,p.t,p.torque,p.magnitude,...p.load,...p.slip,...p.road].join(','))].join('\n')+'\n';
}

// Deliberately synthetic signals, independent of vehicle physics or controller input.
export function demoWave(source){
 if(!Object.hasOwn(SOURCES,source)||source==='drive')throw Error('未知测试波形');
 return Array.from({length:PERIOD*Hz+1},(_,i)=>{
  const t=i/Hz,s=Math.sin(t*Math.PI/2),b=Math.sin(Math.PI*t/PERIOD)**2;
  const rumble=d=>Math.sin((t-d)*Math.PI*18)*Math.exp(-(((t-d-3.7)/1.25)**4));
  const front=rumble(0),rear=rumble(.18);
  const kerb=source==='kerb',braking=source==='braking';
  const side=kerb?.4:braking?.12:s;
  const longitudinal=braking?1450*b:0;
  const vertical=kerb?[0,front*15,0,rear*15]:[0,0,0,0];
  const torque=kerb?-1.4+front*2.6:braking?-3.5*b*(1-.82*b)+.55*Math.sin(t*54)*b:-5.8*s+.5*Math.sin(t*4.7);
  return feedbackFrame({
   alignTorque:torque,
   wheelLoad:WHEELS.map((_,j)=>(j<2?4350+longitudinal:3380-longitudinal)+(j%2?1:-1)*side*1020+vertical[j]*55),
   wheelSlip:WHEELS.map((_,j)=>braking?.09+b*(j<2?1.03:.85)+.045*b*Math.sin(t*54+j):.17+Math.abs(side)*(j<2?.65:.47)+Math.abs(vertical[j])*.016),
   wheelRoad:vertical.map(x=>x/1000)
  },t);
 });
}

function eligible(pad){
 if(!pad||!pad.connected||pad.mapping!=='standard'||pad.axes.length<4||pad.buttons.length<16)return false;
 // Reject unknown identities too. A standard mapping alone does not establish the form factor.
 const id=pad.id||'';
 if(/wheel|thrustmaster|t[ -]?\d{3}|racing|pedal|fanatec|moza|g(?:25|27|29|920|923)|方向盘|force feedback/i.test(id))return false;
 if(!/xbox|xinput.*gamepad|dualshock|dualsense|playstation|switch pro controller/i.test(id))return false;
 const a=pad.vibrationActuator;
 return !!(a&&typeof a.playEffect==='function'&&typeof a.reset==='function'&&
  (a.effects?.includes('dual-rumble')||a.type==='dual-rumble'));
}
function padPanel(root){
 const select=root.querySelector('[data-pad]'),pulse=root.querySelector('[data-pulse]'),message=root.querySelector('[data-pad-note]');
 let current=null,candidates=[];
 const list=()=>{try{return Array.from(navigator.getGamepads?.()||[]).filter(eligible)}catch{return []}};
 function stop(){
  if(!current)return;
  const {actuator,timer}=current;
  current=null;clearTimeout(timer);
  try{Promise.resolve(actuator.reset()).catch(()=>{})}catch{}
  pulse.textContent='短振 60 ms';
 }
 function refresh(){
  stop();select.replaceChildren();candidates=[];
  if(!root.open||document.hidden)return;
  candidates=list();
  select.add(new Option(candidates.length?'选择标准手柄':'未发现可短振的标准手柄',''));
  candidates.forEach((p,i)=>select.add(new Option((p.index+1)+' · '+p.id,String(i))));
  pulse.disabled=true;select.disabled=!candidates.length;
  message.textContent='仅点按时播放一次双马达短振，关闭窗口立即停止。';
 }
 select.onchange=()=>{stop();pulse.disabled=select.value===''};
 pulse.onkeydown=e=>{if(e.repeat&&(e.key==='Enter'||e.key===' '))e.preventDefault()};
 pulse.onclick=async event=>{
  if(current){stop();return}
  if(!event.isTrusted||!navigator.userActivation?.isActive||document.hidden||!document.hasFocus()||!root.open||!select.value)return;
  const selected=candidates[+select.value];
  if(!selected)return;
  const pad=list().find(p=>p.index===selected.index&&p.id===selected.id);
  if(!pad){refresh();return}
  const actuator=pad.vibrationActuator;
  const token=current={actuator,timer:setTimeout(stop,100)};
  pulse.textContent='立即停止';
  try{
   const result=await actuator.playEffect('dual-rumble',{duration:60,startDelay:0,strongMagnitude:.09,weakMagnitude:.14});
   if(current===token)message.textContent=result==='complete'?'本次短振已结束。':'本次短振已中止。';
  }catch{
   if(current===token)message.textContent='手柄或浏览器未接受短振请求。';
  }finally{
   if(current===token)stop();
  }
 };
 for(const event of ['gamepadconnected','gamepaddisconnected'])window.addEventListener(event,refresh);
 for(const event of ['pagehide','blur'])window.addEventListener(event,stop);
 document.addEventListener('visibilitychange',refresh);
 root.addEventListener('close',stop);
 return {stop,refresh};
}

const markup=`
 <div class="fb-top"><div><small>ROADLAB　/　DYNAMICS</small><h2>力反馈实验室</h2></div>
 <span class="fb-lock">T300 · 仅预览</span><button data-fb-close aria-label="关闭力反馈实验室">×</button></div>
 <div class="fb-body">
  <div class="fb-tabs" role="group" aria-label="波形来源">${Object.entries(SOURCES).map(([k,v])=>'<button data-scene="'+k+'">'+v+'</button>').join('')}</div>
  <div class="fb-line"><span data-source-label></span><span data-clock></span></div>
  <div class="fb-instruments">
   <div class="fb-dial">
    <small>转向柱回正力矩</small>
    <svg viewBox="0 0 190 114" aria-hidden="true">
     <path d="M19 98A76 76 0 0 1 171 98" stroke="#324b5a" stroke-width="9" fill="none"/>
     <path d="M95 22A76 76 0 0 1 171 98" data-arc pathLength="100" stroke-width="9" fill="none"/>
     <path d="M95 10v18M9 98h19m134 0h19" stroke="#9eb5be" stroke-width="2"/>
     <g data-needle><path d="M92 98L95 35L98 98Z" fill="#f0f8ff"/><circle cx="95" cy="98" r="6" fill="#f0f8ff"/></g>
     <text x="29" y="89">左</text><text x="148" y="89">右</text>
    </svg>
    <strong data-torque></strong><small data-magnitude></small>
   </div>
   <div class="fb-scope">
    <div class="fb-line"><b>回正力矩 · N·m</b><small data-peak></small></div>
    <canvas width="1100" height="282" aria-label="回正力矩时间曲线"></canvas>
    <div class="fb-line"><button data-play></button><input type="range" min="0" step="1" aria-label="波形时间" data-seek><span data-pos></span></div>
   </div>
  </div>
  <div class="fb-table"><div class="fb-row"><small>车轮</small><small>垂向载荷 · N</small><small>轮胎利用率</small><small>路面 · mm</small></div>
   ${WHEELS.map((w,i)=>'<div class="fb-row" data-axle="'+w+'"><b>'+LABELS[i]+'<small> '+w+'</small></b><div><i></i><output></output></div><div><i></i><output></output></div><output></output></div>').join('')}
  </div>
  <p data-caption></p>
  <div class="fb-pad"><div class="fb-line"><b>手柄短振</b><select data-pad aria-label="标准手柄"></select><button data-pulse disabled>短振 60 ms</button></div><small data-pad-note></small></div>
 </div>
 <div class="fb-foot"><small>方向盘不输出扭矩 · DI 为虚拟幅值</small><button data-fb-export>导出波形 CSV</button></div>`;

function graph(canvas,frames,index,peak){
 const w=canvas.clientWidth*2,h=canvas.clientHeight*2;
 if(w&&h&&(canvas.width!==w||canvas.height!==h)){canvas.width=w;canvas.height=h}
 const g=canvas.getContext('2d'),W=canvas.width,H=canvas.height,mid=H/2;
 const first=frames[0],total=frames.at(-1).t-first.t||1;
 const width=W-95,x=p=>70+(p.t-first.t)*width/total,y=p=>mid-(mid-25)*p.torque/peak;
 g.clearRect(0,0,W,H);
 g.font='24px Consolas, monospace';g.textAlign='right';g.textBaseline='middle';
 for(const value of [-peak,0,peak]){
  const row=mid-(mid-25)*value/peak;
  g.fillStyle=value?'#2b414d':'#587581';g.fillRect(70,row,width,2);
  g.fillStyle='#9cb2c0';g.fillText(value>0?'+'+value:String(value),57,row);
 }
 for(let k=0;k<=8;k++){
  g.fillStyle='#29414e99';g.fillRect(70+k/8*width,16,1,H-32);
 }
 const path=new Path2D();for(const p of frames)path.lineTo(x(p),y(p));
 for(const [top,color] of [[0,'#6bf2d3'],[mid,'#ffb571']]){
  g.save();g.beginPath();g.rect(0,top,W,mid);g.clip();
  g.lineWidth=4;g.lineJoin='round';g.strokeStyle=color;g.stroke(path);
  const area=new Path2D(path);area.lineTo(x(frames.at(-1)),mid);area.lineTo(x(first),mid);area.closePath();
  g.fillStyle=color+'26';g.fill(area);g.restore();
 }
 const point=frames[index],pos=x(point);
 g.fillStyle='#d4e9f2cc';g.fillRect(pos-1.5,10,3,H-20);
 g.fillStyle='#fff';g.beginPath();g.arc(pos,y(point),8,0,Math.PI*2);g.fill();
}

export function createFeedback(){
 if(!document.querySelector('link[href$="drive_feedback.css"],style[data-file="drive_feedback.css"]')){
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./drive_feedback.css',import.meta.url);document.head.append(css);
 }
 const root=document.createElement('dialog');
 root.className='road-feedback';root.setAttribute('aria-label','力反馈实验室');root.innerHTML=markup;
 document.body.append(root);
 const get=q=>root.querySelector(q),seek=get('[data-seek]'),play=get('[data-play]'),pad=padPanel(root);
 const rows=[...root.querySelectorAll('[data-axle]')].map(r=>({meters:r.querySelectorAll('i'),values:r.querySelectorAll('output')}));
 let lastTrip=null,clock=0,source='drive',index=0,frames=[],peak=8,animation=null;
 const rolling=[];
 function update(trip,dt,active){
  if(trip!==lastTrip){lastTrip=trip;clock=0;rolling.length=0}
  if(!active||!trip||root.open||document.hidden||!Number.isFinite(dt)||dt<=0)return;
  const sample=feedbackFrame(trip.car,clock+dt);
  if(!sample)return;
  // The studio and the torque graph share a timebase and a bounded history.
  // Keep the body in road-local coordinates. Wheel arrays are mutated in place
  // by the integrator so a snapshot must own them.
  const c=trip.car;
  if(c.wheelTravel&&c.wheelSpin&&c.wheelHeight){
   sample.pose={x:0,z:0,yaw:0,v:c.v,steer:c.steer,gear:c.gear,braking:c.braking,modelId:c.modelId,
    pitch:c.pitch,roll:c.roll,heave:c.heave,bodyDistance:c.bodyDistance,
    accel:c.accel,lateral:c.lateral,vertical:c.vertical,alignTorque:c.alignTorque,
    driveGear:c.driveGear,rpm:c.rpm,throttle:c.throttle,
    aeroN:c.aeroN,rollingN:c.rollingN,gradeN:c.gradeN,overrunN:c.overrunN,
    wheelSpin:c.wheelSpin.slice(),wheelHeight:c.wheelHeight.slice(),wheelTravel:c.wheelTravel.slice(),
    wheelLoad:sample.load,wheelSlip:sample.slip,wheelRoad:c.wheelRoad.slice(),
    setup:trip.setup,wet:trip.wet,auto:trip.auto,t:trip.time};
  }
  clock+=dt;rolling.push(sample);
  while(rolling.length>960||clock-rolling[0].t>PERIOD+.00001)rolling.shift();
 }
 function paint(){
  const point=frames[index],t=point.t-frames[0].t;
  seek.value=index;
  get('[data-pos]').textContent=t.toFixed(2)+' s';
  const tau=point.torque,v=clamp(tau/8,-1,1);
  const color=tau<0?'#ffb571':'#6bf2d3';
  const arc=get('[data-arc]');
  arc.setAttribute('transform',v<0?'translate(190 0) scale(-1 1)':'');
  arc.setAttribute('stroke',color);arc.setAttribute('stroke-dasharray',Math.abs(v)*100+' 100');
  get('[data-needle]').setAttribute('transform','rotate('+v*90+' 95 98)');
  get('[data-torque]').textContent=signed(tau,2)+' N·m';
  get('[data-torque]').style.color=color;
  get('[data-magnitude]').textContent='DI  '+signed(point.magnitude,0)+(Math.abs(tau)>8?' · 已限幅':'');
  graph(get('canvas'),frames,index,peak);
  rows.forEach(({meters,values},i)=>{
   meters[0].style.setProperty('--level',clamp(point.load[i]/8000,0,1)*100+'%');
   meters[1].style.setProperty('--level',clamp(point.slip[i],0,1)*100+'%');
   meters[1].style.setProperty('--ink',point.slip[i]>=1?'#ff8b76':point.slip[i]>=.8?'#ffb571':'#6be8cb');
   values[0].value=Math.round(point.load[i]);
   values[1].value=Math.round(point.slip[i]*100)+'%';
   values[2].value=signed(point.road[i]);
  });
 }
 function stop(){
  cancelAnimationFrame(animation);animation=null;play.textContent='播放';
 }
 function run(){
  if(animation!==null)return stop();
  if(index===frames.length-1)index=0;
  play.textContent='暂停';
  const origin=performance.now()-1000*(frames[index].t-frames[0].t);
  function draw(now){
   if(!root.open||document.hidden)return stop();
   const t=(now-origin)/1000+frames[0].t;
   while(index+1<frames.length&&frames[index+1].t<=t)index++;
   paint();
   if(index===frames.length-1)return stop();
   animation=requestAnimationFrame(draw);
  }
  animation=requestAnimationFrame(draw);
 }
 function show(key){
  stop();pad.stop();source=key;
  const live=key==='drive';
  frames=live?rolling.slice():demoWave(key);
  for(const b of root.querySelectorAll('[data-scene]')){
   b.setAttribute('aria-pressed',String(key===b.dataset.scene));
   b.disabled=b.dataset.scene==='drive'&&rolling.length<2;
  }
  index=live?frames.length-1:0;
  peak=Math.max(2,2*Math.ceil(Math.max(...frames.map(f=>Math.abs(f.torque)))/2));
  seek.max=frames.length-1;
  get('[data-source-label]').textContent=live?'驾驶回放 · 仿真采样':'虚拟测试台 · 合成波形';
  get('[data-clock]').textContent=(frames.at(-1).t-frames[0].t).toFixed(2)+' s　·　'+frames.length+' 帧';
  get('[data-peak]').textContent='峰值 '+Math.max(...frames.map(f=>Math.abs(f.torque))).toFixed(2)+' N·m';
  get('[data-caption]').textContent='正值向右，负值向左。虚拟幅值在 ±8 N·m 处限幅至 ±1,000。轮胎利用率达到 100% 时标红。';
  paint();if(!live&&!matchMedia('(prefers-reduced-motion: reduce)').matches)run();
 }
 for(const b of root.querySelectorAll('[data-scene]'))b.onclick=()=>show(b.dataset.scene);
 seek.oninput=()=>{stop();index=+seek.value;paint()};
 play.onclick=run;
 get('[data-fb-export]').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([feedbackCSV(source,frames)],{type:'text/csv;charset=utf-8'}));
  a.download='roadlab-feedback-'+source+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 };
 get('[data-fb-close]').onclick=()=>{pad.stop();root.close()};
 root.addEventListener('cancel',pad.stop);root.addEventListener('close',stop);
 new ResizeObserver(()=>{if(root.open&&frames.length)paint()}).observe(get('canvas'));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 for(const type of ['keydown','keyup','keypress'])root.addEventListener(type,e=>e.stopPropagation());
 function recent(trip){
  if(lastTrip!==trip||rolling.length<2||!rolling.every(p=>p.pose))return [];
  return rolling.map(p=>({...p.pose,time:p.t-rolling[0].t}));
 }
 return {update,recent,modal:()=>root.open,open(){
  if(root.open)return;
  root.showModal();get('.fb-body').scrollTop=0;
  pad.refresh();show(rolling.length>=2?'drive':'bends');
 }};
}
