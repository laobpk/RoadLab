import * as T from './three.js';
import {createVehicle} from './drive_vehicle.js';
import {filmPercent,isWetWeather,setFilmPercent} from './drive_weather.js';
import {maneuvers,runBench,runLiftOff,runBrake100,brakeReference,runPowerPull,pullRecords,dynoReference,dynoHp,setups,roadProfile,chassisSpec,vehicleSpecs} from './drive_dynamics.js';

const wheels=['左前','右前','左后','右后'];
const keys=Object.keys(setups);
const colors=['#fabe72','#64efd3','#92aeff'];
const dctTests=['pull','stop100','lift'];
const pullMarks=[0,60,80,100,120,140,160];
const powerFlows=[
 ['engineKw','曲轴输出','#cedae4'],['lossKw','传动损耗','#c4a1ec'],
 ['wheelKw','轮上功率',colors[2]],['dragKw','空气阻力',colors[0]],
 ['rollKw','滚动阻力','#e69191'],['netKw','加速可用',colors[1]]
];
const deg=a=>(a*180/Math.PI).toFixed(2)+'°';
const mm=m=>Math.round(m*1000);
const load=n=>(n/1000).toFixed(2);
const percent=n=>Math.round(n*100)+'%';
const exposure={brake:[-1.22,.19],weave:[-.46,.16],left:[-1.08,.22]};
const slopes=[{name:'上坡 3%',grade:.03},{name:'平路',grade:0},{name:'下坡 3%',grade:-.03}];
const stops=[
 {id:'dry',name:'干地全刹',wet:false,pedal:1,color:colors[1]},
 {id:'wet',name:'湿地全刹',wet:true,pedal:1,color:colors[2]},
 {id:'half',name:'干地半刹',wet:false,pedal:.5,color:colors[0]}
];
// External reference marks only. These are different cars/tyre sizes.
// Do not feed the ABV measurements back to the simulator or planner.
const wetReferences=[
 {name:'MC7',year:2024,size:'235/45 R18',dry:33.42,wet:43.95},
 {name:'SC7',year:2026,size:'245/40 R19',dry:33.32,wet:41.25}
];
const nearestFrame=(run,metres)=>run.frames.reduce((best,c,j)=>
 Math.abs(c.bodyDistance-metres)<Math.abs(run.frames[best].bodyDistance-metres)?j:best,0);
const forces=[['aeroN','风阻'],['rollingN','滚阻'],['overrunN','发动机反拖'],['gradeN','坡度阻力']];
function dragSummary(c){
 return '风阻 '+Math.round(c.aeroN)+' N　反拖 '+Math.round(c.overrunN)+' N';
}

