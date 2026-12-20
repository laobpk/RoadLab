import * as T from './three.js';
import {createVehicle,paints,applyPaint,paintIndex,trianglesFor} from './drive_vehicle.js';
import {field} from './drive_lk03_field.js';
import {chassisSpec,vehicleSpecs,selectChassis,applyChassis,dctRatios,finalDrives} from './drive_dynamics.js';

const modes=['重建车身','原算例网格','压力分布'];
const presets=[[-.735,.124],[-Math.PI/2,.06],[-2.404,.149],[-Math.PI/2,1.565]];
const car={x:0,y:0,z:0,grade:0,yaw:0,gear:1,steer:0,braking:0,wheelSpin:[0,0,0,0]};
const fmt=n=>n.toLocaleString('en-US');
const mark=`<div class="ga-main">
 <div class="ga-top">
  <div><small>ROADLAB　/　GARAGE</small><h2>领克 03</h2></div>
  <div class="ga-models" role="group" aria-label="预览车型"><button data-model="2025">2025 冠军版</button><button data-model="2027">2027 宽体</button></div>
  <div class="ga-tabs">${modes.map((v,i)=>'<button data-view="'+i+'">'+v+'</button>').join('')}</div>
  <button data-back>返回驾驶</button>
 </div>
 <div class="ga-stage">
  <canvas aria-label="旋转、滚轮缩放领克 03"></canvas>
  <div class="ga-copy"><span data-series></span><strong data-title></strong></div>
  <button data-soundcheck aria-controls="gaSound" aria-expanded="false" hidden>
   <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 10v4m5-9v14m5-17v20m5-16v12m5-8v4"/></svg>
   <span>冷启动试听</span>
  </button>
  <div class="ga-nav"><button data-spin>自动旋转</button>
  ${['前侧','侧面','后侧','俯视'].map((v,i)=>'<button data-camera="'+i+'">'+v+'</button>').join('')}</div>
  <div class="ga-float" data-hint>拖动旋转　·　滚轮缩放</div>
  <div class="ga-scale" hidden><b>压力系数 Cp</b><i></i><div><span>−1</span><span>0</span><span>+1</span></div></div>
 </div>
 <div class="ga-foot">
  <section class="ga-sound" id="gaSound" data-s-bench aria-label="冷启动试听" hidden>
   <div class="ga-instrument">
    <div class="ga-engine">
     <div><b data-s-rpm>0</b> rpm</div>
     <span class="ga-source"><i></i><span data-s-source role="status">等待启动</span><time data-s-time></time></span>
     <span class="ga-valve"><i></i>排气阀 <b data-s-state>待机</b></span>
    </div>
    <div class="ga-tach" role="meter" aria-label="转速 rpm" aria-valuemin="0" aria-valuemax="7000" aria-valuenow="0"><i></i></div>
    <div class="ga-marks" aria-hidden="true">${Array.from({length:8},(_,i)=>'<span>'+i+'</span>').join('')}</div>
   </div>
   <div class="ga-selectors">
    <div role="group" aria-label="声场"><span>声场</span><div><button data-s-field="cabin" aria-pressed="false">座舱</button><button data-s-field="exterior" aria-pressed="true">车外</button></div></div>
    <div role="group" aria-label="阀门模式"><span>阀门模式</span><div><button data-s-valve="auto" aria-pressed="true">自动</button><button data-s-valve="open" aria-pressed="false">开</button><button data-s-valve="closed" aria-pressed="false">关</button></div></div>
   </div>
   <div class="ga-engine-buttons">
    <button data-s-start><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v10M7 5a9 9 0 1 0 10 0"/></svg><span>冷启动</span></button>
    <button data-s-gas aria-keyshortcuts="W" disabled><span><kbd>W</kbd>按住给油</span><b data-s-level>0%</b></button>
   </div>
  </section>
  <div class="ga-dock">
   <div class="ga-paint">
     <p data-s-intro hidden>地库实录约 9 秒，给油或手动切阀可提前模拟。支持 T300 油门。按 J 导出最近 8 秒声音和参数。</p>
     <div class="ga-chips"></div>
     <label>前轮转向 <input aria-label="静态转向输入" type="range" min="-30" max="30" value="0"></label>
     <button data-lamp>制动灯</button>
     <button data-wheel>连接 T300</button>
     <button class="primary" data-apply>应用车漆</button>
   </div>
   <div class="ga-aero" hidden><b>OpenFOAM</b><span>正迎风 20 m/s</span><span>ρ = 1 kg/m³</span><span>参考面积 2.2 m²</span></div>
  </div>
  <div class="ga-data"></div>
  <p data-info></p>
  <details class="ga-dct" hidden><summary>2.0TD · 7DCT　查看传动比和车身参数</summary>
   <div data-specs></div>
   <label>换算车速 <input type="range" min="10" max="215" value="100" aria-label="换算车速"><output></output></label>
   <div data-gears></div>
   <p>按轮胎名义半径计算离合器完全接合时的转速，灰色表示低于怠速或超过模拟转速上限。主减速分组参考相同齿比的公开资料。换挡逻辑与扭矩曲线为模拟值。</p>
  </details>
 </div>
</div>`;

