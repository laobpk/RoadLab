// Local simulator controls. Only a saved Windows binding or an open preview
// enables the local read-only input bridge.
import {standard as defaultProfile} from './drive_sim.js';
import {chassisSpec,vehicleSpecs} from './drive_dynamics.js';
import {styleTrial} from './drive_style_bench.js';
import {roadArt} from './drive_style_art.js';
import {METRICS,roads,roadKey,readTags,readModelIds,validModelIds,packTags,splitRows,fitGroup,resolveStyle,allowedTag,scopes,guardStyle} from './drive_styles.js';
export {fit} from './drive_styles.js';
export {styleTrial};
const KEYS=['steer','gas','brake'], NAMES=['方向','油门','制动'], STORE='roadlab.drive.';
const EMPTY={steer:0,gas:0,brake:0};
const bounded=(v,a,b)=>Math.min(b,Math.max(a,v));
const rounded=(v,p=3)=>Number(v.toFixed(p));
const normalize=(v,d)=>bounded((v-d)/(1-d),0,1);
const sourceOf=(pad,kind,id)=>JSON.stringify([pad.key,kind,id]);
const makeControl=(src='',lo=0,hi=1)=>({src,lo,hi,mid:0,dz:.055});
const ACTIONS={toggle:'切换智驾',camera:'切换视角',pause:'暂停 / 继续',recover:'回到车道'};
const PRESETS={pad:'标准手柄',t300:'T300 RS GT',custom:'通用外设'};
const fresh=(mode='custom')=>({
 mode,rotation:mode==='t300'?1080:900,range:mode==='t300'?1080:900,
 gain:1,curve:mode==='pad'?1.45:1,gasCurve:1,brakeCurve:1,actions:{},
 steer:{...makeControl('',-1),dz:mode==='pad'?.08:mode==='t300'?.012:.055},
 gas:makeControl(),brake:makeControl()
});
const FIELDS=['time','x','z','speed','accel','steer','gas','brake','gap','limit','yawRate','turning','collision'];
const SAMPLE_LIMIT=9000;
const readLocal=(k,d)=>{try{return JSON.parse(localStorage.getItem(STORE+k))??d}catch{return d}};
const saveLocal=(k,v)=>{try{localStorage.setItem(STORE+k,JSON.stringify(v));return true}catch{return false}};
function gamepadSlots(native){
 const slots=new Map(),list=[];
 try{
  for(const p of native??navigator.getGamepads?.()??[]){
   if(!p||p.connected===false)continue;
   const id=[p.id,p.mapping,p.axes.length,p.buttons.length].join('/');
   const order=slots.get(id)||0;slots.set(id,order+1);
   list.push({key:id+'/'+order,p});
  }
 }catch{/* Some webviews prohibit Gamepad polling. */}
 return list;
}
function windowsInput(status,unarm,matches,foreground){
 const timeout=180;
 // Current local builds provide a per-server key for read-only snapshots.
 // Retain POST for older servers and module test fixtures.
 const key=document.querySelector('meta[name="roadlab-wheel"]')?.content;
 const transport=key?{method:'GET',headers:{'X-RoadLab-Wheel':key}}:
  {method:'POST',body:'{}',headers:{'Content-Type':'application/json'}};
 let enabled=false,path='/drive/wheel',request,timer,pads=[],stamp=0,misses=0,interest=0,idle=false;
 function clear(message){
  pads=[];stamp=0;unarm();status(message);
 }
 const visible=()=>enabled&&foreground();
 function stop(){
  clearTimeout(timer);request?.abort();request=null;misses=0;idle=false;
  clear('');
 }
 async function poll(){
  if(!visible()||request)return;
  // A visible but suspended drive scene must not keep the HID reader alive.
  if(performance.now()-interest>1000){idle=true;clear('');return}
  const controller=request=new AbortController(),start=performance.now();
  const watchdog=setTimeout(()=>controller.abort(),timeout);
  let retry=650,failure='';
  try{
   const res=await fetch(path,{...transport,mode:'same-origin',credentials:'omit',
    redirect:'error',cache:'no-store',signal:controller.signal});
   if(!res.ok){
    if([403,404,405].includes(res.status))retry=null;
    failure='本机输入请求失败（HTTP '+res.status+'）。服务重启后请刷新页面，再连接外设。';
    throw Error();
   }
   failure='本机服务返回的控制器数据格式不正确。';
   const data=await res.json();
   if(request!==controller||!visible())return;
   if(controller.signal.aborted||performance.now()-start>timeout){
    failure='本机输入响应超过 180 毫秒，正在重连。';
    throw Error();
   }
   if(data.status==='ok'&&Array.isArray(data.pads)&&data.pads.length){
    if(!matches(gamepadSlots(data.pads))){
     clear('未找到已标定的控制器，等待重新连接。');
     // A newly opened HID handle can need a 250 ms heartbeat before
     // the saved wheel appears alongside an unrelated WinMM gamepad.
     retry=++misses%5?100:1600;
     return;
    }
    misses=0;
    if(start-stamp>timeout)unarm();
    pads=data.pads;stamp=start;status(data.message);
    retry=Math.max(0,25-(performance.now()-start));
   }else{
    clear(data.message||'未发现 Windows 游戏控制器。');
    if(data.status==='unsupported')retry=null;
    else if(data.status==='waiting')retry=++misses<=5?25:100;
    else retry=Math.min(3000,650*++misses);
   }
  }catch{
   if(request===controller)clear(controller.signal.aborted?'本机输入响应超过 180 毫秒，正在重连。':
    failure||'浏览器未能连接本机输入服务，正在重试。');
  }finally{
   clearTimeout(watchdog);
   if(request===controller){
    request=null;
    if(visible()&&retry!==null)timer=setTimeout(poll,retry);
   }
  }
 }
 function resume(){
  stop();
  if(visible()){idle=true;status('正在读取本机控制器…')}
 }
 return {
  resume,stop,
  enable(on,url='/drive/wheel'){enabled=on;path=url;resume()},
  read(){
   if(!visible())return [];
   interest=performance.now();
   if(idle){idle=false;poll()}
   if(pads.length&&performance.now()-stamp>timeout)clear('本机数据已过期，等待重新连接。');
   return pads;
  }
 };
}
function raw(pads){
 const values=new Map();
 for(const slot of pads){
  const {axes,buttons}=slot.p;
  for(let i=0;i<axes.length;i++)values.set(sourceOf(slot,'a',i),axes[i]);
  for(let i=0;i<buttons.length;i++)values.set(sourceOf(slot,'b',i),buttons[i].value);
 }
 return values;
}
const standardPad=d=>d.p.mapping==='standard'&&!/T[ -]?300/i.test(d.p.id);
function guess(pads,mode){
 const pad=pads.find(standardPad);
 const c=fresh(mode||(pad?'pad':pads.some(d=>/T[ -]?300/i.test(d.p.id))?'t300':'custom'));
 // Only the W3C standard layout defines the location of the stick and triggers.
 if(!pad||c.mode!=='pad')return c;
 if(pad.p.axes.length)c.steer.src=sourceOf(pad,'a',0);
 if(pad.p.buttons.length>=8){
  c.gas.src=sourceOf(pad,'b',7);c.brake.src=sourceOf(pad,'b',6);
 }
 return c;
}
function valid(cfg){
 if(!cfg||!Object.hasOwn(PRESETS,cfg.mode)||!cfg.actions||
    !Object.keys(ACTIONS).every(k=>!cfg.actions[k]||typeof cfg.actions[k]==='string'))return false;
 if(!['curve','gasCurve','brakeCurve','gain','rotation'].every(k=>Number.isFinite(cfg[k])))return false;
 if(cfg.range!=null&&![900,1080].includes(cfg.range))return false;
 if([cfg.curve,cfg.gasCurve,cfg.brakeCurve].some(x=>x<.6||x>2.4)||cfg.gain<.5||cfg.gain>2.5||cfg.rotation<40||cfg.rotation>1080)return false;
 if(!cfg||!KEYS.every(k=>cfg[k]&&typeof cfg[k].src==='string'&&['lo','mid','hi','dz'].every(n=>Number.isFinite(cfg[k][n]))))return false;
 return KEYS.every(k=>{
  const {lo,hi,mid,dz,src}=cfg[k];
  return !src||(Math.max(Math.abs(lo),Math.abs(hi))<=1.001&&Math.abs(hi-lo)>.08&&dz>=0&&dz<=.4&&
    (k!=='steer'||(Math.min(lo,hi)+.04<mid&&mid<Math.max(lo,hi)-.04)));
 });
}
function check(cfg,values){
 if(!valid(cfg))return '端点过近或中位超出范围，请重新校准。';
 if(!KEYS.some(k=>cfg[k].src))return '请至少绑定一个输入。';
 if(KEYS.some(k=>cfg[k].src&&!Number.isFinite(values.get(cfg[k].src))))return '已绑定设备未连接，请重新绑定或选择「未使用」。';
 const {steer,gas,brake}=cfg;
 if(steer.src&&[gas.src,brake.src].includes(steer.src))return '方向与踏板不能共用一个通道。';
 const keys=Object.keys(ACTIONS).map(a=>cfg.actions[a]).filter(Boolean);
 if(new Set(keys).size!==keys.length||keys.some(src=>KEYS.some(k=>cfg[k].src===src)))return '快捷键重复或与驾驶输入共用，请重新选择。';
 if(gas.src&&gas.src===brake.src){
  if(Math.abs(gas.lo-brake.lo)>.04||(gas.hi-gas.lo)*(brake.hi-brake.lo)>=0)return '共轴时两个踏板应共用松开位置，踩到底的方向相反。';
 }
 return '';
}
const bound=cfg=>!!cfg&&KEYS.some(k=>cfg[k].src);
const t300Binding=cfg=>bound(cfg)&&(cfg.mode==='t300'||/T[ -]?300|044f.*b66e/i.test(cfg.steer.src));
function savedBinding(key){
 let cfg=readLocal(key,null);
 if(cfg&&!cfg.mode)cfg={...fresh(),...cfg};
 if(!valid(cfg))return null;
 if(!bound(cfg))return cfg; // Older builds stored an empty wheel to mean "off".
 const channels=new Map();
 try{
  for(const k of KEYS){
   const src=cfg[k].src;
   if(!src)continue;
   const [device,type,index]=JSON.parse(src);
   if(typeof device!=='string'||!device||!['a','b'].includes(type)||!Number.isInteger(index)||index<0)return null;
   channels.set(src,0);
  }
 }catch{return null}
 return check(cfg,channels)?null:cfg;
}
function response(cfg,v){
 // Preserve previously saved controls which used a 900° reference.
 const span=cfg.mode==='pad'?1:cfg.rotation/(cfg.range??900);
 return Math.sign(v)*bounded(Math.abs(v)*span*cfg.gain,0,1)**cfg.curve;
}
function calibrate(cfg,values,profile){
 const result={...EMPTY};
 for(const k of KEYS){
  const {src,lo,hi,mid,dz}=cfg[k],v=values.get(src);
  if(!src||!Number.isFinite(v))continue;
  if(k==='steer'){
   if(JSON.parse(src)[1]==='b'){result.steer=(hi>lo?1:-1)*normalize(v,dz);continue}
   const right=(v-mid)*(hi-mid)>0;
   const q=(v-mid)/((right?hi:lo)-mid);
   result[k]=(right?1:-1)*(profile?profile.magnitude(q):normalize(q,dz));
  }else result[k]=normalize((v-lo)/(hi-lo),dz)**cfg[k+'Curve'];
 }
 result.steer=response(cfg,result.steer);
 return result;
}

