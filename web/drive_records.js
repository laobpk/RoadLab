// Replays can be hundreds of kB and include all manual pedal samples. Keep
// these separate from the small localStorage profile and wheel calibration.
const keep=12;
function database(store){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(store==='merge'?'roadlab.manual.replays':'roadlab.blind.replays',1);
  req.onupgradeneeded=()=>req.result.createObjectStore(store,{keyPath:'id',autoIncrement:true});
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>resolve(req.result);
 });
}
async function transaction(mode,apply,name='merge'){
 const db=await database(name);
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction(name,mode),store=tx.objectStore(name);
   const req=apply(store);
   tx.oncomplete=()=>resolve(req.result);
   tx.onabort=()=>reject(tx.error);
  });
 }finally{db.close()}
}
// One complete, independently replayable blind crossing per chassis.
export const lastBlind=model=>transaction('readonly',s=>s.get(model),'blind');
export const saveBlind=run=>transaction('readwrite',s=>s.put({id:run.config.model,run}),'blind');
export const eraseBlind=model=>transaction('readwrite',s=>s.delete(model),'blind');
export function keepRun(entry){
 return transaction('readwrite',s=>{
  const insert=s.add(entry);
  const keys=s.getAllKeys();
  keys.onsuccess=()=>{for(const id of keys.result.slice(0,-keep))s.delete(id)};
  return insert;
 });
}
export const listRuns=()=>transaction('readonly',s=>s.getAll()).then(rows=>rows.reverse());
export const clearRuns=()=>transaction('readwrite',s=>s.clear());
export function createArchive(onView){
 const d=document.createElement('dialog');
 d.id='mergeArchive';d.setAttribute('aria-label','人工驾驶记录');
 d.innerHTML=`<div class="ml-head"><div><small>ROADLAB　/　并线实验</small><h2>人工驾驶记录</h2></div>
 <button data-back>返回</button></div>
 <p>本机保留最近 12 趟含人工驾驶的完整实验。点一趟回看或导出。</p>
 <div class="mr-body"></div>
 <div class="mr-foot"><small>清除回放会保留驾驶风格和让行偏好。</small><button data-erase>清除回放</button></div>`;
 document.body.append(d);
 const body=d.querySelector('.mr-body'),erase=d.querySelector('[data-erase]');
 let timer,asked=false;
 const reset=()=>{clearTimeout(timer);asked=false;erase.textContent='清除回放'};
 d.querySelector('[data-back]').onclick=()=>d.close();
 d.onclose=()=>{reset();body.replaceChildren()};
 async function show(){
  reset();if(!d.open)d.showModal();
  body.textContent='正在读取…';erase.disabled=true;
  let rows;
  try{rows=await listRuns()}catch{body.textContent='浏览器无法读取本机历史。仍可在本次复盘中导出。';return}
  if(!d.open)return;
  body.textContent=rows.length?'':'还没有回放。开启驾驶记录后，用「我来开」或「人工盲测」跑完 14 秒。';
  erase.disabled=!rows.length;
  for(const row of rows){
   const b=document.createElement('button'),{result}=row,{config:c,manual:m}=result;
   const title=document.createElement('b'),meta=document.createElement('small'),right=document.createElement('span');
   title.textContent=(c.blind?'盲测 · ':'')+result.title+'　'+c.gap+' m';
   meta.textContent=new Date(row.at).toLocaleString('zh-CN',{hour12:false})+'　'+c.model+' 款 · '+(c.wet?'雨天':'干地');
   right.textContent=(result.mode==='mixed'?'接管 ':'人工 ')+(m.samples.length/m.hz).toFixed(1)+' s　›';
   b.append(title,meta,right);b.onclick=()=>{d.close();onView(row)};
   body.append(b);
  }
 }
 erase.onclick=async()=>{
  if(!asked){asked=true;erase.textContent='确认清除全部回放';timer=setTimeout(reset,4200);return}
  reset();erase.disabled=true;
  try{await clearRuns();if(d.open)show()}catch{erase.disabled=false;erase.textContent='未清除，重试'}
 };
 return {show,close:()=>d.close()};
}
