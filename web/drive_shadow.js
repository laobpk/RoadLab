// Songlan ascent only. Time drives the translucent car. Road distance drives
// the optional speed preference and all comparisons at a common location.
import {clamp,wrap} from './drive_net.js';
import {chassisSpec,vehicleSpecs} from './drive_dynamics.js';
import {readModelIds,validModelIds} from './drive_styles.js';

const VERSION='roadlab.shadow.1',STORE='roadlab.shadow.ascent.1';
const COLUMNS=['time','s','r','speed','headingError','steer','pitch','roll','heave','brake'];
const LEGACY=['time','x','z','speed','accel','steer','gas','brake','gap','limit','yawRate','turning','collision'];
const FIRST=60,MIN_LENGTH=40,MAX_ROWS=12000,MAX_TRACKS=6;
// The navigator parks 22 m before the crest. Keep the trial finish reachable.
const finishLimit=road=>road.crest-25;
const round=(x,d=4)=>+x.toFixed(d);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const range=rows=>rows.length?rows.at(-1)[1]-rows[0][1]:0;
const kmh=v=>(3.6*v).toFixed(1);
const meters=s=>s>999?(s/1000).toFixed(2)+' km':Math.round(s)+' m';

// Reject teleports, reversed motion, discontinuities and inconsistent speeds.
// The file format has no actor IDs, controls to execute, URLs or arbitrary labels.
function validStep(road,a,b){
 if(!Array.isArray(b)||b.length!==COLUMNS.length||!b.every(Number.isFinite))return false;
 const [t,s,r,v,delta,steer,pitch,roll,heave,brake]=b;
 if(t<0||s<FIRST-.01||s>finishLimit(road)+.01||r<.4||r>3.35||v<0||v>38.1||
    Math.abs(delta)>.62||Math.abs(steer)>.85||Math.abs(pitch)>.4||Math.abs(roll)>.45||
    Math.abs(heave)>.5||brake<0||brake>1)return false;
 if(!a)return t===0;
 const dt=t-a[0],ds=s-a[1],travel=(a[3]+v)*.5*dt;
 return dt>.04&&dt<.31&&ds>=0&&Math.abs(v-a[3])<=dt*15+.05&&
  Math.abs(Math.hypot(ds,r-a[2])-travel)<.19+.10*travel;
}
function pack(road,rows,legacy,modelId){
 const data={schema:VERSION,route:'songlan-up',crest:round(road.crest,2),fields:COLUMNS,
  legacy,modelId,rows,created:Date.now()};
 return validTrack(road,data)?data:null;
}
export function validTrack(road,data){
 return !!(data&&data.schema===VERSION&&data.route==='songlan-up'&&data.crest===round(road.crest,2)&&
  (data.modelId==null||typeof data.modelId==='string'&&Object.hasOwn(vehicleSpecs,data.modelId))&&
  same(data.fields,COLUMNS)&&Number.isSafeInteger(data.created)&&data.created>0&&data.created<8640000000000000&&
  typeof data.legacy==='boolean'&&Array.isArray(data.rows)&&data.rows.length>=10&&data.rows.length<=MAX_ROWS&&
  data.rows.every((b,i,rows)=>validStep(road,rows[i-1],b))&&range(data.rows)>=MIN_LENGTH&&
  data.rows.some(b=>b[3]>=1));
}