// Manual snapshots ensure another pad or sensor noise cannot auto-commit a binding.
const STEPS=['回正方向并松开所有踏板','向左转到底并保持','向右转到底并保持',
 '回正方向，只把油门踩满','松开油门，只把制动踩满','松开所有踏板并回正方向'];
function moved(before,now,axesOnly){
 const found=[];
 for(const [src,v] of now){
  const delta=Math.abs(v-before.get(src));
  if(delta<.22||!Number.isFinite(delta))continue;
  const axis=JSON.parse(src)[1]==='a';
  if(axis||!axesOnly)found.push({src,delta,axis});
 }
 found.sort((a,b)=>b.delta-a.delta);
 if(!found.length)return {error:'未检测到足够的变化，请保持当前动作后再试。'};
 if(found[1]?.delta>found[0].delta*.8)return {error:'多个通道一起变化，请保持其他控制在中位，或改用手动绑定。'};
 return found[0];
}
function recordStep(wiz,values){
 const {step,base,next}=wiz;
 if(step===0){wiz.base=values;return ''}
 if(step===5){
  for(const key of KEYS){
   const c=next[key];
   if(Math.abs(values.get(c.src)-base.get(c.src))>.06)return '输入没有归零，请回正并松开踏板。若初始位置不同，请重新开始。';
  }
  return check(next,values);
 }
 const hit=moved(base,values,step<3);
 if(hit.error)return hit.error;
 const {src}=hit,v=values.get(src),zero=base.get(src);
 if(step===1){
  next.steer={...next.steer,src,lo:v,mid:zero};
 }else if(step===2){
  if(src!==next.steer.src||(v-zero)*(next.steer.lo-zero)>=0)return '方向盘左右应在同一轴的两侧，请转到右端后再试。';
  next.steer.hi=v;
 }else{
  if(src===next.steer.src)return '请先回正方向。';
  if(step===4&&src===next.gas.src&&(!hit.axis||(v-zero)*(next.gas.hi-zero)>=0))return '共轴踏板需要相反的读数变化，请松开油门再踩制动。';
  const key=step===3?'gas':'brake';
  next[key]={...next[key],src,lo:zero,hi:v};
 }
 return '';
}

// Only the local HID reader supplies this axis contract. A browser, WinMM
// or a device name alone never implies a pedal order.
const t300Hid=p=>p?.id==='Thrustmaster T300RS · HID X Y Rz Slider'&&p.axes.length===4;
// Positive wheel input must correspond to positive physical X travel. The
// Windows reader emits this HID contract only for VID 044f / PID b66e.
function t300Steering(cfg,pads){
 if(cfg.mode!=='t300')return false;
 const wheels=pads.filter(slot=>t300Hid(slot.p));
 const {src,lo,mid,hi}=cfg.steer;
 return wheels.length===1&&wheels[0].p.axisNames?.[0]==='X'&&
  src===sourceOf(wheels[0],'a',0)&&lo<mid&&mid<hi&&Math.abs(mid)<=.05;
}
const T_STEPS=['中位','向左','向右','油门','制动','复核'];
const T_TITLE=['回正方向盘，松开所有踏板','向左转到底，保持片刻','向右转到底，保持片刻',
 '单独踩满油门，保持片刻','单独踩满制动，保持片刻','试转方向盘，分别轻踩两个踏板'];
const t300Preset=slot=>({
 ...fresh('t300'),steer:{...makeControl(sourceOf(slot,'a',0),-1,1),dz:.012},
 gas:makeControl(sourceOf(slot,'a',2),1,-1),brake:makeControl(sourceOf(slot,'a',1),1,-1)
});
const neutral=r=>Math.abs(r.steer)<.04&&r.gas<.03&&r.brake<.03;
function steeringAngle(cfg,values){
 const {src,lo,mid,hi}=cfg.steer,v=values.get(src);
 if(!Number.isFinite(v))return 0;
 const right=(v-mid)*(hi-mid)>0,end=right?hi:lo;
 return (right?1:-1)*bounded((v-mid)/(end-mid)||0,0,1)*cfg.rotation/2;
}
function sampleGuide(t,slot,now){
 const values=new Map();
 slot.p.axes.forEach((n,i)=>values.set(sourceOf(slot,'a',i),n));
 const still=(a,b,delta)=>a&&[...a].every(([src,v])=>Math.abs(v-b.get(src))<delta);
 const wait=message=>{t.start=0;t.progress=0;t.hint=message};
 const hold=(ms,message)=>{
  if(!t.start||!still(t.last,values,.022)||now-t.lastTime>185){
   t.start=now;t.last=values;
  }
  t.lastTime=now;t.progress=Math.min(1,(now-t.start)/ms);t.hint=message;
  return t.progress===1;
 };
 const next=()=>{t.step++;t.returning=false;t.hit=null;wait('等待下一个动作')};
 if([...values.values()].some(v=>!Number.isFinite(v)||Math.abs(v)>1.001))return wait('通道读数异常，请检查连接。');
 if(!t.step){
  if(t.known&&(Math.abs(slot.p.axes[0])>.06||slot.p.axes[1]<.90||slot.p.axes[2]<.90))
   return wait('请保持方向盘居中、松开油门和刹车。读数不符时可用手动绑定。');
  if(hold(600,'保持静止，正在记录方向中位和踏板松开位置。')){
   t.base=values;next();
  }
  return;
 }
 if(t.returning){
  if(!still(t.base,values,.055))return wait('已记录端点。回到起始位置后，自动进入下一步。');
  if(hold(240,'正在确认回位…'))next();
  return;
 }
 const hit=moved(t.base,values,true);
 if(hit.error){
  t.hit=null;
  if(t.known&&t.step===1&&still(t.base,values,.055))
   return wait('也可保持回正，点下方「'+(t.previous?'使用上次标定':'套用 1080° 预设')+'」直接复核。');
  return wait(hit.error.startsWith('多个')?'请一次只操作一项。':'转到端点或踩满，保持约 0.3 秒。');
 }
 const v=values.get(hit.src),zero=t.base.get(hit.src);
 t.hit={...hit,v};
 if([...values].some(([src,x])=>src!==hit.src&&Math.abs(x-t.base.get(src))>.15))
  return wait('多个轴同时变化，请松开其他控制。');
 if(t.step<=2&&Math.abs(zero)>.18)return wait('请只转动方向盘。中位不准时可重新标定。');
 if(Math.abs(v)<.88||hit.delta<.78)return wait('继续到行程终点，保持片刻。');
 if(hold(300,'保持这个位置，正在记录…')){
  const error=recordStep(t,values);
  if(error)return wait(error);
  t.returning=true;wait('已记录端点，请回位。');
 }
}
function validRow(r){
 return Array.isArray(r)&&r.length===FIELDS.length&&r.every((v,i)=>(i===8&&v===null)||(Number.isFinite(v)&&Math.abs(v)<1e9))
  &&r[3]>=0&&r[3]<150&&Math.abs(r[4])<100&&Math.abs(r[5])<=1&&[r[6],r[7]].every(v=>v>=0&&v<=1)
  &&(r[8]===null||r[8]>=0)&&r[9]>0&&[0,1].includes(r[11])&&[0,1].includes(r[12]);
}
const okProfile=p=>p&&METRICS.every(([k,,,a,b])=>Number.isFinite(p[k])&&p[k]>=a&&p[k]<=b);