// Reconstruct the original CFD wall in its own reference frame. Do not
// transfer its pressure samples to the road car, whose wheelbase was changed.
async function archive(){
 const blob=new Blob([Uint8Array.from(atob(field.data),c=>c.charCodeAt(0))]);
 const data=await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 const n=field.points,pos=new Float32Array(3*n),rgb=new Float32Array(3*n),src=new Int16Array(data,0,4*n);
 const colors=[0x2947ec,0x14a3fb,0x71edd2,0xffde60,0xf9482f].map(c=>new T.Color(c));
 const color=new T.Color();
 for(let i=0;i<n;i++){
  for(let k=0;k<3;k++)pos[i*3+k]=src[i*4+k]/13000;
  const t=Math.min(4,Math.max(0,src[i*4+3]/5000+2)),j=Math.min(3,Math.floor(t));
  color.lerpColors(colors[j],colors[j+1],t-j).toArray(rgb,i*3);
 }
 const ix=new Uint32Array(data,n*8);
 for(let i=1;i<ix.length;i++)ix[i]+=ix[i-1];
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('color',new T.BufferAttribute(rgb,3));
 g.setIndex(new T.BufferAttribute(ix,1));g.computeVertexNormals();
 const clay=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.57,color:0x97aab2});
 const grid=new T.MeshBasicMaterial({wireframe:true,color:0x021022,transparent:true,opacity:.21,depthWrite:false});
 const flow=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:1});
 const shell=new T.Mesh(g,clay),wire=new T.Mesh(g,grid);
 shell.add(wire);
 return {shell,show(mode){shell.visible=mode!==0;shell.material=mode===1?clay:flow;wire.visible=mode===1}};
}
export function showroom(canvas){
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(23,1,.1,80);
 scene.add(new T.HemisphereLight(0xf3f9ff,0x869bad,1.72));
 for(const [x,y,z,tint,power] of [[-4,7,-4,0xf8fcff,2],[3,4,5,0xd4e5ff,1.9],[-4,1,6,0xffdcbd,.57]]){
  const light=new T.DirectionalLight(tint,power);light.position.set(x,y,z);scene.add(light);
 }
 const vehicle=createVehicle(scene);
 const reflections=new Map();
 let mirror;
 const floor=new T.Mesh(new T.PlaneGeometry(220,220).rotateX(-Math.PI/2),new T.ShaderMaterial({
  transparent:true,depthWrite:false,vertexShader:`varying vec3 p;
   void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 p;void main(){
   float r=length(p.xz);float soft=exp(-.06*r*r);
   float light=exp(-.58*pow(length(p.xz*vec2(1.,.48)),2.));
   float ring=1.-smoothstep(.002,.013,abs(r-2.85));
   vec3 c=mix(vec3(.11,.16,.21),vec3(.31,.41,.47),soft);
   c-=light*.19;c+=ring*.09;
   gl_FragColor=vec4(c,(.9+.05*light)*(1.-smoothstep(3.,14.,r)));
  }`}));
 floor.renderOrder=-2;floor.position.y=-.008;scene.add(floor);
 let archived=null,pending;
 async function init(){
  if(!pending)pending=archive().then(result=>{archived=result;scene.add(result.shell)});
  await pending;
 }
 function draw(mode,angle,tilt,zoom,paint,modelId=chassisSpec.id){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(2,Math.max(1.5,devicePixelRatio),Math.sqrt(2550000/(w*h)));
  if(canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio))renderer.setSize(w*ratio,h*ratio,false);
  cam.aspect=w/h;cam.updateProjectionMatrix();
  const dist=Math.max(7.25,14.45/cam.aspect)*zoom;
  const d=dist*Math.cos(tilt);
  cam.position.set(d*Math.sin(angle),.71+dist*Math.sin(tilt),-d*Math.cos(angle));
  cam.lookAt(0,.71,0);
  vehicle.draw({car,paint,modelId,weather:'studio',time:0},0,cam,mode!==0);
  const base=vehicle.base;
  if(mirror)mirror.visible=false;
  mirror=reflections.get(modelId);
  if(!mirror){
   mirror=base.clone();mirror.scale.y=-1;
   mirror.traverse(o=>{if(o.isMesh&&o.material.transparent)o.visible=false});
   scene.add(mirror);reflections.set(modelId,mirror);
  }
  archived?.show(mode);
  mirror.visible=mode===0&&tilt<1.4;
  if(mirror.visible){
   for(const wheel of ['FL','FR'])mirror.getObjectByName(wheel).rotation.copy(base.getObjectByName(wheel).rotation);
   for(const name of ['brake','Left','Right','Reverse'])mirror.getObjectByName(name).visible=base.getObjectByName(name).visible;
  }
  renderer.render(scene,cam);
 }
 return {draw,init};
}