// 1.2 saved no yaw or route metadata. Project positions, split on gaps and
// restarts, and infer heading from neighbours. Never bridge a rejected sample.
export function legacyTrack(road,source,modelIds=source?.modelIds){
 const rows=Array.isArray(source)?source:source?.schema==='roadlab-manual-v1'&&
   source.hz===5&&same(source.fields,LEGACY)?source.rows:null;
 if(!Array.isArray(rows)||rows.length>9000)return null;
 if(modelIds!==undefined&&!validModelIds(rows,modelIds))return null;
 let best=[],chunk=[],origin=0,tainted=false,lastTime=null;
 let model=null,bestModel=null;
 function flush(){
  // Prefer a usable run from this car. Old unlabelled runs remain explicitly importable.
  if(!tainted&&chunk.length>=10&&range(chunk)>=MIN_LENGTH&&
    (model===bestModel?range(chunk)>range(best):model===chassisSpec.id)){
   best=chunk;bestModel=model;
   for(let i=0;i<best.length;i++){
    const a=best[Math.max(0,i-1)],b=best[Math.min(i+1,best.length-1)];
    best[i][4]=round(clamp(Math.atan2(b[2]-a[2],Math.max(.03,b[1]-a[1])),-.6,.6));
   }
  }
  chunk=[];tainted=false;
 }
 for(const [i,r] of rows.entries()){
  const id=modelIds?.[i]??null;
  if(id!==model){flush();model=id}
  if(id!==null&&id!==chassisSpec.id)continue;
  if(!Array.isArray(r)||r.length!==LEGACY.length||
    !r.every((v,i)=>i===8&&v===null||Number.isFinite(v)&&Math.abs(v)<1e9)||
    r[0]<0||Math.abs(r[5])>1||r[9]<=0||![0,1].includes(r[11])||
    ![0,1].includes(r[12])||r[6]<0||r[6]>1||r[7]<0||r[7]>1){flush();continue}
  const [t,x,z,v,acc,,,,,,rate]=r;
  if(t<=lastTime||t-lastTime>.31)flush();
  lastTime=t;
  if(r[12]){tainted=true;continue}
  if(tainted)continue;
  if(z>-515){flush();continue}
  const p=road.project({x,z},chunk.at(-1)?.[1]);
  if(p.dist>3.36||p.s<FIRST-.01||p.s>finishLimit(road)){flush();continue}
  if(!chunk.length)origin=t;
  const row=[t-origin,p.s,p.r,v,0,Math.atan(chassisSpec.wheelbase*rate/Math.max(1,v)),.0055*acc,.009*v*rate,0,r[7]].map(n=>round(n));
  if(!validStep(road,chunk.at(-1),row)){
   flush();row[0]=0;origin=t;
   if(!validStep(road,null,row))continue;
  }
  chunk.push(row);
 }
 flush();
 return pack(road,best,true,bestModel);
}

function interpolate(rows,col,q){
 if(q<=rows[0][col])return rows[0];
 if(q>=rows.at(-1)[col])return rows.at(-1);
 let lo=0,hi=rows.length-1;
 while(hi>lo+1){
  const mid=(lo+hi)>>1;
  if(rows[mid][col]<=q)lo=mid;
  else hi=mid;
 }
 const a=rows[lo],b=rows[hi],alpha=(q-a[col])/(b[col]-a[col]);
 return a.map((v,i)=>v+(b[i]-v)*alpha);
}

