// Shared by RoadLab front ends. This adapter owns no persistent permission.
// A fresh trusted click, focused document and calibrated Windows T300 are required.
export function createFFB(wheelState,onStop){
 const key=document.querySelector('meta[name="roadlab-wheel"]')?.content;
 const enabled=!!key&&document.querySelector('meta[name="roadlab-ffb"]')?.content==='enabled';
 let owner=null;
 function ready(){
  const w=wheelState();
  return enabled&&!document.hidden&&document.hasFocus()&&w.source==='windows'&&
   w.mode==='t300'&&w.connected&&w.armed&&w.t300Steering===true;
 }
 async function post(data){
  const response=await fetch('/drive/ffb',{method:'POST',mode:'same-origin',credentials:'omit',
   cache:'no-store',keepalive:data.op==='stop',headers:{'Content-Type':'application/json',
   'X-RoadLab-Wheel':key},body:JSON.stringify(data),
   signal:AbortSignal.timeout(data.op==='arm'?2200:150)});
  if(!response.ok)throw Error();
  return response.json();
 }
 function stop(reason=''){
  if(!owner)return;
  owner=null;
  post({op:'stop'}).catch(()=>{});
  onStop(reason);
 }
 async function arm(event){
  if(owner||!event?.isTrusted||!navigator.userActivation?.isActive||!ready())return false;
  const token=owner={seq:0,busy:false};
  try{
   const result=await post({op:'arm'});
   if(owner!==token)return false;
   if(!ready()||!result.active||!result.session){
    stop(result.reason||'设备未就绪');return false;
   }
   token.session=result.session;
   token.last=performance.now();
   return true;
  }catch{if(owner===token)stop('无法启动力反馈');return false}
 }
 // Call only on fresh physics results. The native watchdog is independent of JS.
 function update(car){
  const current=owner;
  if(!current?.session)return;
  const now=performance.now();
  if(!ready()||!Number.isFinite(car?.alignTorque)||!Number.isFinite(car?.v)||
     now-current.last>110)return stop('输入或物理帧中断');
  if(current.busy||current.seq&&now-current.last<14)return;
  const nm=current.seq?car.alignTorque*Math.min(1,Math.abs(car.v)/5):0;
  current.last=now;
  current.busy=true;
  post({op:'frame',seq:++current.seq,session:current.session,nm}).then(reply=>{
   if(owner===current&&!reply.active)stop('设备断开或反馈已超时');
  }).catch(()=>{if(owner===current)stop('反馈通信中断')}).finally(()=>{current.busy=false});
 }
 for(const event of ['blur','pagehide','gamepaddisconnected'])window.addEventListener(event,()=>stop());
 document.addEventListener('visibilitychange',()=>stop());
 window.addEventListener('keydown',e=>{if(['Escape','F8'].includes(e.code))stop()},true);
 return {enabled,ready,arm,stop,update,get active(){return !!owner?.session}};
}