// UI only. The sound engine owns its clock, the T300 and the audio graph.
function soundCheck(dialog,bench){
 const q=s=>dialog.querySelector(s),entry=q('[data-soundcheck]'),panel=q('[data-s-bench]');
 const power=q('[data-s-start]'),pedal=q('[data-s-gas]'),tach=q('.ga-tach'),rpm=q('[data-s-rpm]');
 const source=q('[data-s-source]'),elapsed=q('[data-s-time]'),level=q('[data-s-level]'),valve=q('[data-s-state]');
 const intro=q('[data-s-intro]'),instructions=intro.textContent;
 let confirmation;
 let exterior=true,mode='auto',frame,session=0,active=false,starting=false;
 let pointer=null,key='',pressed=false;
 function paint(sample,message){
  const n=Math.round(sample?.rpm||0),gas=Math.round((sample?.gas||0)*100),opening=Math.round((sample?.valve||0)*100);
  const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text};
  setText(rpm,fmt(n));setText(level,gas+'%');
  setText(valve,!sample?'待机':opening>=98?'开启':opening<=2?'关闭':opening+'%');
  setText(source,message||(sample.recorded?'地库实录':'动态模拟'));
  setText(elapsed,sample?sample.elapsed.toFixed(1)+' s':'');
  if(tach.getAttribute('aria-valuenow')!==String(n)){
   tach.setAttribute('aria-valuenow',Math.min(7000,n));
   tach.style.setProperty('--rpm',Math.min(100,n/70)+'%');
  }
  pedal.style.setProperty('--gas',gas+'%');
  panel.style.setProperty('--flap',opening*.9+'deg');
 }
 function controls(){
  panel.classList.toggle('ga-running',active);
  power.querySelector('span').textContent=starting?'取消':active?'停止':'冷启动';
  pedal.disabled=!active;
 }
 function throttle(){
  const held=active&&(pointer!==null||!!key);
  if(held===pressed)return;
  pressed=held;pedal.classList.toggle('ga-held',held);
  bench.set({gas:+held});
 }
 function halt(message='等待启动'){
  const live=active||starting;
  ++session;cancelAnimationFrame(frame);
  pointer=null;key='';active=starting=false;throttle();
  if(live)bench.stop();
  controls();paint(null,message);
 }
 function meter(){
  if(!dialog.open||panel.hidden||document.hidden)return halt();
  const sample=bench.read();
  if(!sample.running)return halt('已停止');
  paint(sample);
  frame=requestAnimationFrame(meter);
 }
 async function start(){
  if(active||starting||panel.hidden)return;
  const token=++session;
  starting=true;controls();paint(null,'正在启动');
  try{
   bench.set({gas:0,exterior,valve:mode});
   await bench.start();
   if(token!==session){
    if(!active&&!starting)bench.stop();
    return;
   }
   starting=false;active=true;controls();meter();
  }catch{
   if(token===session)halt('启动失败，请重试');
  }
 }
 function display(on){
  if(!on)halt();
  if(on)q('.ga-dct').open=false;
  panel.hidden=q('[data-s-intro]').hidden=!on;
  dialog.classList.toggle('ga-listening',on);
  entry.setAttribute('aria-expanded',String(on));
  entry.querySelector('span').textContent=on?'返回车身设置':'冷启动试听';
 }
 entry.onclick=()=>{
  if(!panel.hidden){display(false);return}
  display(true);start();
  power.focus({preventScroll:true});
  if(power.getBoundingClientRect().bottom>dialog.getBoundingClientRect().bottom)dialog.scrollTop=dialog.scrollHeight;
 };
 power.onclick=()=>{if(active||starting)halt('已停止');else start()};
 for(const btn of panel.querySelectorAll('[data-s-field],[data-s-valve]')){
  btn.onclick=()=>{
   for(const other of btn.parentElement.children)other.setAttribute('aria-pressed',String(other===btn));
   if(btn.dataset.sField)exterior=btn.dataset.sField==='exterior';
   else mode=btn.dataset.sValve;
   if(active||starting)bench.set({exterior,valve:mode});
  };
 }
 pedal.onpointerdown=e=>{
  if(!active||pointer!==null||e.button!==0)return;
  pedal.setPointerCapture(e.pointerId);pointer=e.pointerId;throttle();
 };
 pedal.onpointerup=pedal.onlostpointercapture=pedal.onpointercancel=e=>{
  if(pointer===e.pointerId){pointer=null;throttle()}
 };
 pedal.oncontextmenu=e=>e.preventDefault();
 dialog.addEventListener('keydown',e=>{
  if(!active||e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
  if(e.code==='KeyJ'&&!e.repeat&&bench.saveMark){
   e.preventDefault();
   Promise.resolve(bench.saveMark()).then(text=>{
    if(!text)return;
    clearTimeout(confirmation);intro.textContent=text;
    confirmation=setTimeout(()=>{intro.textContent=instructions},2600);
   });
   return;
  }
  if(e.code!=='KeyW'&&!(e.target===pedal&&['Space','Enter'].includes(e.code)))return;
  e.preventDefault();
  if(!e.repeat&&!key){key=e.code;throttle()}
 });
 window.addEventListener('keyup',e=>{if(e.code===key){key='';throttle()}});
 const silence=()=>{if(active||starting)halt('已停止')};
 window.addEventListener('blur',silence);
 window.addEventListener('pagehide',silence);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)silence()});
 return {open:()=>display(true),close:()=>{if(!panel.hidden)display(false)},silence};
}
export function createGarage(getTrip,notify,refresh,openWheel,bench){
 const dialog=document.createElement('dialog');dialog.id='garageLab';
 dialog.className='panel';dialog.innerHTML=mark;dialog.setAttribute('aria-label','03 车库');
 document.body.append(dialog);
 const q=s=>dialog.querySelector(s),qa=s=>dialog.querySelectorAll(s);
 const canvas=q('canvas'),hint=q('[data-hint]'),spin=q('[data-spin]');
 const sound=bench?soundCheck(dialog,bench):null;
 let mode=0,engine,paint=paintIndex(),angle,tilt,drag,zoom=1,animation=null;
 let model=chassisSpec.id;
 const speed=q('.ga-dct input'),champ=vehicleSpecs['2025'];
 q('[data-specs]').textContent=[
  '前轮驱动',champ.displacementCc+' mL',champ.maxPowerKw+' kW',champ.maxTorqueNm+' N·m',
  '整备 '+champ.mass+' kg','最大总质量 '+champ.grossMassKg+' kg',champ.tireModel+' '+champ.tire,
  '前 / 后悬 '+Math.round(champ.frontOverhang*1000)+' / '+Math.round(champ.rearOverhang*1000)+' mm',
  '前后轮距 '+Math.round(champ.track*1000)+' mm','接近角 / 离去角 '+champ.approachDeg+'° / '+champ.departureDeg+'°'
 ].join('　·　');
 function ratios(){
  q('.ga-dct output').textContent=speed.value+' km/h';
  const wheel=Number(speed.value)/3.6*30/(Math.PI*champ.radius);
  q('[data-gears]').innerHTML=[1,2,3,4,5,6,7,0].map(i=>{
   const ratio=dctRatios[i]*finalDrives[i],rpm=Math.round(wheel*ratio);
   return '<div><strong>'+(i?'D'+i:'R')+'</strong><span>'+dctRatios[i].toFixed(3)+' × '+finalDrives[i].toFixed(3)+'</span><b>'+(i?'':'−')+ratio.toFixed(3)+'</b><em class="'+(rpm<820||rpm>6600?'outside':'')+'">'+(i?fmt(rpm)+' rpm':'倒挡')+'</em></div>';
  }).join('');
 }
 speed.oninput=ratios;ratios();
 q('.ga-dct').ontoggle=()=>{if(q('.ga-dct').open)dialog.scrollTop=dialog.scrollHeight};
 function draw(){if(dialog.open&&engine)engine.draw(mode,angle,tilt,zoom,paint,model)}
 function stop(){
  if(animation!==null)cancelAnimationFrame(animation);
  spin.setAttribute('aria-pressed','false');spin.textContent='自动旋转';animation=null;
 }
 spin.onclick=()=>{
  if(animation!==null)return stop();
  spin.setAttribute('aria-pressed','true');spin.textContent='停止旋转';
  let last=performance.now();
  function tick(now){
   if(!dialog.open||document.hidden)return stop();
   angle-=Math.min(100,now-last)*.00032;last=now;draw();
   animation=requestAnimationFrame(tick);
  }
  animation=requestAnimationFrame(tick);
 };
 function camera(i){stop();[angle,tilt]=presets[i];zoom=1;draw()}
 function update(){
  const spec=vehicleSpecs[model],is25=model==='2025';
  for(const b of qa('[data-model]'))b.setAttribute('aria-pressed',String(!mode&&b.dataset.model===model));
  for(const b of qa('[data-view]'))b.setAttribute('aria-pressed',String(+b.dataset.view===mode));
  for(const b of qa('[data-paint]'))b.setAttribute('aria-pressed',String(+b.dataset.paint===paint));
  q('.ga-paint').hidden=mode!==0;q('.ga-aero').hidden=!mode;q('.ga-scale').hidden=mode!==2;
  q('[data-soundcheck]').hidden=!sound||!is25||mode!==0;
  q('[data-series]').textContent=[is25?'2025   /   2.0TD   7DCT':'2027   /   WIDEBODY','03   /   CFD SURFACE','03   /   WALL PRESSURE'][mode];
  q('.ga-dct').hidden=mode!==0||!is25;
  if(q('.ga-dct').hidden)q('.ga-dct').open=false;
  q('[data-title]').textContent=mode===0?paints[paint][0]:mode===1?'原始风洞模型':'第 500 步';
  q('[data-apply]').textContent=model!==chassisSpec.id?'驾驶这辆车':paint===paintIndex()?'返回驾驶':'应用车漆并返回';
  q('[data-lamp]').setAttribute('aria-pressed',String(!!car.braking));
  q('[data-info]').textContent=mode===0?(is25?'运动升级包　·　碳纤维驭风尾翼　·　19 英寸轮圈　·　'+spec.tireModel+' '+spec.serviceDescription+'（车主提供）　·　前驱湿式双离合　·　轮距 1597 mm':'参考 2027 款领克 03 宽体官图建模，车漆含自定义颜色。原算例使用的是另一套车身。'):
   '压力来自原始车身的计算网格。系数和阻力取第 401–500 步均值，仅供对照，未用于重建车的行驶阻力。';
  const stats=mode===0?[['车身长度',spec.length.toFixed(3)+' m'],['车身宽度',spec.width.toFixed(3)+' m'],['车高',spec.height.toFixed(3)+' m'],['轴距',spec.wheelbase.toFixed(3)+' m'],['三角面',fmt(trianglesFor(model))]]:
   [['车身壁面',fmt(field.faces)],['平均 Cd',field.Cd.toFixed(4)],['平均 CdA',field.CdA.toFixed(4)+' m²'],['平均阻力',(200*field.CdA).toFixed(1)+' N']];
  q('.ga-data').innerHTML=stats.map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join('');
  draw();
 }
 let selection=0;
 async function show(i){
  sound?.close();
  const token=++selection;
  if(i){
   hint.textContent='正在读取原始壁面…';
   try{await engine.init()}catch(e){hint.textContent='无法解压壁面，请用新版 Chrome 或 Edge 打开';return}
  }
  if(token!==selection)return;
  mode=i;hint.textContent='拖动旋转　·　滚轮缩放';update();
 }
 for(const b of qa('[data-view]'))b.onclick=()=>show(+b.dataset.view);
 for(const b of qa('[data-model]'))b.onclick=()=>{
  model=b.dataset.model;paint=paintIndex(model);show(0);
 };
 for(const b of qa('[data-camera]'))b.onclick=()=>camera(+b.dataset.camera);
 paints.forEach(([name,hex],i)=>{
  const b=document.createElement('button');b.title=name;b.setAttribute('aria-label',name);
  b.dataset.paint=i;b.style.setProperty('--paint','#'+hex.toString(16).padStart(6,'0'));
  b.onclick=()=>{paint=i;update()};q('.ga-chips').append(b);
 });
 q('.ga-paint input').oninput=e=>{car.steer=+e.target.value*Math.PI/180;draw()};
 q('[data-lamp]').onclick=()=>{car.braking=1-car.braking;if(car.braking)camera(2);update()};
 canvas.onpointerdown=e=>{stop();canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,angle,tilt]};
 canvas.onlostpointercapture=()=>{drag=null};
 canvas.onpointermove=e=>{
  if(!drag)return;
  angle=drag[2]+(e.clientX-drag[0])*.008;tilt=Math.max(.045,Math.min(1.565,drag[3]+(e.clientY-drag[1])*.007));draw();
 };
 canvas.onwheel=e=>{e.preventDefault();zoom=Math.min(1.5,Math.max(.54,zoom*Math.exp(.001*e.deltaY)));draw()};
 function close(){sound?.close();stop();dialog.close()}
 q('[data-back]').onclick=close;
 function apply(connect=false){
  const changed=model!==chassisSpec.id;
  if(changed){
   selectChassis(model);applyChassis(getTrip().car);
   try{localStorage.setItem('roadlab.03.model',model)}catch{}
   getTrip().log('切换车型 · '+model);
  }
  if(changed||paint!==paintIndex()){
   applyPaint(paint,model);refresh(changed);notify('领克 03 · '+model+' · '+paints[paint][0]);
  }
  close();
  if(connect)openWheel();
 }
 q('[data-apply]').onclick=()=>apply();
 q('[data-wheel]').onclick=()=>{
  if(sound&&!q('[data-s-bench]').hidden){
   // The input dialog stacks above the parked car. Even cancelling returns
   // to the bench without applying the preview paint or engaging drive.
   sound.silence();stop();openWheel(true);
  }else apply(true);
 };
 dialog.addEventListener('close',()=>{sound?.close();stop();selection++;if(['#garage','#champion','#soundcheck'].includes(location.hash))history.replaceState(null,'','#'+getTrip().expedition)});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 new ResizeObserver(draw).observe(canvas);
 function open(){
  if(dialog.open)return;
  const listening=location.hash==='#soundcheck';
  model=listening||location.hash==='#champion'?'2025':chassisSpec.id;
  mode=0;paint=paintIndex(model);car.steer=car.braking=0;q('.ga-paint input').value=0;
  if(listening){paint=paints.findIndex(([name])=>name==='冠军橙');sound?.open()}
  q('.ga-dct').open=false;
  [angle,tilt]=presets[model==='2025'?2:0];zoom=1;
  dialog.showModal();dialog.scrollTop=0;
  engine??=showroom(canvas);
  update();
 }
 return {modal:()=>dialog.open,open,close};
}