// Fit an approximately 2 m speed grid with a triangular kernel, then propagate
// upcoming slowdowns backwards using the recorded driver's braking intensity.
export function fitShadow(road,data){
 if(!validTrack(road,data))return null;
 const rows=data.rows,first=rows[0][1],last=rows.at(-1)[1],duration=rows.at(-1)[0];
 const n=Math.ceil((last-first)/2),ds=(last-first)/n;
 const at=s=>interpolate(rows,1,s);
 const raw=Array.from({length:n+1},(_,i)=>at(first+ds*i)[3]);
 const braking=[];
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i];
  const decel=(a[3]-b[3])/(b[0]-a[0]);
  if(b[9]>.055&&b[3]>2&&decel>.4)braking.push(decel);
 }
 braking.sort((a,b)=>a-b);
 const decel=braking.length>=3?clamp(braking[braking.length>>1],1.4,3):2.2;
 const caps=raw.map((_,i)=>{
  let sum=0;
  for(let j=-2;j<=2;j++)sum+=raw[clamp(i+j,0,n)]*(3-Math.abs(j));
  return clamp(sum/9,3,60/3.6);
 });
 for(let i=n-1;i>=0;i--)caps[i]=Math.min(caps[i],Math.sqrt(caps[i+1]**2+2*decel*ds));
 function teacher(s,speed){
  if(!Number.isFinite(s)||!Number.isFinite(speed)||s<first-.01||s>last)return null;
  const f=clamp((s+1+.45*Math.max(0,speed)-first)/ds,0,n),i=Math.min(n-1,Math.floor(f));
  return caps[i]+(caps[i+1]-caps[i])*(f-i);
 }
 function pose(t){
  const [,s,r,v,delta,steer,pitch,roll,heave]=interpolate(rows,0,t);
  const p=road.at(s,r);
  return {x:p.x,z:p.z,y:p.y,grade:p.grade*Math.cos(delta),yaw:wrap(p.yaw+delta),
   v:t>duration?0:v,steer,pitch,roll,heave,roadS:s,roadR:r};
 }
 return {first,last,duration,at,pose,teacher,raw,caps,decel,brakes:braking.length};
}

export function shadowRecorder(road){
 const rows=[],modelId=chassisSpec.id;
 let origin=null,failed=false;
 function push(t,car,brake=0,collision=false){
  if(failed)return false;
  const s=car.roadS;
  if(collision||!Number.isFinite(s)||s>finishLimit(road)+.01||car.dir!==1||car.gear!==1||
     car.roadR<.4||car.roadR>3.35||!Number.isFinite(car.v)){
   failed=true;return false;
  }
  if(origin===null){
   if(car.v<.1)return true;
   origin=t;
  }
  if(rows.length&&t-origin-rows.at(-1)[0]<.0999)return true;
  const row=[t-origin,s,car.roadR,car.v,wrap(car.yaw-road.at(s).yaw),car.steer,
    car.pitch??0,car.roll??0,car.heave??0,brake].map(x=>round(x));
  if(!validStep(road,rows.at(-1),row)){failed=true;return false}
  rows.push(row);return true;
 }
 return {push,finish:()=>failed?null:pack(road,rows.slice(),false,modelId),get distance(){return range(rows)},
  get seconds(){return rows.at(-1)?.[0]||0},get full(){return rows.length>=MAX_ROWS}};
}

const panel=`
 <div class="sh-heading"><div><small>SONGLAN　/　松岚山道　↑</small><h2>影子对照</h2></div>
 <button data-sh="close">返回驾驶</button></div>
 <div class="sh-guide"><div><b>跑一段自己的山路</b>
 <p>录制和对照都会重开无车流的上山行程。人工开满 40 米即可保存。对照时，影子车按原时间回放。</p></div>
 <button data-sh="record" class="primary">开始录制</button></div>
 <div class="sh-library">
  <div class="sh-tools">
   <select data-sh="list" aria-label="已保存的上山轨迹"></select>
   <button data-sh="export">导出</button><button data-sh="delete">删除</button>
  </div>
  <div class="sh-plot">
   <div class="sh-labels"><span>人工车速</span><span>学习上限</span><span data-sh="actual">智驾实跑</span><small>km/h</small></div>
   <svg viewBox="0 0 640 144" aria-label="按道路里程对齐的速度曲线" role="img" data-sh="chart"></svg>
   <div class="sh-empty" data-sh="empty">录制或导入后，这里会显示速度曲线</div>
  </div>
  <div class="sh-numbers" data-sh="counts"></div>
  <div class="sh-summary" data-sh="summary" hidden></div>
  <div class="sh-apply">
   <div><label><input type="checkbox" data-sh="apply"> 本次采用我的速度</label>
    <p>勾选后学习沿途车速和制动时机，仅降低智驾目标速度。转向、限速和全局风格参数保持原设置。</p></div>
   <button data-sh="play">对照试跑</button>
  </div>
 </div>
 <div class="sh-tail"><button data-sh="legacy">读取本机 1.2 样本</button>
  <button data-sh="import">导入 JSON</button><input data-sh="file" type="file" accept=".json,application/json" hidden>
  <small data-sh="storage"></small></div>
 <p data-sh="note" role="status"></p>`;