function compareChart(canvas,trials){
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
 const seconds=Math.ceil(Math.max(...trials.map(t=>t.time))/10)*10;
 const peak=Math.max(80,Math.ceil(Math.max(...trials.flatMap(t=>t.speed))/20)*20);
 const x=s=>52+(w-140)*s/seconds,y=v=>20+(h-60)*(1-v/peak);
 ctx.clearRect(0,0,w,h);ctx.save();ctx.font='22px Segoe UI';ctx.fillStyle='#adbed0';
 for(let v=0;v<=peak;v+=20){
  ctx.fillText(String(v),6,y(v)+7);ctx.fillStyle='#293a49';ctx.fillRect(x(0),y(v),x(seconds)-x(0),2);ctx.fillStyle='#adbed0';
 }
 ctx.fillText('km/h',w-74,26);ctx.textAlign='center';
 for(let i=0;i<=4;i++)ctx.fillText((seconds*i/4)+' s',x(seconds*i/4),h-6);
 for(const i of [1,0]){
  ctx.beginPath();ctx.strokeStyle=i?'#65eac3':'#ffb979';ctx.lineWidth=i?6:4;
  ctx.setLineDash(i?[]:[12,10]);trials[i].speed.forEach((v,j)=>ctx.lineTo(x(j/5),y(v)));ctx.stroke();
 }
 ctx.restore();
}
function dialog(title,tag,content){
 const el=document.createElement('dialog');el.className='road-input';el.setAttribute('aria-label',title);
 el.innerHTML='<div class="ri-title"><div><small>'+tag+'</small><h2>'+title+'</h2></div><button type="button" data-close aria-label="关闭">×</button></div>'+content;
 el.querySelector('[data-close]').onclick=()=>el.close();
 for(const event of ['keydown','keyup','keypress'])el.addEventListener(event,e=>e.stopPropagation());
 document.body.append(el);return el;
}
const wheelUI=`
 <div class="ri-body">
 <div class="ri-sources" role="group" aria-label="输入来源">
  <button data-source="browser" aria-pressed="true">浏览器</button>
  <button data-source="windows" aria-pressed="false">Windows 本机</button>
 </div>
 <div data-win-info hidden>
  <span role="status" data-win-status></span>
  <p>保存后，下次打开会自动连接同一设备。回正方向盘并松开踏板后生效。切到后台时暂停读取，可在外设设置中停用。</p>
 </div>
 <div class="ri-group"><b data-devices>设备</b><span data-mode></span></div>
 <p data-help></p>
 <div class="ri-group ri-presets">
   <label>配置<select data-preset aria-label="外设配置"></select></label>
   <button data-open-t300>T300 快速标定</button>
   <button data-wizard>开始校准向导</button>
 </div>
 <section data-t300 hidden>
  <div class="ri-group ri-t-device"><select data-t-device aria-label="方向盘设备"></select><small>1080°　/　±540°</small></div>
  <div class="ri-t-rail">${T_STEPS.map((s,i)=>'<span><i>'+(i+1)+'</i>'+s+'</span>').join('')}</div>
  <div class="ri-t-stage">
   <strong data-t-title aria-live="polite"></strong>
   <p data-t-hint></p>
   <progress data-t-progress max="1" value="0" aria-label="保持动作"></progress>
  </div>
 </section>
 <div class="ri-wizard" data-guide hidden>
  <div class="ri-group"><small data-number></small><progress value="1" max="6"></progress></div>
  <b data-instruction></b><p data-hint></p>
  <div class="ri-group"><button data-stop-guide>取消向导</button><button class="ri-primary" data-capture>记录此步</button></div>
 </div>
 <div class="ri-monitor">
 <div class="ri-dial">
 <svg viewBox="0 0 100 100" width="78" height="78" aria-hidden="true"><g stroke="currentColor" stroke-width="7" fill="none"><circle cx="50" cy="50" r="44"/><path d="M7 42L50 53 93 42M50 53V93"/></g><path d="M45 2H55V14H45Z" fill="#ffb875"/><circle cx="50" cy="50" r="12" fill="currentColor"/></svg><output data-value="steer">0%</output>
 </div>
 <div class="ri-pedals">${['gas','brake'].map((k,i)=>'<div><span>'+NAMES[i+1]+'</span><meter min="0" max="1" value="0"></meter><output data-value="'+k+'">0%</output></div>').join('')}</div>
 </div>
 <div data-t-tools hidden>
  <div class="ri-tools">
   <button data-t-last hidden>使用上次标定</button>
   <button data-t-preset>套用 1080° 预设</button>
   <button data-t-restart>重新标定</button><button data-t-manual>手动绑定</button>
  </div>
  <p data-t-map></p>
  <details><summary>关掉图马斯特面板后方向盘很重？</summary>
   <p>如果打开面板时手感正常，可先保留面板，回到这里试转。按 Win + R 输入 joy.cpl，选择 T300 属性，在 Test Input 核对 1080° 和独立踏板 Separate。</p>
   <p>偏离中位越多越用力，多半是回中力。转得越快越费力，更像阻尼。这里仅读取输入，标定不会改变电机力度。</p>
  </details>
 </div>
 <div data-config>
  <div class="ri-tuning">
   <div class="ri-line" data-ranges></div>
   <div class="ri-curve"><canvas width="256" height="144" aria-label="转向响应曲线"></canvas><small data-caption></small></div>
  </div>
  <div class="ri-tools"><button data-guess>恢复推荐绑定</button><button data-combine>使用共轴踏板</button><button data-off>停用外设</button></div>
  <div data-rows></div>
  <details class="ri-detail"><summary>按钮快捷键</summary><div data-actions></div><p>可用下方读数找到按钮。保存后每次按下触发一次，不重复触发。</p></details>
  <p>点击端点名称记录当前位置。使用共轴踏板时，先选择油门轴，再点「使用共轴踏板」。转向曲线 1 为线性，数值越大，中位附近越缓。这里只调整模拟输入，不改变驱动设置。</p>
 </div>
 <details class="ri-detail" open><summary>原始通道读数</summary><div data-raw></div></details>
 </div>
 <div class="ri-foot"><span role="status" data-note></span><button class="ri-primary" data-save>保存并启用</button></div>`;
