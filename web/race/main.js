import {paints} from '../drive_vehicle.js';
import {createAudio} from '../drive_audio.js';
import {createFFB} from '../drive_ffb.js';
import {sample,LENGTH} from './track.js';
import {Hotlap} from './timing.js';
import {createCar,stepCar} from './driving.js';
import {raceSetup} from './setup.js';
import {normalizeTune} from './tuning.js';
import {normalizeSuspension} from './suspension.js';
import {mountLab} from './lab.js';
import {createControls} from './controls.js';
import {createGMeter} from './gmeter.js';
import {createTyreDisplay} from './tyre-display.js';
import {createRaceView} from './view.js';
import {showAnalysis} from './analysis.js';

const el=id=>document.getElementById(id);
const text=(id,value)=>{if(el(id).textContent!==value)el(id).textContent=value};
const icon=(id,name)=>el(id).querySelector('use').setAttribute('href','#'+name);
const views=['chase','cockpit','hood'];
function time(seconds){
 if(seconds==null)return '--:--.---';
 const ms=Math.round(seconds*1000);
 return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
function preferences(){
 const prefs={paint:6,ghost:true,mode:'chase',quality:1,volume:55,bends:true,chassis:'stock',esp:true,
  lab:false,dynamicTyres:true,tunes:{stock:normalizeTune('stock'),track:normalizeTune('track')},
  wheels:false,abs:true,motion:false,suspensions:{stock:normalizeSuspension('stock'),track:normalizeSuspension('track')}};
 try{
  const o=JSON.parse(localStorage.getItem('roadlab.racing.settings')||'{}');
  if(Number.isInteger(o.paint)&&paints[o.paint])prefs.paint=o.paint;
  if(typeof o.ghost==='boolean')prefs.ghost=o.ghost;
  if(typeof o.bends==='boolean')prefs.bends=o.bends;
  if(o.chassis==='track')prefs.chassis=o.chassis;
  if(o.esp===false)prefs.esp=false;
  prefs.lab=o.lab===true;
  // Keep a pre-existing engineering session on its original PB and tyres.
  prefs.dynamicTyres=typeof o.dynamicTyres==='boolean'?o.dynamicTyres:!prefs.lab;
  prefs.motion=o.motion===true;
  prefs.wheels=o.wheels===true;
  prefs.abs=o.abs!==false;
  for(const kit of ['stock','track']){
   prefs.tunes[kit]=normalizeTune(kit,o.tunes?.[kit]);
   prefs.suspensions[kit]=normalizeSuspension(kit,o.suspensions?.[kit]);
  }
  if(views.includes(o.mode))prefs.mode=o.mode;
  if([1,.75,.55].includes(o.quality))prefs.quality=o.quality;
  if(Number.isInteger(o.volume)&&o.volume>=0&&o.volume<=100)prefs.volume=o.volume;
 }catch{}
 return prefs;
}
function map(){
 const points=[];
 for(let s=0;s<LENGTH;s+=12)points.push(sample(s));
 const mid=k=>[Math.min(...points.map(p=>p[k])),Math.max(...points.map(p=>p[k]))];
 const [a,b]=mid('x'),[c,d]=mid('z'),scale=Math.min(202/(b-a),126/(d-c));
 const xy=p=>[110+(p.x-(a+b)/2)*scale,72+(p.z-(c+d)/2)*scale];
 const route=points.map(p=>xy(p).map(v=>v.toFixed(1)).join(',')).join(' ');
 const [x,y]=xy(points[0]);
 const line='<polygon fill="none" stroke="#f6f6f8" stroke-width="3" stroke-linejoin="round" points="'+route+'"/>';
 el('outline').innerHTML=line+'<circle cx="'+x+'" cy="'+y+'" r="10" fill="#ff442c44"/><circle cx="'+x+'" cy="'+y+'" r="5" stroke="#fff" stroke-width="2" fill="#ff442c"/>';
 el('mini').innerHTML=line+'<circle cx="'+x+'" cy="'+y+'" r="3.4" fill="#121417" stroke="white"/><circle id="marker" r="5.2" fill="#ff442c" stroke="white" stroke-width="2"/>';
 return p=>el('marker').setAttribute('transform','translate('+xy(p).join(' ')+')');
}

export function boot(){
 const prefs=preferences(),timers=new Map(),locate=map();
 const selection=()=>raceSetup({chassis:prefs.chassis,esp:prefs.esp,dynamicTyres:prefs.dynamicTyres,
  suspension:prefs.motion?prefs.suspensions[prefs.chassis]:null,
  wheels:prefs.wheels,abs:prefs.abs,
  tuning:prefs.lab?prefs.tunes[prefs.chassis]:null});
 function selectedTimer(){
  const setup=selection();
  if(!timers.has(setup.id)){
   // Keep only recent engineering sessions in memory. PBs reload by exact setup.
   if(setup.tuning){
    const lab=[...timers.values()].filter(t=>t.setup.tuning&&(t.stored||!t.best));
    if(lab.length>=4)timers.delete(lab[0].setup.id);
   }
   timers.set(setup.id,new Hotlap({length:LENGTH,setup}));
  }
  return timers.get(setup.id);
 }
 const save=()=>{try{localStorage.setItem('roadlab.racing.settings',JSON.stringify(prefs))}catch{}};
 let timer=selectedTimer(),car=createCar(undefined,undefined,timer.setup);
 let lap=1,sim=0,accumulator=0,previous=0,splitUntil=0;
 let screen='home',session=false,bus,startingAudio=false,lastVolume=55,noticeId;
 let startInputDeadline=0;
 const controls=createControls(),view=createRaceView(el('race-canvas'));
 const meter=createGMeter(el('g-meter'));
 const drawTyres=createTyreDisplay(el('tyre-display'));
 const renderLab=mountLab(el('lab'),(enabled,tune,dynamicTyres,motion,rates,wheels=prefs.wheels,abs=prefs.abs)=>{
  prefs.wheels=wheels;prefs.abs=abs;
  prefs.dynamicTyres=dynamicTyres;
  prefs.motion=motion;prefs.suspensions[prefs.chassis]=normalizeSuspension(prefs.chassis,rates);
  prefs.lab=enabled;prefs.tunes[prefs.chassis]=normalizeTune(prefs.chassis,tune);
  showSetup();save();
 });
 function notice(message){
  text('notice',message);el('notice').hidden=false;clearTimeout(noticeId);
  noticeId=setTimeout(()=>{el('notice').hidden=true},3300);
 }
 const ffb=createFFB(controls.wheelState,reason=>{
  el('kill').hidden=true;
  if(reason)notice('力反馈已停止 · '+reason);
 });
 const padButtons=[...document.querySelectorAll('[data-pad]')];
 const padMeters=[...el('pad-meters').children];
 const keyboardTips=el('tips').textContent;
 const neutralHint='松开两个扳机，让左摇杆回中';
 for(const button of padButtons){
  if(button.dataset.pad==='xinput')button.hidden=!controls.wheelState().hasXInput;
  button.onclick=()=>{
   ffb.stop();
   if(!controls.selectPad(button.dataset.pad))notice('手柄选择仅在当前页面生效，浏览器存储不可用');
  };
 }
 function showPad(state){
  const {quickPad,armed,mode,connected,padPreview,hasXInput}=state;
  const live=mode==='pad'&&connected;
  for(const b of padButtons){
   const selected=String(b.dataset.pad===quickPad);
   if(b.getAttribute('aria-pressed')!==selected)b.setAttribute('aria-pressed',selected);
  }
  const status=el('pad-state');
  if(status.dataset.ready!==String(live&&armed))status.dataset.ready=String(live&&armed);
  text('pad-state',live?(armed?'手柄已就绪':neutralHint):
   quickPad==='browser'?'请按一下手柄上的 A 或 × 键':
   quickPad==='xinput'?'等待 XInput 手柄连接':'当前使用'+el('source').textContent);
  text('pad-help',live&&state.padPreset?'左摇杆转向，RT / R2 加速，LT / L2 制动。回到首页后按菜单键发车，行驶中按菜单键暂停，Y / △ 切换视角。':
   live?'使用已保存的外设标定，快捷键以标定为准。':
   quickPad==='xinput'?state.padMessage||'确认手柄处于 XInput 模式，也可以改用浏览器手柄。':
   quickPad==='browser'?'保持游戏窗口在前台，按键后松开。非标准手柄请在下方「外设标定」中手动绑定。':
   (hasXInput?'Xbox 兼容手柄可选「Windows 手柄」。':'')+'选择「浏览器手柄」后按任意手柄键激活。切回「原输入」可恢复已有标定。');
  el('pad-meters').hidden=!live;
  if(!padPreview)return;
  for(const [i,key] of ['steer','gas','brake'].entries()){
   const row=padMeters[i],v=Math.round(padPreview[key]*100),output=row.querySelector('output');
   if(output.value===v+'%')continue;
   output.value=v+'%';
   const bar=row.querySelector('i');
   bar.style.left=i?'0':(50+Math.min(0,v)/2)+'%';
   bar.style.width=(i?v:Math.abs(v)/2)+'%';
  }
 }
 function draw(dt=0){
  if(screen==='home')view.render({paint:prefs.paint,quality:prefs.quality});
  else if(screen==='hud'||screen==='paused')view.render({...prefs,car,time:sim,dt,
   ghost:prefs.ghost?timer.ghost():null});
 }
 function sound(){
  const active=screen==='hud'&&prefs.volume>0;
  if(bus)bus.update(car.dynamics,active,false,undefined,{exterior:prefs.mode==='chase'});
 }
 async function audioStart(){
  if(!prefs.volume||startingAudio)return;
  try{
   startingAudio=true;
   if(!bus)bus=await createAudio();else await bus.resume();
   bus.setVolume(prefs.volume,bus.now());sound();
  }catch{notice('声音暂不可用，仍可继续驾驶')}
  finally{startingAudio=false}
 }
 function changePage(next){
  screen=next;
  document.body.dataset.screen=next;
  for(const name of ['home','analysis','setup','paused','hud'])el(name).hidden=next!==name;
  el('head').hidden=next==='hud'||next==='paused';
  document.querySelectorAll('nav button').forEach(b=>{
   if(b.dataset.go===next)b.setAttribute('aria-current','page');
   else b.removeAttribute('aria-current');
  });
  if(next!=='hud'){
   startInputDeadline=0;
   ffb.stop();controls.reset();sound();
  }
  if(next==='analysis'){
   if(!session)timer=selectedTimer();
   el('analysis').scrollTop=0;showAnalysis(el('analysis'),timer,session);
  }
  if(next==='home'){
   timer=selectedTimer();
   text('garage-label',timer.setup.label);
   text('best',time(timer.best?.time));
  }
  if(next==='setup'){el('setup').scrollTop=0;showSetup()}
  if(next==='paused'){
   const choice=selection();
   text('restart',choice.id===car.setup.id?'重新发车':'重新发车 · '+choice.label);
  }
  text('start-label',session?'继续挑战':'开始挑战');
  document.activeElement?.blur();
  previous=0;
  draw();
 }
 function navigate(target){
  if(target==='home'&&session)target='paused';
  changePage(target);
 }
 function pause(note=''){
  if(screen!=='hud')return;
  text('pause-note',note||('LAP '+lap+'　'+time(timer.elapsed)+'　'+sample(car.s).name));
  changePage('paused');
 }
 function resume(){
  if(!session)return;
  view.reset();changePage('hud');updateHUD();audioStart();
 }
 function start(withForce=false){
  const device=controls.wheelState();
  startInputDeadline=0;
  if(!withForce){ffb.stop();controls.reset()}
  timer=selectedTimer();
  car=createCar(undefined,undefined,timer.setup);timer.reset(car);session=true;
  meter.reset();
  text('kit-name',car.setup.name);
  el('engine-live').hidden=!car.setup.tuning;
  sim=accumulator=splitUntil=0;lap=1;
  el('kill').hidden=!ffb.active;
  resume();
  // First-track shader compilation can outlast the input freshness limit.
  // Only at a non-FFB start, discard all garage data and wait motionless
  // for a fresh native report. During a lap, loss still pauses immediately.
  if(!withForce&&device.armed&&['windows','xinput'].includes(device.source)){
   controls.refreshNative();
   startInputDeadline=performance.now()+1200;
   text('pad-alert',device.mode==='pad'?'正在确认手柄输入…':'正在确认方向盘输入…');
   el('pad-alert').hidden=false;
  }
 }
 function showSetup(){
  // Changes made while paused belong to the next start. Continuing keeps
  // the current car, PB reference, ghost, and elapsed time together.
  const pending=session&&car.setup.id!==selection().id;
  renderLab(prefs.chassis,prefs.lab,prefs.tunes[prefs.chassis],prefs.dynamicTyres,
   prefs.motion,prefs.suspensions[prefs.chassis],prefs.wheels,prefs.abs);
  for(const radio of document.querySelectorAll('[name=chassis]'))radio.checked=radio.value===prefs.chassis;
  el('esp').setAttribute('aria-pressed',String(prefs.esp));
  text('esp-value',prefs.esp?'ESP ON':'ESP OFF');
  text('esp-info',prefs.lab&&prefs.wheels?
   (prefs.esp?'包含前轮打滑时的牵引控制。ABS 可单独开关。':'已关闭稳定与牵引控制。ABS 仍按下方设置工作。'):
   (prefs.esp?'失稳时自动减扭或单轮制动':'关闭减扭和单轮制动，保留脚刹'));
  el('setup-info').classList.toggle('pending',pending);
  text('setup-info',pending?'当前仍为'+car.setup.label+'。返回后选择「重新发车」应用新设置，继续驾驶会保留本圈配置。':
   prefs.lab?'上方为底盘基准值。工程调校按整套参数单独记录最佳圈和幽灵车。':
   '保留原厂动力。标注值为干地纯侧向模拟极限。每种底盘与 ESP 组合单独记录最佳圈和幽灵车。');
 }
 function cycle(){
  prefs.mode=views[(views.indexOf(prefs.mode)+1)%views.length];
  view.reset();el('camera-mode').value=prefs.mode;save();
 }
 function ghost(toggle){
  if(toggle)prefs.ghost=!prefs.ghost;
  el('ghost').setAttribute('aria-pressed',String(prefs.ghost));save();
  if(toggle)notice(!prefs.ghost?'幽灵车已关闭':timer.best?'已启用个人最佳圈幽灵车':'幽灵车已开启，完成有效圈后生成');
 }
 function volume(v){
  prefs.volume=v;if(v)lastVolume=v;
  el('volume').value=v;icon('sound',v?'speaker':'mute');
  bus?.setVolume(v,bus.now());sound();save();
 }
 function paint(index){
  prefs.paint=index;text('paint-name',paints[index][0]);
  for(const b of el('paints').children)b.setAttribute('aria-pressed',String(+b.value===index));
  draw();save();
 }
 function updateHUD(){
  const p=sample(car.s),delta=timer.delta();
  el('hud').classList.toggle('cockpit',prefs.mode==='cockpit');
  const alert=el('bend');
  alert.hidden=true;
  if(prefs.bends&&timer.active){
   // Look for the next sustained bend. No steering or brake intervention.
   const from=Math.ceil(car.s/5)*5;
   for(let s=from;s<car.s+Math.min(220,car.speed*5+35);s+=5){
    const turn=sample(s).curvature;
    if(Math.abs(turn)<.009||turn*sample(s+10).curvature<.00006)continue;
    const gap=Math.ceil((s-car.s)/5)*5;
    alert.hidden=false;
    alert.classList.toggle('left',turn>0);
    alert.classList.toggle('tight',Math.abs(sample(s+12).curvature)>.018);
    text('bend-name',(turn>0?'左弯':'右弯')+(gap>5?'　'+gap+' m':''));
    break;
   }
  }
  text('lap','LAP '+String(lap).padStart(2,'0'));
  text('clock',time(timer.elapsed));text('pb','PB　'+time(timer.best?.time));
  text('delta',delta==null?'Δ --.---':(delta>0?'+':'')+delta.toFixed(3));
  el('delta').style.color=delta==null?'':delta<=0?'#6ef3ae':'#ff785c';
  text('validity',timer.invalid?'无效 · '+timer.invalid:timer.active?'计时中　S'+(timer.splits.length+1):'等待过线');
  el('validity').style.color=timer.invalid?'#ff846c':'';
  el('clock').style.color=timer.invalid?'#ffd0c9':'';
  if(sim>=splitUntil)text('split','');
  document.querySelectorAll('.sector i').forEach((node,i)=>{
   node.className=i<timer.splits.length?'done':i===timer.splits.length?'now':'';
  });
  text('section',p.name);text('location',Math.round(p.y)+' m　'+(p.grade>0?'+':'')+(p.grade*100).toFixed(1)+'%');
  text('progress',timer.active?(timer.distance/1000).toFixed(2)+' / 20.83 km':'T13　'+Math.ceil(-car.s)+' m');
  meter.draw();
  locate(p);
  text('gear',String(car.gear));text('kmh',String(Math.round(car.speed*3.6)));
  const rpm=document.querySelector('.rpm i');
  rpm.style.transform='scaleX('+Math.min(1,car.rpm/6500)+')';
  rpm.style.background=car.rpm>5300?'#ff452b':'';
  el('gas').style.transform='scaleX('+car.throttle+')';
  el('brake').style.transform='scaleX('+car.brake+')';
  const d=car.dynamics,angle=d.steer*180/Math.PI;
  drawTyres(d.tyres);
  el('abs-live').hidden=!d.wheels;
  if(d.wheels){
   const w=d.wheels;
   const locked=d.v>2.2&&w.slip.some(s=>s<=-.95);
   const active=w.release.some(v=>v>.01);
   const spin=d.v>1&&w.slip.some(s=>s>.22);
   text('abs-state',locked?'车轮抱死':active?'ABS 减压':spin?'车轮打滑':w.abs?'ABS ON':'ABS OFF');
   el('abs-live').dataset.state=locked?'lock':active||spin?'active':w.abs?'on':'off';
   for(let i=0;i<4;i++){
    const lamp=el('abs-live').children[i+1];
    const state=locked&&w.slip[i]<=-.95?'lock':w.release[i]>.01?'active':
     spin&&w.slip[i]>.22?'spin':'';
    if(lamp.dataset.state!==state)lamp.dataset.state=state;
   }
  }
  if(d.raceEngine){
   text('boost',d.raceEngine.boostBar.toFixed(2));
   text('charge',String(Math.round(d.raceEngine.chargeC)));
  }
  const sign=angle<=-.005?'左 ':angle>=.005?'右 ':'';
  text('rack',sign+Math.abs(angle).toFixed(Math.abs(angle)<1?2:1)+'°');
  // wheelSlip reports combined contact-patch usage, including pedal demand.
  const limited=Math.abs(d.steer)>.01&&Math.max(d.wheelSlip[0],d.wheelSlip[1])>=.98;
  el('front-limit').classList.toggle('active',limited);
  el('esc').classList.toggle('active',d.escActive);
  el('esc').classList.toggle('off',!d.escEnabled);
  text('esc',!d.escEnabled?'ESP OFF':!d.escActive?'ESP ON':d.escBrake.some(p=>p>.01)?'ESP 制动':'ESP 减扭');
 }
 function tick(input){
  const n=timer.splits.length,dt=1/60;
  const invalid=stepCar(car,dt,input,sample);
  meter.sample(car.dynamics,dt);
  const result=timer.tick(dt,car,invalid);
  sim+=dt;
  if(result){
   lap++;
   notice((result.invalid?'本圈无效 · '+result.invalid:result.pb?'个人最佳':'单圈完成')+'　'+time(result.time)+
    (result.pb&&!timer.stored?'\n无法保存至本机，请导出遥测':''));
   splitUntil=0;
  }else if(timer.splits.length>n){
   splitUntil=sim+5;text('split','S'+(n+1)+'　'+time(timer.splits[n]));
  }
 }
 let previousWheel=false,previousPad=false;
 function frame(now){
  const input=controls.read(),wheel=controls.wheelState();
  if(startInputDeadline){
   previous=0;
   if(!wheel.connected&&performance.now()<startInputDeadline){
    requestAnimationFrame(frame);return;
   }
   startInputDeadline=0;
   el('pad-alert').hidden=true;
   if(!wheel.connected)pause('未收到新的外设读数。请检查设备连接，回中后继续。');
  }
  const dt=previous?(now-previous)/1000:0;previous=now;
  const isPad=wheel.mode==='pad';
  if(previousWheel&&!wheel.connected)pause(previousPad?'手柄已断开。重新连接后请松开扳机，让左摇杆回中。':'外设已断开，反馈已释放。重新连接后请回正并松开踏板。');
  previousWheel=wheel.armed;
  previousPad=isPad;
  if(input.actions.includes('pause')){
   // Start clears the previous controls. Discard the garage sample before
   // the first driving tick, even when RT and Menu were pressed together.
   if(screen==='home'&&wheel.padPreset){start();requestAnimationFrame(frame);return}
   else if(screen==='paused')resume();else pause();
  }
  if(screen==='hud'){
   text('tips',wheel.padPreset?'左摇杆 转向　 RT 油门　 LT 制动　 Y 视角　 Menu 暂停':keyboardTips);
   el('pad-alert').hidden=!isPad||wheel.armed||!wheel.connected&&!wheel.quickPad;
   if(!el('pad-alert').hidden)text('pad-alert',wheel.waitingNeutral?neutralHint:
    wheel.quickPad==='browser'?'请按一下手柄按键激活，或用键盘驾驶':'等待手柄连接，可用键盘驾驶');
   if(input.actions.includes('camera'))cycle();
   if(input.actions.includes('recover')){start();requestAnimationFrame(frame);return}
   if(dt>.55)pause('画面中断，已暂停计时。可在驾驶设置中调低渲染精度。');
   else{
    accumulator+=dt;
    let advanced=false;
    while(accumulator>=1/60){tick(input);accumulator-=1/60;advanced=true}
    if(advanced){ffb.update(car.dynamics);updateHUD();sound()}
    draw(dt);
   }
  }else{
   const source=wheel.armed?(isPad?'手柄':wheel.mode==='t300'?'T300 RS GT':'外设'):
    wheel.waitingNeutral?(isPad?neutralHint:'请回正并松开踏板'):
    wheel.quickPad?'等待手柄':wheel.mode==='t300'?'等待 T300':'键盘';
   if(el('source').textContent!==source){
    text('source',source);el('input').querySelector('span').textContent=wheel.armed?source:isPad&&(wheel.quickPad||wheel.connected)?'手柄待用':'键盘';
    icon('input',isPad&&(wheel.quickPad||wheel.connected)?'gamepad':wheel.armed?'steering':'keyboard');
   }
   if(screen==='setup')showPad(wheel);
   el('ffb-start').disabled=!ffb.ready();
  }
  requestAnimationFrame(frame);
 }
 for(const button of document.querySelectorAll('[data-go]'))button.onclick=()=>navigate(button.dataset.go);
 for(const radio of document.querySelectorAll('[name=chassis]')){
  radio.onchange=()=>{prefs.chassis=radio.value;showSetup();save()};
 }
 el('esp').onclick=()=>{prefs.esp=!prefs.esp;showSetup();save()};
 for(const index of [6,0,1,2,3,4,5]){
  const b=document.createElement('button');
  b.title=paints[index][0];b.setAttribute('aria-label',b.title);b.value=index;
  b.style.backgroundColor='#'+paints[index][1].toString(16).padStart(6,'0');
  b.onclick=()=>paint(index);el('paints').append(b);
 }
 for(const b of document.querySelectorAll('[data-key]')){
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);controls.setKey(b.dataset.key,true)};
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>controls.setKey(b.dataset.key,false);
 }
 el('start').onclick=()=>session?resume():start();
 el('pause').onclick=()=>pause();el('resume').onclick=resume;
 el('restart').onclick=()=>start();el('view').onclick=cycle;
 el('exit').onclick=()=>{session=false;changePage('home')};
 el('ghost').onclick=()=>ghost(true);
 el('input').onclick=()=>navigate('setup');
 el('wheel').onclick=controls.openT300;el('bind').onclick=controls.openWheel;
 el('bends').checked=prefs.bends;
 el('bends').onchange=e=>{prefs.bends=e.target.checked;save()};
 el('camera-mode').value=prefs.mode;el('quality').value=String(prefs.quality).replace(/^0/,'');
 el('camera-mode').onchange=e=>{prefs.mode=e.target.value;save()};
 el('quality').onchange=e=>{prefs.quality=+e.target.value;save()};
 el('volume').oninput=e=>volume(+e.target.value);
 el('sound').onclick=()=>volume(prefs.volume?0:lastVolume);
 el('fullscreen').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{notice('当前窗口不支持全屏，请使用浏览器全屏快捷键')}
 };
 text('ffb-info',ffb.enabled?
  '实验功能，仅支持已校准的 Windows T300 原生 X 轴。标称幅值上限 5%，实机方向和扭矩待验证。回正并松开踏板后启用，F8 或 Esc 立即释放。暂停后需重新授权。':
  '默认关闭。使用 RoadLab-Racing-FFB.cmd 启动后，可在此单独授权。仅支持 Windows 原生 T300。');
 el('ffb-start').hidden=!ffb.enabled;
 el('ffb-start').onclick=async event=>{
  if(!ffb.ready())return;
  if(await ffb.arm(event)){
   if(screen==='setup'&&ffb.ready())start(true);
   else ffb.stop();
  }
 };
 el('kill').onclick=()=>ffb.stop('手动释放');
 window.addEventListener('keydown',e=>{
  if(e.repeat||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||controls.modal())return;
  if(e.code==='Escape'||e.code==='KeyP'){
   if(screen==='hud')pause();
   else if(screen==='paused')resume();
   else if(e.code==='Escape'&&screen!=='home')navigate('home');
  }else if(e.code==='Enter'&&!e.target.closest('button,select,a,input')){
   if(screen==='home')start();
   else if(screen==='paused')resume();
  }else if(screen==='hud'){
   if(e.code==='KeyC')cycle();
   if(e.code==='KeyR')start();
   if(e.code==='KeyG')ghost(true);
   if(e.code==='KeyT'){pause();navigate('analysis')}
  }
 });
 window.addEventListener('resize',()=>draw());
 window.addEventListener('blur',()=>pause());
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
 window.addEventListener('pagehide',()=>{pause();ffb.stop()});
 window.addEventListener('error',()=>{ffb.stop();bus?.update(car.dynamics,false)});
 el('race-canvas').addEventListener('webglcontextlost',e=>{
  e.preventDefault();pause('图形设备已断开。可先导出遥测，再重新加载页面。');
 });
 ghost(false);volume(prefs.volume);paint(prefs.paint);
 changePage('home');el('loading').hidden=true;el('start').disabled=false;
 requestAnimationFrame(frame);
}