const hudMarkup=`
 <div><b data-sh="mode"></b><span data-sh="delta"></span></div>
 <div class="sh-progress"><i data-sh="progress"></i></div>
 <small data-sh="live"></small>
 <button data-sh="stop"></button>`;
const deltaText=t=>Math.abs(t)<.005?'齐平':(t>0?'领先 ':'落后 ')+Math.abs(t).toFixed(2)+' s';

function plot(svg,fit,actual){
 if(!fit){svg.replaceChildren();return}
 const top=Math.ceil(Math.max(60,3.6*Math.max(...fit.raw,...(actual||[])))/20)*20;
 const y=v=>round(117-104*v*3.6/top,2);
 function line(vals,color,dash=''){
  const d=vals.map((v,i)=>(i?'L':'M')+round(42+582*i/(vals.length-1),1)+' '+y(v)).join('');
  return '<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="2.5" stroke-linejoin="round" stroke-dasharray="'+dash+'"/>';
 }
 let svgText='';
 for(const v of [0,.5,1]){
  const h=117-v*104;
  svgText+='<path stroke="#b1d3e330" d="M42 '+h+'H624"/><text x="0" y="'+(h+4)+'">'+Math.round(top*v)+'</text>';
 }
 svgText+='<text x="42" y="139">'+Math.round(fit.first)+' m</text><text text-anchor="end" x="624" y="139">'+Math.round(fit.last)+' m</text>';
 // Only bounded numbers from validated rows and constant colours reach SVG.
 svg.innerHTML=svgText+line(fit.raw,'#77f2d3')+line(fit.caps,'#ffc775','6 4')+(actual?line(actual,'#97b1ff'):'');
}

// Progress and mean errors share a fixed distance grid so a slow corner or a
// stationary car cannot dominate a trial merely by contributing more ticks.
export function shadowTrial(fit,learned,startTime){
 const actual=[],ds=(fit.last-fit.first)/(fit.raw.length-1);
 let err=0,lat=0,previous=null,done=false;
 function measure(car,time){
  const s=car.roadS,t=time-startTime;
  const p=fit.at(s);
  const current={s,v:car.v,r:car.roadR,t};
  const prev=previous??current;
  while(actual.length<fit.raw.length){
   const k=actual.length,u=fit.first+k*ds;
   if(u>s+.0001)break;
   const f=clamp((u-prev.s)/Math.max(.0001,s-prev.s),0,1);
   const v=prev.v+f*(car.v-prev.v);
   actual.push(v);
   err+=Math.abs(v-fit.raw[k]);
   lat+=Math.abs(prev.r+f*(car.roadR-prev.r)-fit.at(u)[2]);
   if(actual.length===fit.raw.length)done=true;
  }
  previous=current;
  const finishTime=done?prev.t+(t-prev.t)*clamp((fit.last-prev.s)/Math.max(.0001,s-prev.s),0,1):t;
  return {done,learned,actual,delta:p[0]-finishTime,lateral:Math.abs(car.roadR-p[2]),
   speedError:err/Math.max(1,actual.length),meanLateral:lat/Math.max(1,actual.length)};
 }
 return {measure};
}