const styleUI=`
 <div class="ri-body">
 <div class="ri-group ri-where"><b data-style-car></b><span data-current></span><div class="ri-weather"><button data-road-wet="0">干地</button><button data-road-wet="1">湿地</button></div></div>
 <div class="ri-roads">${Object.keys(roads).map(key=>'<button data-road="'+key+'"><span class="ri-art">'+roadArt(key)+'</span><span><b>'+roads[key]+'</b><small></small></span></button>').join('')}</div>
 <div class="ri-group ri-source"><b data-selected></b><span data-filter></span></div>
 <div class="ri-fit"><div><b>风格参数</b><b>有效 / 所需</b><b>实测</b><b>建议</b><b>已应用</b></div><div data-metrics></div></div>
 <p data-guard></p>
 <div class="ri-group ri-compare"><div><b data-route></b><p data-preview></p></div><button data-trial>对照试跑</button></div>
 <div class="ri-trace" data-comparison hidden>
  <div><i>默认风格</i>　<span data-line></span>　·　同起点、同路面，独立运行</div>
  <canvas width="1220" height="232" aria-label="两次试跑的车速随时间变化"></canvas>
  <table><thead><tr><th>风格</th><th>用时</th><th>3 秒车速</th><th>峰值减速</th><th>接触</th><th data-last>红灯越线</th></tr></thead><tbody></tbody></table>
 </div>
 <div class="ri-group ri-total"><b data-usage></b><label><input type="checkbox" data-record> 记录手动驾驶</label></div>
 <details class="ri-detail"><summary>记录来源与筛选规则</summary>
 <p data-origin></p>
 <label>回看范围　<select data-history-scope><option value="group">本组样本</option><option value="car">本车型全部</option><option value="adverse">本车 · 大雨与积水</option><option value="legacy">本车 · 缺少路况</option><option value="trial">本车 · 专项试验</option><option value="link">本车 · 连接路段</option><option value="unknown">车型未知</option><option value="all">全部记录</option></select></label>
 <div class="ri-trace"><canvas data-history width="1220" height="130" aria-label="近期手动驾驶曲线"></canvas><div><b data-history-count></b>　<span>车速</span>　<em>方向</em>　<i>刹车</i></div></div>
 <p>手动驾驶按 5 Hz 采样，接触时补记，所有车型和路况合计保留最近 9,000 个。排除超限速、接触及其前后各 10 个采样点。只用同车型、同路段类型、同干湿条件的数据，巡航、跟车、转弯取中位数，加速、制动取第 75 百分位。达到所需数量后，以有效数 ÷（有效数 ＋ 所需数）为权重，从默认值向测量值调整。样本不足的指标保留本组当前值。</p>
 <div data-rules></div>
 <div data-legacy hidden><p></p><button data-copy>复制旧版参数到本组</button></div>
 </details>
 <div class="ri-tools"><button data-export>导出驾驶记录</button><button data-import>载入记录</button><input type="file" accept=".json,application/json" hidden><button data-default>本组恢复默认</button><button data-clear>清空全部记录</button></div>
 </div>
 <div class="ri-foot"><span role="status" data-note></span><button class="ri-primary" data-apply>应用到本组</button></div>`;