// One lazy WebGL context for the bench. The vehicle uses the exact same
// geometry and pose transforms as the chase camera. No exaggerated rotations.
export function studio(canvas,repaint){
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(25,1,.1,42);
 scene.add(new T.HemisphereLight(0xe5f4ff,0x6f8698,1.95));
 const lamp=(x,y,z,color,v)=>{
  const light=new T.DirectionalLight(color,v);
  light.position.set(x,y,z);scene.add(light);
 };
 lamp(-4,8,-5,0xfffbef,2.35);lamp(4,3,3,0x91ceff,2.9);
 lamp(-3,1,5,0xffbc89,.82);
 const vehicle=createVehicle(scene);
 const grid=new T.GridHelper(32,64,0x729ab1,0x4d7286);
 grid.material.transparent=true;grid.material.opacity=.29;grid.position.y=-.035;
 scene.add(grid);
 const road=new T.Group();scene.add(road);
 // 34 mm asymmetric raised strip. Sample the actual pulse function.
 const surface=new T.PlaneGeometry(1.2,2.4,1,48).rotateX(-Math.PI/2);
 const v=surface.attributes.position;
 for(let i=0;i<v.count;i++)v.setY(i,roadProfile(36.2-v.getZ(i),-chassisSpec.track/2,'left'));
 surface.computeVertexNormals();
 const ridge=new T.Mesh(surface,new T.MeshStandardMaterial({color:0xe5a25b,roughness:.72}));
 ridge.position.x=-chassisSpec.track/2;road.add(ridge);
 const pad=new T.MeshBasicMaterial({color:0x6bf7d3,transparent:true,opacity:.7});
 const contacts=wheels.map((_,i)=>{
  const plane=new T.Mesh(new T.PlaneGeometry(.58,.5).rotateX(-Math.PI/2),pad.clone());
  plane.position.set((i%2?1:-1)*chassisSpec.track/2,0,(i<2?-1:1)*chassisSpec.wheelbase/2);scene.add(plane);return plane;
 });
 let angle,elevation,drag;
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,angle,elevation]};
 canvas.onlostpointercapture=()=>{drag=null};
 canvas.onpointermove=e=>{
  if(!drag)return;
  angle=drag[2]+(e.clientX-drag[0])*.009;
  elevation=Math.min(.92,Math.max(.03,drag[3]+(e.clientY-drag[1])*.006));repaint();
 };
 return {
  focus(key){[angle,elevation]=exposure[key]},
  draw(c,event){
   const w=canvas.clientWidth,h=canvas.clientHeight;
   if(!w||!h)return;
   const px=Math.min(2,devicePixelRatio);
   if(canvas.width!==Math.floor(w*px)||canvas.height!==Math.floor(h*px))renderer.setSize(w*px,h*px,false);
   camera.aspect=w/h;camera.updateProjectionMatrix();
   const distance=Math.max(6.8,13.8/camera.aspect);
   const d=distance*Math.cos(elevation);
   camera.position.set(d*Math.sin(angle),.68+distance*Math.sin(elevation),-d*Math.cos(angle));
   camera.lookAt(0,.68,0);
   grid.position.z=c.bodyDistance%.5;
   const spec=vehicleSpecs[c.modelId]||chassisSpec;
   ridge.visible=event==='left';ridge.position.z=c.bodyDistance-36.2;ridge.position.x=-spec.track/2;
   contacts.forEach((p,i)=>{
    p.position.x=(i%2?1:-1)*spec.track/2;
    p.scale.z=c.wheelLoad[i]/4200;
    p.position.y=c.wheelRoad[i]+.004;
    p.material.color.set(c.wheelSlip[i]>.92?0xff9867:0x65f5d8);
   });
   vehicle.draw({car:c,time:c.time,weather:'day'},0,camera,false);
   renderer.render(scene,camera);
  }
 };
}
function compareLine(canvas,results,metric,key){
 const g=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
 g.clearRect(0,0,W,H);g.lineCap='round';
 const value=c=>metric==='vertical'?c.vertical/9.81:c[metric]*180/Math.PI;
 const max=Math.max(.001,...results.flatMap(r=>r.frames.map(c=>Math.abs(value(c)))));
 const y=v=>H*(.5-.42*v/max);
 const x=i=>i*W/(results[0].frames.length-1);
 g.beginPath();
 for(let i=0;i<W;i+=x(60)){g.moveTo(i,0);g.lineTo(i,H)}
 g.moveTo(0,H/2);g.lineTo(W,H/2);
 g.lineWidth=2;g.strokeStyle='#344453';g.stroke();
 for(const r of results){
  g.beginPath();r.frames.forEach((c,i)=>g.lineTo(x(i),y(value(c))));
  g.strokeStyle=colors[keys.indexOf(r.setup)];g.lineWidth=r.setup===key?5:2.5;g.stroke();
 }
}
function speedPlot(canvas,axis,results,index){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height,{speed,duration}=results[0];
 const braking=results[0].stopTime!=null;
 const target=braking?speed/2:results[0].target,interval=braking?1:5;
 const low=Math.floor(Math.min(...results.map(r=>r.frames.at(-1).v*3.6))/10)*10;
 const y=kmh=>18+(speed-kmh)/(speed-low)*(H-33);
 ctx.clearRect(0,0,W,H);ctx.lineWidth=2;axis.replaceChildren();
 for(let s=interval;s<duration;s+=interval){
  const x=s*W/duration;ctx.fillStyle='#213041';ctx.fillRect(x,0,2,H);
 }
 for(const k of [speed,target,low]){
  ctx.strokeStyle=k===target?'#698597':'#2d4052';ctx.setLineDash(k===target?[10,8]:[]);
  ctx.beginPath();ctx.moveTo(0,y(k));ctx.lineTo(W,y(k));ctx.stroke();
  const label=document.createElement('span');
  label.textContent=k;label.style.top=y(k)/H*100+'%';axis.append(label);
 }
 ctx.setLineDash([]);
 for(const i of [0,1,2].sort((a,b)=>Number(a===index)-Number(b===index))){
  const run=results[i];
  ctx.strokeStyle=ctx.fillStyle=braking?stops[i].color:colors[i];ctx.lineWidth=i===index?6:3;
  ctx.globalAlpha=i===index?1:.70;ctx.beginPath();
  for(const f of run.frames){
   ctx.lineTo(f.time*W/duration,y(f.v*3.6));
   if(braking&&!f.v)break;
  }
  ctx.stroke();
  const marker=braking?run.stopTime:run.crossing?.time;
  if(marker!=null){
   ctx.beginPath();ctx.arc(marker*W/duration,y(braking?0:target),i===index?9:6,0,Math.PI*2);ctx.fill();
  }
 }
 ctx.globalAlpha=1;
}
function drawDyno(canvas,c){
 const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
 const x=r=>20+(r-2000)*(w-40)/4180,y=p=>h-39-(h-60)*p/240;
 g.clearRect(0,0,w,h);g.lineWidth=2;g.textAlign='center';g.font='21px Consolas, monospace';
 for(const r of [2500,3500,4500,5500]){
  g.strokeStyle='#2f4455';g.beginPath();g.moveTo(x(r),12);g.lineTo(x(r),h-36);g.stroke();
  g.fillStyle='#aac1d1';g.fillText(r,x(r),h-10);
 }
 g.beginPath();g.strokeStyle='#ffbc74';g.lineWidth=4;
 for(const [r,p] of dynoReference.curve)g.lineTo(x(r),y(p));
 g.stroke();
 const hp=dynoHp(c.rpm);
 if(c.onDyno&&hp!=null){
  g.lineWidth=2;g.strokeStyle='#dfedf9';g.beginPath();g.moveTo(x(c.rpm),10);
  g.lineTo(x(c.rpm),h-36);g.stroke();g.fillStyle='#e4fff7';g.beginPath();
  g.arc(x(c.rpm),y(hp),7,0,Math.PI*2);g.fill();
 }
}
function powerPlot(canvas,axis,seconds,run){
 const {frames,duration,marks}=run;
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
 const x=t=>W*t/duration;
 const low=Math.min(0,...frames.map(f=>f.netKw));
 const high=Math.max(200,...frames.map(f=>Math.max(f.netKw,3.6*f.v)));
 const y=n=>18+(high-n)*(H-36)/(high-low);
 const tick=(node,label,side,pct)=>{
  const span=document.createElement('span');
  span.style[side]=pct+'%';span.textContent=label;node.append(span);
 };
 axis.replaceChildren();seconds.replaceChildren();
 ctx.clearRect(0,0,W,H);ctx.save();
 ctx.fillStyle='#65f4da0b';ctx.fillRect(x(marks[60]),0,x(run.elapsed),H);
 for(const n of [0,100,200]){
  ctx.fillStyle=n?'#263848':'#45606b';ctx.fillRect(0,y(n),W,2);
  tick(axis,n,'top',100*y(n)/H);
 }
 for(let t=0;t<duration-2;t+=5){
  ctx.fillStyle='#263848';ctx.fillRect(x(t),0,2,H);
  tick(seconds,t,'left',100*t/duration);
 }
 tick(seconds,duration+' s','left',100);
 ctx.strokeStyle='#587185';ctx.lineWidth=2;ctx.setLineDash([8,8]);
 for(const k of [60,160]){
  ctx.beginPath();ctx.moveTo(x(marks[k]),0);ctx.lineTo(x(marks[k]),H);ctx.stroke();
 }
 ctx.setLineDash([]);ctx.lineJoin='round';
 for(const [color,value] of [[colors[2],c=>c.v*3.6],[colors[1],c=>c.netKw],[colors[0],c=>c.dragKw]]){
  ctx.lineWidth=4;ctx.strokeStyle=color;ctx.beginPath();
  for(const c of frames)ctx.lineTo(x(c.time),y(value(c)));
  ctx.stroke();
 }
 ctx.fillStyle=colors[2];
 for(const k of [60,160]){
  ctx.beginPath();ctx.arc(x(marks[k]),y(k),8,0,2*Math.PI);ctx.fill();
 }
 ctx.restore();
}
const options=Object.entries(maneuvers).map(([key,e])=>'<button data-test="'+key+'">'+e.name+'</button>').join('');
const tiles=wheels.map(label=>'<div><span>'+label+'</span><strong></strong><div class="ch-rail"><i></i></div><output></output></div>').join('');
const markup=`
 <div class="row ch-head"><div><small>ROADLAB　/　DYNAMICS　　1.18</small><h2>底盘实验室</h2></div>
 <div class="ch-group">${options}<button data-test="pull">加速功率</button><button data-test="stop100">百公里制动</button><button data-test="lift">收油滑行</button><button data-test="recent" title="回看刚才的驾驶，快捷键 V">驾驶回看</button></div>
 <button data-back>返回驾驶</button></div>
 <div class="ch-content"><div>
  <div class="ch-scene">
   <canvas data-studio aria-label="三维底盘试验，拖动转动视角"></canvas>
   <div class="ch-caption"><span data-title></span><b data-speed></b></div>
   <div class="ch-pose"><span data-pitch></span><span data-roll></span><span data-accel></span></div>
   <small>拖动旋转视角</small>
  </div>
  <div class="ch-distance" hidden>
   <span>0 m</span><div class="ch-strip"><i></i><b>${brakeReference.distance} m</b></div><span data-scale></span>
   <button data-atmark aria-pressed="false" title="按参考距离对齐三组回放，取最接近的采样帧。再次点击恢复按时间对齐">定位 ${brakeReference.distance} m</button>
  </div>
  <div class="ch-marks" hidden aria-label="跳至对应车速">
   ${pullMarks.map(k=>'<button data-kmh="'+k+'" title="跳至 '+k+' km/h">'+(k||'起步')+'</button>').join('')}
   <small>km/h</small>
  </div>
  <div class="row ch-sub"><b data-metric></b><div data-legend></div></div>
  <div class="ch-graph"><div data-axis hidden></div><div class="ch-lines"><canvas data-plot width="1320" height="224"></canvas><i data-needle></i></div></div>
  <div class="ch-seconds" hidden></div>
  <div class="row ch-transport"><button data-play>▶ 播放</button>
   <input aria-label="实验时间" type="range" min="0" step="1" data-time>
   <output data-clock></output>
   <select aria-label="回放速度" data-speedmode><option value=".25">¼ ×</option><option value=".5" selected>½ ×</option><option value="1">1 ×</option></select>
  </div>
 </div>
 <div class="ch-right">
  <div class="row"><b data-units>四轮垂向载荷　kN</b><select data-source hidden aria-label="加速测试功率来源"><option value="road">道路拟合</option><option value="dyno">轮上测功图</option></select><small data-pedal hidden></small><select data-wet aria-label="实验附着条件"><option value="0">干地</option><option value="1">湿地</option></select>
   <select data-initial hidden aria-label="收油速度与目标车速，千米每小时"><option value="170">170 → 120</option><option value="120">120 → 100</option></select></div>
  <div data-forces hidden>${forces.map(([k,name])=>'<div><span>'+name+'</span><b data-force="'+k+'"></b><i></i></div>').join('')}</div>
  <div class="ch-conditions" hidden><select data-ambient aria-label="道路参考环境"><option value="mild">15.44 ℃　102.1 kPa　61%</option><option value="cold">−2.01 ℃　103.1 kPa　65%</option></select><small data-density></small></div>
  <section class="ch-dyno" hidden><div class="row"><b>轮上曲线　HP</b><small>峰值 235.9 HP</small></div>
   <canvas data-curve width="640" height="176" aria-label="轮上马力随转速的变化，横轴为每分钟转速"></canvas></section>
  <div data-power hidden>
   ${powerFlows.map(([k,name,color])=>'<div style="--flow:'+color+'"><span>'+name+'</span><div><i></i></div><b data-kw="'+k+'"></b></div>').join('')}
  </div>
  <div class="ch-tiles">${tiles}</div>
  <small data-detail>下排显示悬架行程（正为压缩）和抓地利用率</small>
  <div class="ch-summary"><b>悬架对照</b><small>点选一行切换</small></div>
  <div class="ch-table"></div>
  <div class="ch-film" role="group" aria-label="MC6 湿地制动距离假设" hidden>
   <b>MC6 湿地假设</b>
   <button data-film="30" title="薄水膜下全刹距离比干地增加 30%，同步到驾驶">+30%</button>
   <button data-film="35" title="薄水膜下全刹距离比干地增加 35%，同步到驾驶">+35%</button>
   <button data-film="0" title="对照积水工况下的低附着假设，保留行车时的薄水膜设置">低附着</button>
  </div>
  <p data-note></p>
  <section class="ch-tyres" hidden>
   <b>马牌轮胎实测</b><small>ABV 车比得 · 水膜 0.7 mm</small>
   <div><span>轮胎</span><span>干地</span><span>湿地</span><span>增幅</span></div>
   ${wetReferences.map(r=>`<button data-tyre="${r.name}" title="${r.year} · ${r.size} · 对照模拟车的湿地制动">
    <strong>${r.name}</strong><span>${r.dry.toFixed(2)} m</span><span>${r.wet.toFixed(2)} m</span><span>+${((r.wet/r.dry-1)*100).toFixed(1)}%</span></button>`).join('')}
   <small aria-live="polite"><span data-tyre-info></span> 轮胎规格不同，仅作参考。</small>
  </section>
 </div></div>
 <div class="ch-foot"><label>行车路面 <select data-terrain><option value="flat">平整</option><option value="normal">日常</option><option value="broken">破损</option></select></label>
 <label><input type="checkbox" data-display> 行车显示四轮数据　<kbd>T</kbd></label>
 <span class="spacer"></span><button class="primary" data-apply></button></div>`;