export function createShadow(net,start){
 const road=net.express;
 const dialog=document.createElement('dialog'),hud=document.createElement('section');
 dialog.className='panel sh-dialog';dialog.id='shadowPanel';
 dialog.setAttribute('aria-label','影子对照');dialog.innerHTML=panel;
 hud.className='glass';hud.id='shadowHud';hud.hidden=true;hud.innerHTML=hudMarkup;
 document.body.append(dialog,hud);
 const $=key=>document.querySelector('[data-sh="'+key+'"]');
 let tracks=[],selected=0,session=null,confirming=null,stored=true,previous;
 const results=new Map();
 try{
  previous=localStorage.getItem(STORE);
  const saved=JSON.parse(previous??'[]');
  if(Array.isArray(saved))tracks=saved.filter(d=>validTrack(road,d)).slice(0,MAX_TRACKS);
 }catch{stored=false}
 function persist(){
  try{
   // Avoid replacing clips saved from a different tab while this one was driving.
   if(localStorage.getItem(STORE)!==previous){stored=false;return}
   const next=JSON.stringify(tracks);
   localStorage.setItem(STORE,next);previous=next;stored=true;
  }
  catch{stored=false}
 }
 function status(text){
  $('note').textContent=text;
  $('storage').textContent=tracks.length+' / '+MAX_TRACKS+(stored?'　仅此浏览器':'　未保存，请导出');
 }
 function add(data){
  if(!validTrack(road,data))return '没有检测到连续 40 米的有效上山轨迹。原有记录已保留。';
  const duplicate=tracks.findIndex(t=>(t.modelId??null)===(data.modelId??null)&&same(t.rows,data.rows));
  if(duplicate>=0){selected=duplicate;return '已选中相同的历史轨迹。'}
  if(tracks.length>=MAX_TRACKS)return '已存满 6 段。请先导出并移除一段。';
  // Store only declared fields from an import.
  const clean=pack(road,data.rows,data.legacy,data.modelId??null);clean.created=data.created;
  tracks.unshift(clean);selected=0;persist();
  return (data.legacy?'已提取最长的连续上山段':'已添加上山轨迹')+' · '+meters(range(data.rows))+'。';
 }
 function paint(message=''){
  confirming=null;$('delete').textContent='删除';
  const data=tracks[selected],fit=fitShadow(road,data),result=results.get(data);
  const live=!!session,recording=!!session?.record;
  $('record').textContent=live?recording?'结束并保存':'结束对照':'开始录制';
  $('record').disabled=!live&&tracks.length>=MAX_TRACKS;
  $('list').replaceChildren(...tracks.map((d,i)=>new Option(
   (d.modelId??'车型未知')+' · '+(d.legacy?'驾驶样本':'手动')+' · '+meters(range(d.rows))+' · '+
   new Date(d.created).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}),i)));
  if(!data)$('list').add(new Option('暂无已保存的轨迹','0'));
  $('list').value=String(selected);
  for(const key of ['list','delete','export','play','apply'])$(key).disabled=!fit||live;
  for(const key of ['legacy','import'])$(key).disabled=live||tracks.length>=MAX_TRACKS;
  $('empty').hidden=!!fit;$('actual').hidden=!result;
  $('apply').checked=false;
  const different=data?.modelId!=null&&data.modelId!==chassisSpec.id;
  if(different)$('apply').disabled=true;
  plot($('chart'),fit,result?.last.actual);
  $('counts').replaceChildren();
  if(fit){
   const items=[['覆盖里程',meters(fit.last-fit.first)],['人工用时',fit.duration.toFixed(2)+' s'],
    ['最高时速',kmh(Math.max(...fit.raw))+' km/h'],['制动减速度',fit.brakes>=3?fit.decel.toFixed(2)+' m/s²':'默认 2.2 m/s²']];
   for(const [key,value] of items){
    const el=document.createElement('div'),b=document.createElement('b');
    el.textContent=key;b.textContent=value;el.append(b);$('counts').append(el);
   }
  }
  $('summary').hidden=!result;
  if(result){
   const r=result.last;
   let text=(r.learned?'学习试跑':'基准试跑')+' · 智驾'+deltaText(r.delta)+'　平均横向差 '+r.meanLateral.toFixed(2)+' m　平均速度差 '+kmh(r.speedError)+' km/h';
   if(result.base&&result.learned&&result.base.env===result.learned.env){
    const change=result.base.speedError-result.learned.speedError;
    text+='。与基准相比，采用人工速度后的速度差'+(Math.abs(change)*3.6<.05?'基本不变。':
     (change>0?'减少 ':'增加 ')+kmh(Math.abs(change))+' km/h。');
   }else text+='。以相同天气与风格分别试跑两次，可比较学习前后的速度误差。';
   $('summary').textContent=text;
  }
  status(different?'当前驾驶 '+chassisSpec.id+' 款。这段 '+data.modelId+' 款轨迹仅可基准对照，切回原车型后可学习车速。':
   message||(live?'关闭窗口继续，或在上方结束本次记录与对照。':'录制和试跑均从新行程开始，关闭其他车流。影子车不参与碰撞。'));
 }
 let panelModel;
 function open(message=''){
  if(panelModel!==chassisSpec.id){
   panelModel=chassisSpec.id;results.clear();
   selected=Math.max(0,tracks.findIndex(t=>t.modelId===panelModel));
  }
  paint(typeof message==='string'?message:'');
  if(!dialog.open)dialog.showModal();
 }
 function end(reason='',save=true,show=true){
  if(!session)return;
  const {trip,record}=session;
  if(record&&save)reason=add(record.finish());
  trip.ghost=null;session=null;hud.hidden=true;
  if(show)open(reason);
 }
 function begin(recording){
  const data=tracks[selected],fit=recording?null:fitShadow(road,data);
  if(!recording&&!fit)return;
  const learned=!recording&&!$('apply').disabled&&$('apply').checked;
  dialog.close();
  const trip=start({solo:recording,startS:fit?.first??FIRST,speed:fit?Math.min(60/3.6,fit.raw[0]):0});
  session={trip,route:trip.route,data,fit,learned,started:trip.time,brake:0,updated:-1,
   record:recording?shadowRecorder(road):null,trial:fit?shadowTrial(fit,learned,trip.time):null};
  if(fit){
   trip.ghost=fit.pose(0);session.trial.measure(trip.car,trip.time);
  }
  $('mode').textContent=recording?'● 人工录制':learned?'学习对照':'基准对照';
  $('delta').textContent=recording?'0 / 40 m':'齐平';
  $('progress').style.width='0%';
  $('live').textContent=recording?'踩油门，连续向前行驶':'按人工轨迹的原始时间回放';
  $('stop').textContent=recording?'结束并保存':'结束对照';
  hud.hidden=false;
 }
 $('record').onclick=()=>session?end():begin(true);
 $('play').onclick=()=>begin(false);
 $('stop').onclick=()=>end();
 $('close').onclick=()=>dialog.close();
 $('list').onchange=()=>{selected=Number($('list').value);paint()};
 $('delete').onclick=()=>{
  if(confirming!==tracks[selected]){
   confirming=tracks[selected];$('delete').textContent='确认删除';status('再次点击仅移除当前轨迹，1.2 样本会保留。');return;
  }
  results.delete(tracks[selected]);tracks.splice(selected,1);selected=0;persist();paint('已移除选中的轨迹。');
 };
 $('legacy').onclick=()=>{
  try{
   const rows=JSON.parse(localStorage.getItem('roadlab.drive.rows'));
   const meta=JSON.parse(localStorage.getItem('roadlab.drive.roadtags'));
   const data=Array.isArray(rows)&&legacyTrack(road,rows,readModelIds(rows,meta));
   if(data)paint(add(data));
   else status('未找到当前车型或旧版的有效上山样本。可在原网址「驾驶风格」导出人工样本，再导入 JSON。');
  }
  catch{status('无法读取本机 1.2 样本。')}
 };
 $('export').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(tracks[selected])],{type:'application/json'}));
  a.download='roadlab-songlan-'+tracks[selected].created+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 $('import').onclick=()=>$('file').click();
 $('file').onchange=async()=>{
  const file=$('file').files[0];$('file').value='';
  if(!file)return;
  try{
   if(file.size>2500000)throw Error();
   const d=JSON.parse(await file.text());
   if(session||!dialog.open)return;
   paint(add(d?.schema==='roadlab-manual-v1'?legacyTrack(road,d):d));
  }catch{status('文件不可用。请选择不超过 2.5 MB 的影子轨迹或 1.2 人工样本 JSON。')}
 };
 window.addEventListener('pagehide',()=>{if(session?.record)end('',true,false)});
 function before(trip,ctrl,profile){
  delete ctrl.teacher;
  if(!session||trip!==session.trip)return;
  const a=session,c=trip.car;
  if(a.record&&trip.auto&&!trip.contacts){end();return}
  if(a.route!==trip.route||!!a.record===trip.auto||trip.contacts||c.gear!==1||c.dir!==1){
   end('驾驶状态已改变，本次采样或对照已停止。原有记录已保留。',false);return;
  }
  a.brake=ctrl.brake??0;
  if(a.record)return;
  const env=JSON.stringify([trip.weather,trip.conditions?.film,trip.setup,trip.terrain,profile,!!ctrl.camera,!!ctrl.lanes]);
  if(a.env==null)a.env=env;
  if(a.env!==env)a.changed=true;
  a.cap=a.learned?a.fit.teacher(c.roadS,c.v):null;
  if(a.cap!==null)ctrl.teacher=a.cap;
 }
 function after(trip){
  if(!session||trip!==session.trip)return;
  const a=session,c=trip.car,t=trip.time-a.started;
  const draw=t-a.updated>=.08;
  if(draw)a.updated=t;
  if(a.record){
   if(c.roadS>=finishLimit(road)&&!trip.collision){end();return}
   if(!a.record.push(t,c,a.brake,trip.collision||trip.contacts>0)){
    end('当前样本有接触、越界或位置不连续，未保存。原有记录已保留。',false);return;
   }
   const m=a.record.distance;
   if(draw){
    $('delta').textContent=meters(Math.floor(m))+(m<MIN_LENGTH?' / 40 m':'');
    $('progress').style.width=Math.min(100,m/MIN_LENGTH*100)+'%';
    $('live').textContent=m<MIN_LENGTH?'向前开满 40 米后可保存':a.record.seconds.toFixed(1)+' s　已达标，可继续录制';
    $('stop').textContent=m<MIN_LENGTH?'取消录制':'结束并保存';
   }
   if(a.record.full||trip.arrived)end();
   return;
  }
  if(!trip.auto||trip.collision||trip.contacts||!Number.isFinite(c.roadS)||c.dir!==1){
   end('对照已停止，本次不计入学习效果。',false);return;
  }
  trip.ghost=a.fit.pose(t);
  const r=a.trial.measure(c,trip.time);
  if(draw){
   $('delta').textContent='智驾'+deltaText(r.delta);
   $('progress').style.width=clamp((c.roadS-a.fit.first)/(a.fit.last-a.fit.first)*100,0,100)+'%';
   $('live').textContent='横向差 '+r.lateral.toFixed(2)+' m　速度差 '+kmh(r.speedError)+' km/h';
  }
  if(r.done){
   r.env=a.changed?Symbol():a.env;
   const history=results.get(a.data)??{};
   history[r.learned?'learned':'base']=r;history.last=r;results.set(a.data,history);
   end('对照结束。蓝线是本次智驾实跑记录。可切换速度学习选项再试一次。',false);
  }else if(trip.arrived)end('提前到站，未覆盖完整片段。',false);
 }
 return {open,modal:()=>dialog.open,active:trip=>session?.trip===trip,before,after,reset:()=>end('',true,false)};
}