export function createInput({steeringProfile,racePad=false}={}){
 // An optional axis response applies equally to the preview and live input.
 // Physical wheel angles, binding endpoints and pedal calibration stay raw.
 const calibrated=(cfg,values)=>calibrate(cfg,values,steeringProfile?.(cfg));
 if(!document.querySelector('link[href$="drive_input.css"],style[data-file="drive_input.css"]')){
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./drive_input.css',import.meta.url);document.head.append(css);
 }
 const wheel=dialog('方向盘与踏板','INPUT　/　外设校准',wheelUI),style=dialog('驾驶风格','DRIVER　/　按车型与路况学习',styleUI);
 style.classList.add('ri-style');
 const w=s=>wheel.querySelector(s),s=q=>style.querySelector(q);
 if(location.protocol==='file:'){
  const native=w('[data-source="windows"]');
  native.disabled=true;native.textContent='本机输入需 RoadLab.cmd';
 }
 const modal=()=>wheel.open||style.open;
 let browserCfg=savedBinding('wheel'),windowsCfg=savedBinding('wheel.winmm');
 let source=readLocal('wheel.source',null);
 if(!['windows','browser','off'].includes(source)){
  // Older saves have no source marker. Prefer an explicit browser wheel
  // over an ambiguous pair, and never resurrect a disabled Windows preset.
  if(browserCfg&&!bound(browserCfg))source='off';
  else if(t300Binding(windowsCfg)&&!t300Binding(browserCfg))source='windows';
  else source='browser';
 }
 if(source==='windows'&&(!bound(windowsCfg)||location.protocol==='file:'))source='off';
 // A racing pad temporarily overrides the user's wheel. Never replace a
 // calibrated HID binding with XInput's per-session player number.
 const hasXInput=racePad&&document.querySelector('meta[name="roadlab-gamepad"]')?.content==='xinput';
 const padChoice=value=>racePad&&value==='xinput'?(hasXInput?'xinput':'browser'):
  racePad&&value==='browser'?'browser':'';
 let quickPad=padChoice(readLocal('wheel.quickPad','')),padSlot='',padPreview=null;
 let active,armed=false,connected=false,mode=null,draft,signature,devices,frame,wizard=null,t300=null;
 const pressed=new Set();
 let steeringHid=false;
 const unarm=()=>{armed=connected=steeringHid=false;padPreview=null;pressed.clear()};
 let usingWindows=false,trial=false,focused=document.hasFocus(),shown=true;
 const foreground=()=>shown&&focused&&document.visibilityState==='visible';
 const wheelState=()=>({source:quickPad||source,mode:quickPad?'pad':source==='off'?null:mode,
  enabled:!!quickPad||source!=='off'&&!!mode,
  ...(racePad?{quickPad,hasXInput,padPreview,padMessage:statusLine.textContent,
   padPreset:connected&&(!!quickPad||!active)&&mode==='pad'}:{}),
  connected,armed,waitingNeutral:connected&&!armed,t300Steering:armed&&steeringHid});
 const statusLine=w('[data-win-status]');
 const native=windowsInput(message=>{if(statusLine.textContent!==message)statusLine.textContent=message},
  unarm,pads=>wheel.open||quickPad==='xinput'||bound(active)&&!check(active,raw(pads)),foreground);
 function syncReader(){
  if(quickPad&&!wheel.open)native.enable(quickPad==='xinput','/drive/gamepad');
  else native.enable(usingWindows);
 }
 function selectPad(value){
  quickPad=padChoice(value);padSlot='';
  if(!wheel.open){mode=bound(active)?active.mode:null;syncReader()}
  return saveLocal('wheel.quickPad',quickPad);
 }
 const gamepads=()=>gamepadSlots(usingWindows?native.read():null);
 const bindingKey=()=>usingWindows?'wheel.winmm':'wheel';
 window.addEventListener('blur',()=>{focused=false;native.stop()});
 window.addEventListener('focus',()=>{if(!focused){focused=true;native.resume()}});
 window.addEventListener('pagehide',()=>{shown=false;native.stop()});
 window.addEventListener('pageshow',()=>{if(!shown){shown=true;focused=document.hasFocus();native.resume()}});
 document.addEventListener('visibilitychange',native.resume);
 for(const event of ['gamepadconnected','gamepaddisconnected'])window.addEventListener(event,()=>{
  if(quickPad!=='xinput')unarm();
 });
 // Opening either dialog and reading while modal disarm the pedals synchronously.
 // A queued close event can arrive after the next neutral reading.
 function read(){
  const out={connected:false,...EMPTY,actions:[]};
  if(modal()||trial||(!quickPad&&source==='off')||!foreground()){unarm();return out}
  let pads=quickPad?gamepadSlots(quickPad==='xinput'?native.read():null):gamepads();
  const presetPad=racePad&&(quickPad||!active);
  if(presetPad){
   // Stay on the same slot when another player connects. Report a lost
   // device before a replacement can arm, even if both arrive in one poll.
   const slot=pads.find(d=>standardPad(d)&&d.p.axes.length&&d.p.buttons.length>=8&&
    (!padSlot||padSlot===d.key));
   if(!slot){padSlot='';unarm();return out}
   padSlot=slot.key;pads=[slot];
  }
  if(!pads.length){unarm();return out}
  const cfg=presetPad?guess(pads,'pad'):active||guess(pads);
  if(presetPad){
   cfg.actions.camera=sourceOf(pads[0],'b',3);
   cfg.actions.pause=sourceOf(pads[0],'b',9);
  }
  const values=raw(pads);
  if(check(cfg,values)){unarm();return out}
  connected=out.connected=true;mode=cfg.mode;
  steeringHid=!quickPad&&source==='windows'&&cfg===active&&t300Steering(cfg,pads);
  const r=calibrated(cfg,values);
  padPreview=cfg.mode==='pad'?r:null;
  for(const [event,src] of Object.entries(cfg.actions)){
   if(!src||!Object.hasOwn(ACTIONS,event))continue;
   const v=values.get(src)??0;
   if(v<.32)pressed.delete(event);
   else if(v>=.6&&!pressed.has(event)){
    if(armed)out.actions.push(event);
    pressed.add(event);
   }
  }
  if(!armed){
   if(neutral(r))armed=true;
   return out;
  }
  return {...out,...r,handwheelDeg:cfg.mode==='t300'?steeringAngle(cfg,values):null};
 }
 function note(txt){
  const el=w('[data-note]');
  if(el.textContent!==txt)el.textContent=txt;
 }
 const preset=w('[data-preset]');
 for(const [mode,label] of Object.entries(PRESETS))preset.add(new Option(label,mode));
 const clone=o=>JSON.parse(JSON.stringify(o));
 function switchSource(on){
  usingWindows=on;trial=on!==(source==='windows');
  active=on?windowsCfg:browserCfg;
  if(!trial)mode=bound(active)?active.mode:null;
  syncReader();
  w('[data-win-info]').hidden=!on;
  for(const b of wheel.querySelectorAll('[data-source]')){
   b.setAttribute('aria-pressed',String((b.dataset.source==='windows')===on));
  }
  if(!wheel.open)return;
  wizard=null;showGuide();signature='';
  devices=gamepads();draft=active?clone(active):guess(devices);
  if(t300){startGuide();return}
  renderBindings();note(trial?'当前为试读，保存后切换来源。关闭将恢复原设置。':'已恢复当前输入来源。');
 }
 switchSource(source==='windows');
 for(const b of wheel.querySelectorAll('[data-source]')){
  b.onclick=()=>{if((b.dataset.source==='windows')!==usingWindows)switchSource(!usingWindows)};
 }
 function showGuide(){
  w('[data-guide]').hidden=!wizard;w('[data-config]').hidden=!!wizard;
  w('[data-save]').disabled=preset.disabled=w('[data-wizard]').disabled=!!wizard;
  if(!wizard)return;
  const {step}=wizard;
  w('[data-number]').textContent=(step+1)+' / 6';
  w('[data-guide] progress').value=step+1;
  w('[data-instruction]').textContent=STEPS[step];
  w('[data-hint]').textContent=step===0?'等硬件自检完成，先分别踩满再松开两个踏板。保持方向回正，记录中位。':'保持动作，点击记录。向导根据本次读数绑定，保存后才生效。';
  w('[data-capture]').textContent=step===5?'检查并完成':'记录此步';
 }
 w('[data-wizard]').onclick=()=>{
  if(!devices.length)return note('请连接设备并按任意键激活。');
  wizard={step:0,next:clone(draft)};showGuide();note('');
 };
 w('[data-stop-guide]').onclick=()=>{wizard=null;showGuide();note('已取消，未更改映射。')};
 w('[data-capture]').onclick=()=>{
  const live=gamepads();
  if(signature!==JSON.stringify(live.map(d=>d.key)))return note('设备已变更，请重新校准。');
  const err=recordStep(wizard,raw(live));
  if(err){w('[data-hint]').textContent=err;return}
  if(++wizard.step===STEPS.length){
   draft=wizard.next;wizard=null;renderBindings();
   note('校准完成。请检查上方实时读数，再保存并启用。');
  }
  showGuide();
 };
 preset.onchange=()=>{
  const prior=readLocal(bindingKey()+'.'+preset.value,null);
  draft=valid(prior)?prior:guess(devices,preset.value);
  renderBindings();note('请确认通道和曲线，再保存并启用。');
 };
 function plot(){
  const c=w('canvas'),ctx=c.getContext('2d');
  ctx.clearRect(0,0,c.width,c.height);ctx.lineWidth=2;
  ctx.strokeStyle='#485d70';ctx.beginPath();ctx.moveTo(5,5);ctx.lineTo(5,139);ctx.lineTo(251,139);
  ctx.moveTo(5,139);ctx.lineTo(251,5);ctx.stroke();
  ctx.lineWidth=4;ctx.strokeStyle='#65eac3';ctx.beginPath();
  const profile=steeringProfile?.(draft);
  const axis=q=>response(draft,profile?profile.magnitude(q):normalize(q,draft.steer.dz));
  for(let i=0;i<=100;i++)ctx.lineTo(5+2.46*i,139-axis(i/100)*134);
  ctx.stroke();
  w('[data-caption]').textContent=profile?.caption??('半程输入 → '+Math.round(axis(.5)*100)+'%');
 }
 function tuning(){
  const block=w('[data-ranges]');block.replaceChildren();
  const ranges=[['gain','转向比例',.5,2.5,.05],['curve','转向曲线',.6,2.4,.05],['gasCurve','油门曲线',.6,2.4,.05],['brakeCurve','制动曲线',.6,2.4,.05]];
  if(draft.mode!=='pad')ranges.unshift(['rotation','驱动总转角',40,1080,10]);
  for(const [key,name,min,max,step] of ranges){
   const label=document.createElement('label');label.textContent=name;
   const field=document.createElement('input'),out=document.createElement('output');
   Object.assign(field,{type:'range',min,max,step,value:draft[key]});field.dataset.tune=key;
   field.setAttribute('aria-label',name);
   field.oninput=()=>{draft[key]=+field.value;out.value=key==='rotation'?field.value+'°':draft[key].toFixed(2);plot()};
   label.append(field,out);block.append(label);field.oninput();
  }
 }
 function renderBindings(){
  const options=[['','未使用']];
  const grid=w('[data-raw]');
  grid.replaceChildren();
  devices.forEach(({p,key},i)=>{
   for(const [type,count,label] of [['a',p.axes.length,'轴'],['b',p.buttons.length,'键']]){
    for(let j=0;j<count;j++){
     const name=(devices.length>1?'D'+(i+1)+' · ':'')+label+' '+j;
     const src=sourceOf({key},type,j);
     options.push([src,name]);
     const span=document.createElement('span');span.textContent=name;
     const value=document.createElement('output');value.dataset.src=src;
     span.append(value);grid.append(span);
    }
   }
  });
  w('[data-devices]').textContent=devices.map(({p},i)=>'D'+(i+1)+' · '+p.id).join('　')||'尚未发现外设';
  preset.value=draft.mode;
  const modeHelp=draft.mode==='pad'?(usingWindows?'本机通道顺序取决于驱动，请手动绑定摇杆和扳机。':'标准映射预设使用左摇杆、右扳机加速和左扳机制动。'):
   (draft.mode==='t300'?'T300 先按基座标识选 PC / PS3 档，在控制面板 Test Input 确认转角。':'')+
   '总转角与驱动设置保持一致。比例 1 时单边 '+((draft.range??900)/2)+'° 打满。';
  w('[data-help]').textContent=(devices.length||usingWindows?'':'连接后按下设备按钮。如浏览器无法识别，可试用 Windows 本机。')+modeHelp+' 保存后请回正方向，松开踏板。';
  w('[data-mode]').textContent=source==='off'&&!trial?'停用':bound(active)?'已保存':'待校准';
  tuning();
  const shortcuts=w('[data-actions]');shortcuts.replaceChildren();
  for(const [name,title] of Object.entries(ACTIONS)){
   const label=document.createElement('label'),sel=document.createElement('select');
   label.textContent=title;sel.dataset.action=name;
   for(const [src,text] of options)if(!src||JSON.parse(src)[1]==='b')sel.add(new Option(text,src));
   const src=draft.actions[name]||'';
   if(src&&!options.some(o=>o[0]===src))sel.add(new Option('已断开',src));
   sel.value=src;sel.onchange=()=>draft.actions[name]=sel.value;label.append(sel);shortcuts.append(label);
  }
  const list=w('[data-rows]');list.replaceChildren();
  KEYS.forEach((k,i)=>{
   const c=draft[k],row=document.createElement('div');
   row.className='ri-row';
   row.innerHTML='<label>'+NAMES[i]+'<select></select></label><button data-invert>反向</button><div class="ri-points"></div><label>死区 <output></output><input type="range" min="0" max="35" step="0.1" aria-label="'+NAMES[i]+'死区"></label>';
   const get=q=>row.querySelector(q),sel=get('select');
   sel.dataset.bind=k;
   for(const [src,name] of options)sel.add(new Option(name,src));
   if(!options.some(([src])=>c.src===src))sel.add(new Option('已断开',c.src));
   sel.value=c.src;
   sel.onchange=()=>{
    const source=sel.value,a=source&&JSON.parse(source)[1]==='a';
    draft[k]={...makeControl(source,a?-1:0,1),dz:c.dz};
    if(k==='steer'&&!a)draft[k].mid=.5;
    note('请记录该通道的端点。');renderBindings();
   };
   get('[data-invert]').onclick=()=>{[c.lo,c.hi]=[c.hi,c.lo];renderBindings()};
   const fields=k==='steer'?[['lo','最左'],['mid','回正'],['hi','最右']]:[['lo','松开'],['hi','踩满']];
   for(const [key,label] of fields){
    const b=document.createElement('button');b.innerHTML=label+'<output>'+c[key].toFixed(2)+'</output>';b.disabled=!c.src;
    b.onclick=()=>{
     const v=raw(gamepads()).get(c.src);
     if(!Number.isFinite(v))return note('请先选择可用通道。');
     c[key]=rounded(v,5);
     if(k!=='steer'&&key==='lo'&&draft.brake.src===draft.gas.src)draft.brake.lo=draft.gas.lo=c.lo;
     renderBindings();note('已记录'+NAMES[i]+' · '+label);
    };
    get('.ri-points').append(b);
   }
   const slider=get('input');
   slider.value=c.dz*100;
   slider.oninput=()=>{c.dz=+slider.value/100;get('label:last-child output').value=slider.value+'%';if(k==='steer')plot()};
   slider.oninput();list.append(row);
  });
 }
 const tPanel=w('[data-t300]'),choose=w('[data-t-device]'),save=w('[data-save]');
 const angles=document.createElement('output');angles.dataset.angle='';angles.hidden=true;
 w('.ri-dial').append(angles);
 function tMode(on){
  wheel.classList.toggle('ri-t-mode',on);
  tPanel.hidden=w('[data-t-tools]').hidden=angles.hidden=!on;
  w('.ri-title h2').textContent=on?'T300 RS GT · 方向盘标定':'方向盘与踏板';
  save.disabled=on;
  if(!on){t300=null;showGuide()}
 }
 function startGuide(key,quick=false){
  const slots=devices.filter(d=>d.p.axes.length>=2);
  const named=slots.filter(d=>/T[ -]?300|044f.*b66e/i.test(d.p.id));
  const pick=slots.find(d=>d.key===key)||(named.length===1?named[0]:
   slots.length===1&&slots[0].p.mapping!=='standard'?slots[0]:null);
  choose.replaceChildren();
  if(!pick)choose.add(new Option(slots.length?'选择要标定的方向盘':'等待方向盘连接…',''));
  for(const d of slots)choose.add(new Option(d.p.id,d.key));
  choose.value=pick?.key||'';choose.disabled=(slots.length===1&&!!pick)||!slots.length;
  const known=!!(usingWindows&&pick&&t300Hid(pick.p));
  quick=quick&&known;
  draft=known?t300Preset(pick):fresh('t300');
  if(quick&&Math.abs(pick.p.axes[0])<=.05)draft.steer.mid=pick.p.axes[0];
  const next=fresh('t300');
  if(active?.mode==='t300'){
   const actions=Object.fromEntries(Object.entries(active.actions).filter(([,s])=>s&&raw(devices).has(s)));
   next.actions=draft.actions=actions;
  }
  const sources=pick&&raw([pick]);
  const previous=!!pick&&t300Binding(active)&&
   KEYS.every(k=>sources.has(active[k].src))&&!check(active,sources);
  w('[data-t-last]').hidden=!previous;
  t300={step:quick?5:0,key:pick?.key,next,known,quick,previous,returning:false,progress:0,hint:''};
  w('[data-t-preset]').hidden=!known;w('[data-t-restart]').disabled=!pick;
  save.disabled=true;note('标定期间不会控制车辆。');
  signature=JSON.stringify(devices.map(p=>p.key));
 }
 function enterT300(){
  wizard=null;showGuide();tMode(true);
  if(location.protocol!=='file:'&&!usingWindows&&!t300Binding(browserCfg))switchSource(true);
  devices=gamepads();startGuide();w('.ri-body').scrollTop=0;
 }
 w('[data-open-t300]').onclick=enterT300;
 choose.onchange=()=>startGuide(choose.value);
 w('[data-t-last]').onclick=()=>{
  if(!t300?.previous)return;
  draft=clone(active);
  Object.assign(t300,{step:5,restored:true,quick:false,returning:false,idleSince:0});
  save.disabled=true;
 };
 w('[data-t-preset]').onclick=()=>startGuide(choose.value,true);
 w('[data-t-restart]').onclick=()=>startGuide(choose.value);
 w('[data-t-manual]').onclick=()=>{
  tMode(false);renderBindings();note('请核对轴和端点，保存后生效。');
 };
 function previewGuide(values){
  const t=t300,slot=devices.find(d=>d.key===t.key),now=performance.now();
  const label=(selector,text)=>{
   const el=w(selector);
   if(el.textContent!==text)el.textContent=text;
  };
  if(!slot){
   t.hint=choose.options.length>1?'从上方选择设备，再按提示操作。':
    usingWindows?'请接好 USB。若本机未识别，可切到浏览器并按方向盘按钮。':'请按一次方向盘按钮，允许浏览器识别设备。';
  }else if(t.step<5){
   sampleGuide(t,slot,now);
   if(t.step===5)draft=t.next;
  }
  const finish=t.step===5;
  let preview=finish?draft:{...draft};
  if(!finish&&slot){
   if(t.next.steer.src)preview.steer=t.step===1||t.step===2&&!t.returning?
    {...t.next.steer,hi:2*t.next.steer.mid-t.next.steer.lo}:t.next.steer;
   for(const k of ['gas','brake'])if(t.next[k].src)preview[k]=t.next[k];
  }
  const r=calibrated(preview,values);
  let angle=steeringAngle(preview,values);
  if(t.hit&&!t.returning&&!finish){
   if(t.step<3){
    if(!preview.steer.src){
     angle=-Math.round(Math.min(1,t.hit.delta)*540);
     r.steer=angle/540;
    }
   }else{
    const key=t.step===3?'gas':'brake';
    const zero=t.base.get(t.hit.src);
    if(!preview[key].src)r[key]=Math.min(1,t.hit.delta/(1+Math.abs(zero)));
   }
  }
  if(finish){
   const error=check(draft,values),ready=!error&&neutral(r);
   if(!ready)t.idleSince=0;
   else if(!t.idleSince)t.idleSince=now;
   t.progress=ready?Math.min(1,(now-t.idleSince)/320):0;
   t.hint=error||'方向盘左右应对应 ±540°，踩油门或刹车时仅对应的条形图上升。';
   save.disabled=t.progress<1;
   note(save.disabled?'回正方向盘并松开踏板后可保存。':'已回正，确认响应正确后保存。');
  }
  const title=!slot?'连接 T300 RS GT':t.returning?(t.step<3?'请将方向盘回正':'请松开踏板'):T_TITLE[t.step];
  tPanel.dataset.tStep=t.step;tPanel.dataset.tReturn=String(t.returning);
  label('[data-t-title]',title);label('[data-t-hint]',t.hint);
  w('[data-t-progress]').value=t.progress;
  for(const [i,el] of [...wheel.querySelectorAll('.ri-t-rail span')].entries()){
   el.classList.toggle('ri-current',i===t.step);el.classList.toggle('ri-done',i<t.step);
  }
  const mapping=KEYS.map((k,i)=>{
   const src=preview[k].src;
   return NAMES[i]+' '+(src?'轴 '+JSON.parse(src)[2]:'待识别');
  });
  label('[data-t-map]',(t.restored?'上次标定':t.quick?'独立踏板预设':finish?'已识别':t.known?'独立踏板参考':'当前映射')+'　·　'+mapping.join('　'));
  return {r,angle};
 }
 function monitor(){
  if(!wheel.open)return;
  devices=gamepads();
  const sig=JSON.stringify(devices.map(p=>p.key));
  if(sig!==signature){
   if(wizard){wizard=null;showGuide();note('设备发生变化，请重新开始校准。')}
   if(t300)startGuide(t300.key);
   else{
    if((!signature||signature==='[]')&&!active&&!KEYS.some(k=>draft[k].src))draft=guess(devices);
    signature=sig;renderBindings();
   }
  }
  const values=raw(devices);
  const guided=t300?previewGuide(values):null;
  const r=guided?.r||(valid(draft)?calibrated(draft,values):EMPTY);
  for(const el of wheel.querySelectorAll('[data-src]')){
   const v=values.get(el.dataset.src)||0;el.value=v.toFixed(2);
   el.parentNode.classList.toggle('ri-hot',Math.abs(v)>.12);
  }
  const angle=Math.round(guided?.angle??(draft.mode==='pad'?r.steer*145:steeringAngle(draft,values)));
  w('svg').style.transform='rotate('+angle+'deg)';
  angles.value=(angle>0?'+':'')+angle+'°';
  for(const k of KEYS){
   const el=w('[data-value='+k+']');el.value=Math.round(r[k]*100)+'%';
   if(k!=='steer')el.previousElementSibling.value=r[k];
  }
  frame=requestAnimationFrame(monitor);
 }
 function resetWheel(){
  cancelAnimationFrame(frame);
  tMode(false);
  if(trial)switchSource(source==='windows');
  else if(quickPad)syncReader();
 }
 // A dialog's close event can arrive after a new calibration has started.
 wheel.onclose=()=>{if(!wheel.open)resetWheel()};
 w('[data-guess]').onclick=()=>{draft=guess(devices,draft.mode);renderBindings();note('已恢复该配置的预设，非标准设备请校准后保存。')};
 w('[data-combine]').onclick=()=>{
  const src=draft.gas.src;
  if(!src||JSON.parse(src)[1]!=='a')return note('请先为油门选择一个轴。');
  draft.gas=makeControl(src,0,1);draft.brake=makeControl(src,0,-1);renderBindings();note('松开两个踏板并记录中位，再分别踩满记录。');
 };
 function commit(cfg){
  if(quickPad)selectPad('');
  active=cfg;unarm();trial=false;mode=cfg.mode;
  source=usingWindows?'windows':'browser';
  if(usingWindows)windowsCfg=cfg;else browserCfg=cfg;
  if(KEYS.some(k=>cfg[k].src))saveLocal(bindingKey()+'.'+cfg.mode,cfg);
  const saved=saveLocal(bindingKey(),active)&&saveLocal('wheel.source',source);
  if(!saved)return note('仅当前页面生效，无法写入浏览器存储。');
  wheel.close();
 }
 w('[data-off]').onclick=()=>{
  if(quickPad)selectPad('');
  source='off';switchSource(false);
  if(!saveLocal('wheel.source',source))return note('仅当前页面停用，无法写入浏览器存储。');
  wheel.close();
 };
 save.onclick=()=>{
  const values=raw(gamepads()),msg=check(draft,values);
  if(msg)return note(msg);
  if(t300&&(t300.step!==5||!neutral(calibrated(draft,values))))return note('请回正方向盘并松开踏板。');
  commit(draft);
 };
 function openWheel(){
  if(modal())return;
  resetWheel();
  unarm();wheel.showModal();
  if(quickPad)syncReader();
  draft=active?clone(active):guess(gamepads());signature='';wizard=null;showGuide();note('');monitor();
  w('.ri-body').scrollTop=0;
 }
 function openT300(){if(!modal()){openWheel();enterT300()}}

 let rows=readLocal('rows',[]),record=readLocal('record',true);
 if(!Array.isArray(rows)||!rows.every(validRow))rows=[];
 const meta=readLocal('roadtags',null);
 let tags=readTags(rows,meta),modelIds=readModelIds(rows,meta);
 const unassigned=readLocal('styles.1',{}),legacy=readLocal('profile',null);
 const profiles=Object.fromEntries(Object.keys(vehicleSpecs).map(model=>{
  const saved=readLocal('styles.2.'+model,{}),applied={};
  for(const id of scopes)if(okProfile(saved?.[id]))applied[id]=guardStyle(saved[id],id.endsWith('.wet'));
  return [model,applied];
 }));
 // Garage changes take effect without a page reload. Always resolve the live chassis.
 const activeStyles=()=>profiles[chassisSpec.id];
 const profile=(road='city',wet=false)=>resolveStyle(activeStyles(),road,wet);
 const installed=(road,wet)=>Object.hasOwn(activeStyles(),roadKey(road,wet));
 const currentStyles=()=>Object.fromEntries(scopes.map(k=>[k,activeStyles()[k]?{...activeStyles()[k]}:null]));
 let selected='city',wet=false,here='city',hereWet=false,split;
 const groupId=()=>roadKey(selected,wet);
 const oldProfile=()=>okProfile(unassigned[groupId()])?unassigned[groupId()]:legacy;
 const byModel=()=>splitRows(rows,tags,modelIds,chassisSpec.id);
 const locationName=(road,rain)=>(roads[road]??(road==='trial'?'专项试验':'连接路段'))+' · '+(rain?'湿地':'干地');
 const label=()=>locationName(selected,wet);
 let acc=0,dirty=0,storageOK=true,fitResult,lastModel;
 function flush(){
  if(!dirty)return;
  storageOK=saveLocal('rows',rows)&&saveLocal('roadtags',packTags(rows,tags,modelIds));
  if(storageOK)dirty=0;
 }
 window.addEventListener('pagehide',flush);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){flush();unarm()}});
 function sample(dt,f){
  if(!record||!f.manual||modal()||!Number.isFinite(dt)||dt<=0){acc=0;return}
  const model=chassisSpec.id;
  if(lastModel!==model){lastModel=model;acc=0}
  acc+=Math.min(.2,dt);
  if(acc<.2-1e-7&&!f.collision)return;
  if(f.collision&&acc<.2&&rows.at(-1)?.[12]&&modelIds.at(-1)===model)return;
  acc=0;
  const row=FIELDS.map(k=>k==='turning'||k==='collision'?+!!f[k]:k==='gap'&&!Number.isFinite(f[k])?null:rounded(Number(f[k])));
  if(!validRow(row)||(f.speed<.15&&!f.collision&&f.gas<.05))return;
  rows.push(row);tags.push(allowedTag(f.context)?f.context:'legacy');modelIds.push(model);
  if(rows.length>SAMPLE_LIMIT){rows.shift();tags.shift();modelIds.shift()}
  if(++dirty%30===0)flush();
  return true;
 }
 const status=msg=>s('[data-note]').textContent=msg;
 function graph(group){
  const c=s('[data-history]'),g=c.getContext('2d'),a=group.slice(-300);
  g.clearRect(0,0,c.width,c.height);g.strokeStyle='#334355';g.lineWidth=1;
  for(let y=10;y<130;y+=27.5){g.beginPath();g.moveTo(0,y);g.lineTo(c.width,y);g.stroke()}
  for(const [key,color,fn] of [[3,'#65ebc1',v=>Math.min(1,v/30)],[5,'#93b6ff',v=>(1+v)*.5],[7,'#ffaf75',v=>v]]){
   g.beginPath();g.strokeStyle=color;g.lineWidth=3;
   a.forEach((r,i)=>g.lineTo(i*1220/Math.max(30,a.length-1),120-fn(r[key])*110));g.stroke();
  }
  if(!a.length){g.fillStyle='#b1c1cf';g.font='24px Microsoft YaHei';g.fillText('此范围暂无记录。',28,72)}
 }
 function historyGraph(){
  const scope=s('[data-history-scope]').value;
  const list=scope==='group'?split.groups[groupId()].all:scope==='all'?rows:
   rows.filter((_,i)=>scope==='unknown'?modelIds[i]===null:modelIds[i]===chassisSpec.id&&(scope==='car'||tags[i]===scope));
  s('[data-history-count]').textContent=list.length>300?'最近 300 点 / 共 '+list.length+' 点':'共 '+list.length+' 点';
  graph(list);
 }
 s('[data-history-scope]').onchange=historyGraph;
 let trialId=0;
 style.addEventListener('close',()=>{trialId++});
 const routes={city:'南岸 → 云溪公园 · 标准车流',mountain:'松岚山道 · 1.6 km 连弯 · 无车',highway:'望海大桥 · 1.08 km 跟车 · 固定前车'};
 const example={cruise:.85,headway:2.25,accel:1.8,brake:3.1,corner:.84};
 const testKind=()=>fitResult.ready?'建议':installed(selected,wet)?'已应用':'舒缓示例';
 for(const b of style.querySelectorAll('[data-road]'))b.onclick=()=>{selected=b.dataset.road;update()};
 for(const b of style.querySelectorAll('[data-road-wet]'))b.onclick=()=>{wet=b.dataset.roadWet==='1';update()};
 function update(msg=''){
  trialId++;
  s('[data-comparison]').hidden=true;
  s('[data-record]').checked=record;
  const {groups,skipped}=split,group=groups[groupId()],base=profile(selected,wet);
  const source=installed(here,hereWet)?'个人风格':here==='trial'?'专项参数':'默认风格';
  const model=chassisSpec.id,count=modelIds.filter(id=>id===model).length,unknown=modelIds.filter(id=>id===null).length;
  s('[data-style-car]').textContent='领克 03 · '+model+' 款';
  s('[data-current]').textContent='当前路段　'+locationName(here,hereWet)+'　/　'+source;
  s('[data-usage]').textContent='本车型 '+count.toLocaleString('en-US')+' 点 · 本机共 '+rows.length.toLocaleString('en-US')+' 个样本'+(unknown?' · 车型未知 '+unknown+' 点仅回看':'');
  s('[data-origin]').textContent='换车后分别学习和应用。其他车型 '+(rows.length-count-unknown)+' 点，车型未知 '+unknown+' 点，均不参与本车拟合。本车仅供回看和导出的记录有大雨与积水 '+skipped.adverse+' 点，专项试验 '+skipped.trial+' 点，连接路段 '+skipped.link+' 点，缺少路况 '+skipped.legacy+' 点。';
  s('[data-legacy]').hidden=!okProfile(oldProfile());
  s('[data-legacy] p').textContent='旧版'+(okProfile(unassigned[groupId()])?label():'全局')+'参数没有车型信息，已保留在本机。确认适用后可按当前限制复制到 '+model+' 款的'+label()+'。';
  for(const b of style.querySelectorAll('[data-road]')){
   const key=b.dataset.road;
   b.setAttribute('aria-pressed',String(selected===key));
   b.querySelector('small').textContent=groups[roadKey(key,wet)].all.length+' 点'+(installed(key,wet)?' · 已启用':'');
  }
  for(const b of style.querySelectorAll('[data-road-wet]'))b.setAttribute('aria-pressed',String(wet===(b.dataset.roadWet==='1')));
  s('[data-selected]').textContent=label()+'　/　'+(installed(selected,wet)?'个人风格':'默认风格');
  s('[data-filter]').textContent=group.all.length?'初筛 '+group.usable.length+' 点 · 超速排除 '+group.speeding+' · 接触附近排除 '+group.collision:'等待本组人工驾驶';
  fitResult=fitGroup(group,base,wet);
  s('[data-metrics]').innerHTML=METRICS.map(([k,label,unit],i)=>{
   const m=fitResult.stats[i];
   const fill=Math.min(100,m.n/m.need*100);
   return '<div data-metric="'+k+'"><span>'+label+' <small>'+unit+'</small></span><span>'+m.n+' / '+m.need+'<i style="--fill:'+fill+'%"></i></span><span>'+(m.value==null?'—':m.value.toFixed(2))+'</span><b>'+(m.value==null?'—':fitResult.candidate[k].toFixed(2))+'</b><output>'+base[k].toFixed(2)+'</output></div>';
  }).join('');
  const limited=METRICS.filter(([k])=>fitResult.limited.includes(k)).map(m=>m[1]);
  s('[data-guard]').textContent=(limited.length?'已限制'+limited.join('、')+'。':'')+'巡航目标不超过路段限速，跟车时距至少 1.65 秒。盲区备刹独立于驾驶风格。';
  s('[data-rules]').innerHTML=METRICS.map(([k,label,u,a,b,n,p,rule])=>'<p>'+label+' · '+rule+'，应用范围 '+guardStyle({[k]:a},wet)[k]+' 至 '+guardStyle({[k]:b},wet)[k]+' '+u+'。</p>').join('');
  s('[data-route]').textContent=routes[selected];
  s('[data-preview]').textContent=testKind()==='舒缓示例'?'可试跑默认与舒缓示例。示例仅供对照，不计入你的记录。':'对照默认与'+testKind()+'风格，试跑不会改变当前行程。';
  s('[data-line]').textContent=testKind();
  s('[data-last]').textContent=selected==='highway'?'最小净距':selected==='city'?'红灯越线':'最高车速';
  s('[data-apply]').disabled=!fitResult.ready;
  s('[data-default]').disabled=!installed(selected,wet);
  s('[data-trial]').disabled=false;
  s('[data-trial]').textContent='对照试跑';
  s('[data-clear]').disabled=!rows.length;s('[data-clear]').textContent='清空全部记录';
  s('[data-export]').disabled=!rows.length;
  status(!storageOK?'浏览器存储已满，请先导出记录。':msg||(fitResult.ready?'仅应用到 '+model+' 款的'+label()+'，样本不足的项目保留原值。':'按 F 接管驾驶，换车后单独学习和应用。'));
  historyGraph();
 }
 s('[data-record]').onchange=e=>{record=e.target.checked;saveLocal('record',record);flush();status(record?'已启用手动记录。':'已暂停记录。')};
 function apply(next){
  const applied=activeStyles();
  if(next)applied[groupId()]=guardStyle(next,wet);else delete applied[groupId()];
  update(saveLocal('styles.2.'+chassisSpec.id,applied)?chassisSpec.id+' 款 · '+label()+(next?'已启用个人风格。':'已恢复默认风格。'):'改动仅本次生效。');
 }
 s('[data-apply]').onclick=()=>{if(fitResult.ready)apply(fitResult.candidate)};
 s('[data-copy]').onclick=()=>{if(okProfile(oldProfile()))apply(oldProfile())};
 s('[data-trial]').onclick=async()=>{
  const id=++trialId,canceled=()=>trialId!==id||!style.open;
  const button=s('[data-trial]'),panel=s('[data-comparison]');
  button.disabled=true;panel.hidden=true;
  try{
   const results=[];
   const variant=testKind()==='舒缓示例'?example:fitResult.candidate;
   for(const params of [defaultProfile,variant]){
    button.textContent='试跑中 '+(results.length+1)+'/2';
    const run=await styleTrial(params,canceled,selected,wet);
    if(!run||canceled())return;
    results.push(run);
   }
   const table=panel.querySelector('tbody');table.replaceChildren();
   results.forEach((r,i)=>{
    const row=table.insertRow();
    const last=selected==='city'?r.reds:selected==='mountain'?r.peakSpeed.toFixed(1)+' km/h':r.minimumGap==null?'—':r.minimumGap.toFixed(1)+' m';
    for(const v of [i?testKind():'默认',r.arrived?r.time.toFixed(1)+' s':'超时',r.speed[15].toFixed(1)+' km/h',r.braking.toFixed(2)+' m/s²',r.contacts,last])
     row.insertCell().textContent=v;
   });
   compareChart(panel.querySelector('canvas'),results);
   panel.hidden=false;panel.scrollIntoView({block:'nearest'});
   status(results.every(r=>r.arrived&&!r.contacts&&!r.reds)?label()+'试跑完成，两次均无接触或红灯越线。':'试跑有异常，请查看结果。');
  }catch(e){if(!canceled())status('试跑失败，请重试。')}
  finally{if(!canceled()){button.disabled=false;button.textContent='对照试跑'}}
 };
 s('[data-default]').onclick=()=>apply(null);
 s('[data-clear]').onclick=e=>{
  if(e.target.textContent!=='确认清空'){e.target.textContent='确认清空';status('将清空所有车型的记录，无法恢复。已应用的风格仍保留。');return}
  rows=[];tags=[];modelIds=[];split=byModel();dirty=1;flush();update('已清空驾驶风格样本。');
 };
 s('[data-export]').onclick=()=>{
  const content=JSON.stringify({schema:'roadlab-manual-v1',hz:5,fields:FIELDS,rows,contexts:tags,
   modelIds,selectedModel:chassisSpec.id,selected:groupId(),styles:currentStyles(),applied:profile(selected,wet),fit:fitResult});
  const a=document.createElement('a');a.download='roadlab-manual-'+Date.now()+'.json';
  a.href=URL.createObjectURL(new Blob([content],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 };
 const picker=s('input[type=file]');
 s('[data-import]').onclick=()=>{picker.value='';picker.click()};
 picker.onchange=async()=>{
  const f=picker.files[0];if(!f)return;
  try{
   if(f.size>6e6)throw Error();
   const d=JSON.parse(await f.text());
   if(d.schema!=='roadlab-manual-v1'||d.hz!==5||JSON.stringify(d.fields)!==JSON.stringify(FIELDS)||!Array.isArray(d.rows)||!d.rows.length||d.rows.length>SAMPLE_LIMIT||!d.rows.every(validRow))throw Error();
   if(d.contexts!==undefined&&(!Array.isArray(d.contexts)||d.contexts.length!==d.rows.length||!d.contexts.every(allowedTag)))throw Error();
   if(d.modelIds!==undefined&&!validModelIds(d.rows,d.modelIds))throw Error();
   if(rows.length&&!confirm('载入将替换所有车型的驾驶记录，已应用风格保持不变。是否继续？'))return;
   rows=d.rows;tags=d.contexts??Array(rows.length).fill('legacy');modelIds=d.modelIds??Array(rows.length).fill(null);
   split=byModel();dirty=1;flush();
   update(!d.contexts?'旧记录缺少路况，已保留且未参与拟合。':modelIds.every(id=>id===null)?
    '旧记录缺少车型，已保留且未参与拟合。':'已按路况重新拟合本车数据，已应用风格保持不变。');
  }catch{status('文件无效。请选择本面板导出的 JSON 记录。')}
 };
 function openStyle(road='city',rain=false){
  if(modal())return;
  here=road;hereWet=wet=rain;selected=Object.hasOwn(roads,road)?road:'highway';
  unarm();flush();split=byModel();update();style.showModal();s('.ri-body').scrollTop=0;
 }
 return {openWheel,openT300,openStyle,read,unarm,wheelState,selectPad,refreshNative:native.resume,sample,flushSamples:flush,
  recording:()=>record,profile,installed,currentStyles,modal};
}