function displayTiles(container){
 const tiles=Array.from(container.children,x=>[x.querySelector('strong'),x.querySelector('i'),x.querySelector('output')]);
 return c=>tiles.forEach(([label,bar,travel],i)=>{
  const slip=c.wheelSlip[i],stroke=mm(c.wheelTravel[i]);
  label.textContent=load(c.wheelLoad[i]);
  bar.style.width=percent(Math.min(1,c.wheelLoad[i]/7600));
  bar.style.background=slip>.92?'#ff966c':slip>.76?'#ffcd7a':'var(--a)';
  travel.textContent=(stroke>0?'+':'')+stroke+' mm　'+percent(slip);
 });
}

export function createChassis(getTrip,toast,getHistory){
 const dialog=document.createElement('dialog');dialog.id='chassisLab';dialog.className='panel';
 dialog.setAttribute('aria-label','底盘实验室');dialog.innerHTML=markup;document.body.append(dialog);
 const q=s=>dialog.querySelector(s),get=s=>q('[data-'+s+']');
 const controls=document.createElement('section');controls.id='loadHud';controls.hidden=true;controls.className='glass';
 controls.innerHTML='<div class="row"><b></b><small>kN　·　T 隐藏</small></div><div class="ch-tiles">'+tiles+'</div><div class="ch-lift-hud" hidden></div><div class="row"><span></span><span></span></div>';
 document.getElementById('topRight').append(controls);
 const live=displayTiles(controls.children[1]),display=displayTiles(q('.ch-tiles'));
 function hud(c){
  if(controls.hidden)return;
  live(c);controls.querySelector('b').textContent=setups[getTrip().setup].name+'悬架';
  const status=controls.querySelector('.ch-lift-hud');
  status.hidden=c.modelId!=='2025'||c.gear<0;
  if(!status.hidden)status.textContent=dragSummary(c)+'\n坡阻 '+Math.round(c.gradeN)+' N　纵向 '+c.accel.toFixed(2)+' m/s²';
  const row=controls.lastElementChild;
  row.firstChild.textContent='俯仰 '+deg(c.pitch);row.lastChild.textContent='侧倾 '+deg(c.roll);
 }
 function toggle(){controls.hidden=!controls.hidden;hud(getTrip().car)}
 const time=get('time'),play=get('play'),wet=get('wet'),table=q('.ch-table');
 let engine,trial,results,part='brake',key='road',frame=null,recentFrames=[],measure='pitch',slopeIndex=1;
 const distance=q('.ch-distance'),strip=q('.ch-strip'),bookmark=get('atmark');
 const marks=q('.ch-marks'),seconds=q('.ch-seconds');
 const jumps=Array.from(marks.querySelectorAll('button'));
 const kw=powerFlows.map(([k])=>{
  const el=q('[data-kw="'+k+'"]');return [k,el,el.previousElementSibling.firstElementChild];
 });
 let distanceScale,referenceFrame;
 const gauges=forces.map(([k])=>[k,q('[data-force="'+k+'"]')]);
 function paint(){
  if(!dialog.open||!trial)return;
  const c=trial.frames[+time.value];
  engine.draw(c,part);
  const replay=part==='recent';
  get('clock').textContent=c.time.toFixed(2)+' / '+Number(trial.frames.at(-1).time.toFixed(2))+' s';
  get('needle').style.left=(time.value*100/time.max)+'%';
  get('speed').textContent=(c.v*3.6).toFixed(1)+' km/h';
  if(part==='pull'){
   get('pitch').textContent='D'+c.driveGear+(c.shiftPhase?' 换挡':'')+'　'+Math.round(c.rpm)+' rpm';
   get('roll').textContent=Math.round(c.bodyDistance)+' m';
   get('accel').textContent=c.accel.toFixed(2)+' m/s²';
   for(const [k,el,bar] of kw){
    if(c[k]==null)continue;
    el.textContent=c[k].toFixed(1);
    bar.style.width=Math.min(100,Math.max(0,c[k]/2))+'%';
   }
   if(trial.dyno){
    drawDyno(get('curve'),c);
    get('detail').textContent=c.onDyno?'转速 '+Math.round(c.rpm)+' rpm　·　图示约 '+Math.round(dynoHp(c.rpm))+' HP':'一挡起步与首次换挡沿用道路模型';
   }
   for(const b of jumps)b.setAttribute('aria-pressed',String(+time.value===+b.dataset.frame));
   return;
  }
  if(part==='stop100'){
   if(tyreFocus&&(trial!==wetRun||+time.value!==+tyreFocus.dataset.frame))highlightTyre(null);
   get('pitch').textContent=(c.pitch<=0?'点头 ':'抬头 ')+deg(Math.abs(c.pitch));
   get('roll').textContent='已驶 '+c.bodyDistance.toFixed(2)+' m';
   get('accel').textContent='纵向 '+(c.accel/9.81).toFixed(2)+' g';
   get('pedal').textContent='制动踏板 '+percent(c.braking);
   strip.style.setProperty('--progress',100*c.bodyDistance/distanceScale+'%');
   const loads=c.wheelLoad;
   get('detail').textContent='前轴占 '+percent((loads[0]+loads[1])/loads.reduce((a,b)=>a+b,0))+'　下排为悬架行程和抓地利用率';
   display(c);
   return;
  }
  if(part==='lift'){
   get('title').textContent='2025 款 03　/　'+slopes[slopeIndex].name;
   get('pitch').textContent='D'+c.driveGear+(c.shiftPhase?' 换挡':'')+'　'+Math.round(c.rpm)+' rpm';
   get('roll').textContent=Math.round(c.bodyDistance)+' m';
   get('accel').textContent=c.time?c.accel.toFixed(2)+' m/s²':'松油前';
   for(const [k,el] of gauges){
    el.textContent=Math.round(c[k])+' N';
    el.nextElementSibling.style.width=Math.min(100,Math.abs(c[k])/12)+'%';
    el.parentElement.classList.toggle('assisting',c[k]<0);
   }
   get('detail').textContent='油门 '+percent(c.throttle)+'　制动 '+percent(c.braking)+(c.gradeN<0?'　负值表示下坡助力':'');
   return;
  }
  get('pitch').textContent='俯仰 '+deg(c.pitch);
  get('roll').textContent='侧倾 '+deg(c.roll);
  const axis=replay?{pitch:'brake',roll:'weave',vertical:'left'}[measure]:part;
  get('accel').textContent=({brake:'纵向 ',weave:'横向 ',left:'垂向 '})[axis]+(({brake:c.accel,weave:c.lateral,left:c.vertical})[axis]/9.81).toFixed(2)+' g';
  if(replay){
   get('title').textContent=(c.auto?'智驾':'人工')+'　/　'+setups[c.setup].name+'　/　'+(c.wet?'湿地':'干地');
   get('legend').textContent='行程 '+c.t.toFixed(2)+' s　回正 '+c.alignTorque.toFixed(2)+' N·m';
   get('note').textContent=c.modelId==='2025'&&c.gear>0?
    'D'+c.driveGear+'　'+Math.round(c.rpm)+' rpm　油门 '+percent(c.throttle)+'　制动 '+percent(c.braking)+'\n'+
    dragSummary(c)+'\n滚阻 '+Math.round(c.rollingN)+' N　坡阻 '+Math.round(c.gradeN)+' N':
    '按 V 可回看最近 8 秒。车身姿态以路面为基准，平移和航向已固定。回看时行程暂停。';
  }
  display(c);
 }
 function stop(){if(frame!==null)cancelAnimationFrame(frame);frame=null;play.textContent='▶ 播放'}
 function start(){
  if(frame!==null)return stop();
  bookmark.setAttribute('aria-pressed','false');
  if(time.value===time.max)time.value=0;
  play.textContent='Ⅱ 暂停';
  let then=performance.now(),n=+time.value;
  const tick=now=>{
   n+=Math.min(125,Math.max(0,now-then))*.06*Number(get('speedmode').value);then=now;
   const next=Math.min(+time.max,Math.floor(n));
   if(+time.value!==next){time.value=next;paint()}
   if(next>=+time.max||!dialog.open)return stop();
   frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);
 }
 function select(k){
  key=k;trial=results[keys.indexOf(k)];
  const metric={brake:'pitch',weave:'roll',left:'vertical'}[part];
  const label={brake:'俯仰角　°',weave:'侧倾角　°',left:'垂向加速度　g'}[part];
  const peaks={brake:p=>[p.pitch,p.dive],weave:p=>[p.roll,p.g],left:p=>[p.bump,p.roll]}[part];
  const cols={brake:['抬头 °','点头 °'],weave:['侧倾 °','横向 g'],left:['垂向 g','侧倾 °']}[part];
  get('metric').textContent=label;
  get('title').textContent=setups[k].name+'　/　'+wet.selectedOptions[0].text+'　/　'+maneuvers[part].name;
  get('apply').textContent='将'+setups[k].name+'悬架与路面应用到驾驶';
  get('legend').innerHTML=keys.map((v,i)=>'<span style="color:'+colors[i]+'">━ '+setups[v].name+'</span>').join('');
  compareLine(get('plot'),results,metric,key);
  table.innerHTML='<div><span>峰值</span><span>'+cols.join('</span><span>')+'</span></div>';
  results.forEach((r,i)=>{
   const b=document.createElement('button');
   b.dataset.setup=r.setup;b.setAttribute('aria-pressed',String(key===r.setup));
   b.innerHTML='<span style="color:'+colors[i]+'">'+setups[r.setup].name+'</span>'+peaks(r.peaks).map(x=>'<span>'+x.toFixed(2)+'</span>').join('');
   b.onclick=()=>select(r.setup);table.append(b);
  });
  get('note').textContent=part==='brake'?'全油门 4.6 秒后急刹。踩下制动时 '+(trial.speed*3.6).toFixed(1)+' km/h，至停稳 '+trial.stop.toFixed(2)+' m。':
   part==='weave'?'以 64.8 km/h 入场，左右连续变向两轮。观察外侧车轮的载荷变化。':
   '以 36 km/h 通过 34 mm 高的左侧凸起，左后轮约晚 0.27 秒压上。';
  paint();
 }
 function replay(){
  trial={frames:recentFrames,setup:'road'};
  time.max=recentFrames.length-1;
  table.innerHTML='<div><span>车身</span><span>峰值</span><span>回看时间</span></div>';
  for(const [signal,name,view] of [['pitch','俯仰','brake'],['roll','侧倾','weave'],['vertical','垂向','left']]){
   const peak=recentFrames.reduce((p,c,i)=>Math.abs(c[signal])>Math.abs(recentFrames[p][signal])?i:p,0);
   const b=document.createElement('button'),v=recentFrames[peak][signal];
   b.dataset.signal=signal;
   b.innerHTML='<span>'+name+'</span><span>'+(signal==='vertical'?(v/9.81).toFixed(3)+' g':deg(v))+'</span><span>'+recentFrames[peak].time.toFixed(2)+' s</span>';
   b.onclick=()=>{
    stop();measure=signal;engine.focus(view);
    for(const row of table.querySelectorAll('button'))row.setAttribute('aria-pressed',String(row===b));
    get('metric').textContent=name+(signal==='vertical'?'　g':'角　°');
    compareLine(get('plot'),[trial],signal,'road');
    time.value=peak;paint();
   };
   table.append(b);
  }
  table.querySelector('[data-signal="'+measure+'"]').click();
  time.value=time.max;paint();
 }
 function run(event,focus=true){
  stop();part=event;const spec=maneuvers[part];
  bookmark.setAttribute('aria-pressed','false');
  for(const b of dialog.querySelectorAll('[data-test]'))b.setAttribute('aria-pressed',String(b.dataset.test===part));
  const recent=part==='recent',lift=part==='lift',braking=part==='stop100',pull=part==='pull';
  wet.hidden=q('.ch-foot').hidden=recent||dctTests.includes(part);
  distance.hidden=get('pedal').hidden=q('.ch-tyres').hidden=q('.ch-film').hidden=!braking;
  get('axis').hidden=!dctTests.includes(part);
  get('initial').hidden=get('forces').hidden=!lift;q('.ch-right .ch-tiles').hidden=lift||pull;
  marks.hidden=seconds.hidden=get('power').hidden=get('source').hidden=!pull;
  q('.ch-conditions').hidden=!pull;
  q('.ch-dyno').hidden=true;
  dialog.classList.remove('ch-reference');
  dialog.classList.toggle('ch-pull',pull);
  dialog.classList.toggle('ch-stop',braking);
  get('units').textContent=lift?'纵向阻力　N':'四轮垂向载荷　kN';
  get('detail').textContent='下排显示悬架行程（正为压缩）和抓地利用率';
  q('.ch-summary b').textContent=recent?'本段峰值':'悬架对照';
  q('.ch-summary small').textContent=recent?'点击跳到对应时刻':'点选一行切换';
  if(pull)return acceleration();
  if(braking)return brakeTest();
  if(lift)return coast();
  if(recent)return replay();
  results=keys.map(k=>runBench(part,k,wet.value==='1'));
  if(focus){engine.focus(event);time.max=spec.duration*60;time.value=Math.round(spec.focus*60)}
  select(key);
 }
 function acceleration(){
  const dyno=get('source').value==='dyno';
  trial=runPowerPull({setup:key,dyno,weather:get('ambient').value});
  get('density').textContent=trial.rho.toFixed(3)+' kg/m³';
  q('.ch-dyno').hidden=!dyno;
  dialog.classList.toggle('ch-reference',dyno);
  engine.focus('brake');time.max=trial.frames.length-1;
  get('title').textContent='2025 款 03　/　'+(dyno?'测功图推演':'干地全油门');
  get('units').textContent='功率分配　kW';
  get('detail').textContent='轮上功率减去风阻和滚阻，剩余功率用于加速。';
  get('metric').textContent='加速过程';
  get('legend').innerHTML='<span style="color:'+colors[2]+'">━ 车速 km/h</span>'+
   '<span style="color:'+colors[1]+'">━ 加速可用 kW</span><span style="color:'+colors[0]+'">━ 风阻 kW</span>';
  q('.ch-summary b').textContent='60 → 160 km/h';
  q('.ch-summary small').textContent='全油门用时';
  const {elapsed,reference}=trial,difference=elapsed-reference;
  table.innerHTML='<section class="ch-times"><div>模型推演<b data-elapsed>'+elapsed.toFixed(2)+' s</b></div>'+
   '<div>同代参考<b data-reference>'+reference.toFixed(2)+' s</b></div>'+
   '<div>相差<b data-delta>'+(Math.abs(difference)<.005?'0.00':(difference>0?'慢 ':'快 ')+Math.abs(difference).toFixed(2))+' s</b></div></section>';
  const splits=trial.record.zero100?'0 → 100　'+trial.marks[100].toFixed(2)+' / '+trial.record.zero100+' s　　0 → 160　'+trial.marks[160].toFixed(2)+' / '+trial.record.zero160+' s':'本组仅有 60 → 160 成绩。气象仅修正风阻。';
  get('note').textContent=dyno?'2023 款测功图，按原厂动力估读。二挡接合后采用轮上功率，未二次扣损耗。':splits+'\n'+
   '前为模拟，后为同代参考。2027 款 '+pullRecords.newer.seconds+' s 单列。';
  powerPlot(get('plot'),get('axis'),seconds,trial);
  for(const b of jumps){
   const k=+b.dataset.kmh,stamp=k?trial.marks[k]:0;
   b.dataset.frame=Math.round(stamp*trial.hz);
   b.title='起步后 '+stamp.toFixed(2)+' s，跳到最近采样帧';
   if(k===120)time.value=b.dataset.frame;
  }
  paint();
 }
 for(const b of jumps)b.onclick=()=>{time.value=b.dataset.frame;time.oninput()};
 const filmButtons=Array.from(dialog.querySelectorAll('[data-film]'));
 const tyreButtons=Array.from(dialog.querySelectorAll('[data-tyre]'));
 let wetRun,tyreFocus;
 function highlightTyre(button){
  // Both marks can fall beyond the stopping point. Only highlight the
  // selected reference even though the two buttons seek to the same frame.
  tyreFocus=button;
  for(const b of tyreButtons)b.setAttribute('aria-pressed',String(b===button));
  const info=get('tyre-info');
  if(!button){info.textContent='点选一行，查看 MC6 模拟车在该湿地距离的余速。';return}
  const c=wetRun.frames[+button.dataset.frame];
  const margin=wetReferences[tyreButtons.indexOf(button)].wet-wetRun.stop;
  info.textContent=margin>=0?'MC6 模拟车提前 '+margin.toFixed(2)+' m 刹停。':
   'MC6 模拟车在 '+c.bodyDistance.toFixed(2)+' m 处余速 '+(c.v*3.6).toFixed(1)+' km/h。';
 }
 for(const b of filmButtons)b.onclick=()=>{
  const film=+b.dataset.film;
  if(film)setFilmPercent(film);
  stop();
  brakeTest(film,true);
 };
 function brakeTest(film=filmPercent(),change=false){
  const {distance:mark,kmh}=brakeReference;
  const focus=change&&tyreFocus;
  for(const b of filmButtons)b.setAttribute('aria-pressed',String(+b.dataset.film===film));
  results=stops.map(({wet,pedal})=>runBrake100({wet,pedal,setup:key,film:wet?film:0}));
  wetRun=results[stops.findIndex(s=>s.id==='wet')];
  highlightTyre(null);
  tyreButtons.forEach((button,i)=>{
   const target=wetReferences[i].wet;
   button.dataset.frame=wetRun.stop<=target?wetRun.frames.findIndex(c=>!c.v):nearestFrame(wetRun,target);
   button.onclick=()=>{
    table.querySelector('[data-stop="wet"]').click();
    time.value=button.dataset.frame;time.oninput();
    highlightTyre(button);
   };
  });
  const {frames}=results[0];
  if(!change){
   engine.focus('brake');time.max=frames.length-1;
   // Open on the first dive. Changing the assumption keeps the time or distance bookmark.
   time.value=frames.reduce((peak,c,i)=>c.v>0&&c.pitch<frames[peak].pitch?i:peak,0);
  }
  distanceScale=Math.ceil(Math.max(mark,...results.map(r=>r.stop))/10)*10;
  strip.style.setProperty('--reference',100*mark/distanceScale+'%');
  get('scale').textContent=distanceScale+' m';
  get('metric').textContent='车速　km/h';
  get('legend').innerHTML=stops.map(s=>'<span style="color:'+s.color+'">━ '+s.name+'</span>').join('');
  q('.ch-summary b').textContent=kmh+' → 0 km/h';
  q('.ch-summary small').textContent='点选工况对照';
  table.innerHTML='<div><span>制动条件</span><span>停车时间</span><span>制动距离</span></div>';
  results.forEach((run,i)=>{
   const {name,id,color}=stops[i];
   const row=document.createElement('button');row.dataset.stop=id;
   row.innerHTML='<span style="color:'+color+'">'+name+'</span><span>'+run.stopTime.toFixed(2)+' s</span><span>'+run.stop.toFixed(2)+' m</span>';
   row.onclick=()=>{
    // Normally compare at the same instant. At the bookmark, compare at
    // the same distance instead, using the closest recorded frame.
    trial=run;
    const end=run.frames.findIndex(c=>!c.v);
    referenceFrame=run.stop<=mark+.05?end:nearestFrame(run,mark);
    if(bookmark.getAttribute('aria-pressed')==='true')time.value=referenceFrame;
    strip.style.setProperty('--trace',color);
    get('title').textContent='2025 款 03　/　'+name+' · '+setups[key].name;
    for(const button of table.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button===row));
    speedPlot(get('plot'),get('axis'),results,i);paint();
   };
   table.append(row);
  });
  get('note').textContent=film?'MC6 薄水膜制动距离增幅同步至驾驶。湿地和半刹为推算，均不含反应距离。':
   '低附着用于模拟积水。行车保留 MC6 薄水膜 +'+filmPercent()+'% 假设。制动距离不含反应距离。';
  if(focus)focus.click();
  else table.querySelector(change?'[data-stop="wet"]':'[data-stop="dry"]').click();
 }
 bookmark.onclick=()=>{
  stop();
  const align=bookmark.getAttribute('aria-pressed')!=='true';
  bookmark.setAttribute('aria-pressed',String(align));
  if(align){time.value=referenceFrame;paint()}
 };
 function coast(){
  const speed=+get('initial').value;
  results=slopes.map(({grade})=>runLiftOff({speed,grade,setup:key}));
  const {target,hz,duration}=results[0];
  engine.focus('brake');time.max=duration*hz;time.value=hz/2;
  get('metric').textContent='车速　km/h';
  get('legend').innerHTML=slopes.map((v,i)=>'<span style="color:'+colors[i]+'">━ '+v.name+'</span>').join('');
  q('.ch-summary b').textContent=speed+' → '+target+' km/h';
  q('.ch-summary small').textContent='点选坡度对照';
  table.innerHTML='<div><span>道路</span><span>用时</span><span>距离</span></div>';
  results.forEach(({crossing},i)=>{
   const row=document.createElement('button');row.dataset.slope=i;
   row.innerHTML='<span style="color:'+colors[i]+'">'+slopes[i].name+'</span>'+
    (crossing?'<span>'+crossing.time.toFixed(2)+' s</span><span>'+Math.round(crossing.distance)+' m</span>':'<span>超过 '+duration+' s</span><span>—</span>');
   row.onclick=()=>{
    slopeIndex=i;trial=results[i];
    for(const button of table.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button===row));
    speedPlot(get('plot'),get('axis'),results,i);paint();
   };
   table.append(row);
  });
  get('note').textContent='干地全油门加速至 '+speed+' km/h 后完全松油。拖动时间轴观察升挡和反拖力变化。圆点标出到达 '+target+' km/h 的时刻。反拖为仿真估计。';
  table.querySelector('[data-slope="'+slopeIndex+'"]').click();
 }
 for(const b of dialog.querySelectorAll('[data-test]'))b.onclick=()=>run(b.dataset.test);
 get('ambient').onchange=get('source').onchange=()=>{
  const target=trial.frames[+time.value].v;
  run('pull');
  time.value=trial.frames.reduce((i,f,j)=>Math.abs(f.v-target)<Math.abs(trial.frames[i].v-target)?j:i,0);
  paint();
 };
 wet.onchange=()=>run(part,false);
 get('initial').onchange=()=>run('lift');
 get('plot').onclick=e=>{
  if(!dctTests.includes(part))return;
  const box=get('plot').getBoundingClientRect();
  time.value=Math.round(time.max*(e.clientX-box.left)/box.width);time.oninput();
 };
 play.onclick=start;time.oninput=()=>{stop();bookmark.setAttribute('aria-pressed','false');paint()};
 get('back').onclick=()=>dialog.close();
 get('apply').onclick=()=>{
  const t=getTrip();t.setup=key;t.terrain=get('terrain').value;
  controls.hidden=!get('display').checked;hud(t.car);dialog.close();
  toast(setups[key].name+'悬架 · '+get('terrain').selectedOptions[0].text+'路面 · T 切换四轮数据');
 };
 function open(instant=false){
  recentFrames=getHistory(getTrip());
  const champion=chassisSpec.id==='2025';
  for(const k of dctTests)q('[data-test="'+k+'"]').hidden=!champion;
  if(dctTests.includes(part)&&!champion)part='brake';
  const recentButton=q('[data-test="recent"]');
  recentButton.disabled=!recentFrames.length;
  recentButton.title=recentFrames.length?'回看刚才的驾驶，快捷键 V':'先驾驶一段再回看';
  if(instant===true&&!recentFrames.length)return toast('请先驾驶一段，再按 V 回看');
  key=getTrip().setup;
  wet.value=getTrip().rainCourse||isWetWeather(document.getElementById('sky').value)?'1':'0';
  get('terrain').value=getTrip().terrain;get('display').checked=!controls.hidden;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  if(instant==='dyno'){instant='pull';get('source').value='dyno'}
  else if(instant==='pull')get('source').value='road';
  engine??=studio(get('studio'),paint);
  const requested=champion&&dctTests.includes(instant);
  run(instant===true?'recent':requested?instant:part==='recent'?'brake':part);
 }
 new ResizeObserver(paint).observe(get('studio'));
 dialog.addEventListener('keydown',e=>{
  if(!e.repeat&&e.key.toLowerCase()==='v'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
   e.preventDefault();e.stopPropagation();dialog.close();
  }
 });
 dialog.addEventListener('close',()=>{
  stop();
  if(['#chassis','#liftoff','#stop100','#pull','#dyno'].includes(location.hash))history.replaceState(null,'','#'+getTrip().expedition);
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 return {open,close:()=>dialog.close(),hud,toggle,modal:()=>dialog.open};
}
