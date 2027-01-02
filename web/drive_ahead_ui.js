import {chassisSpec} from './drive_dynamics.js';
import {car,surface} from './drive_pace_ui.js';
import {runAhead,hz,seconds} from './drive_ahead_trial.js';

const scenes={open:'单辆慢车',queue:'两道降速',masked:'远处受挡',rear:'左后快车'};
const notes={
 open:'前方路面可见，左道没有来车。观察前车减速的持续时间怎样影响超车。',
 queue:'两道远车先减速，近车晚 1.5 秒才减速。试试把时间拖到第 1 秒。',
 masked:'车流与「两道降速」完全相同，视野止于前车附近。勾选「显示隐藏车辆」可复盘。',
 rear:'左道快车从后方 66 米处接近。观察它何时驶过，何时留出间隙。'
};
const mint='#62f1ce',gold='#ffcb78',soft='#acc3d4',blue='#8dbbff';
const speed=v=>(v*3.6).toFixed(1);
const pct=x=>(100*x).toFixed(1)+'%';
const stamp=t=>t==null?'—':t.toFixed(2)+' s';
const phase={waiting:'观察左道',signalLeft:'打左灯',left:'向左变道',passing:'超越前车',
 signalRight:'打右灯',right:'回到右道',done:'已回右道',cancel:'取消变道'};

function road(el,f,prev,truth){
 const {w,h,c}=surface(el);
 const k=w/275,x=s=>(s+86)*k,small=w<540;
 const mid=h/2,band=(h-54)*.5,y=r=>mid+(r-4.275)*band/3.65;
 const size=Math.min(44,Math.max(20,11*k));
 function text(value,u,v,color,align='center'){
  c.font='600 '+(small?10:12)+'px "Segoe UI",sans-serif';
  c.fillStyle=color;c.textAlign=align;c.fillText(value,u,v);
 }
 function rule(u,v,p,q,color,a=1){
  c.beginPath();c.moveTo(u,v);c.lineTo(p,q);c.strokeStyle=color;c.lineWidth=a;c.stroke();
 }
 const from=x(-f.coverage.rear),to=x(f.coverage.front);
 c.fillStyle='#1c2e3e';c.fillRect(0,27,w,2*band);
 c.fillStyle='#35d9bc0c';c.fillRect(from,27,to-from,2*band);
 for(let i=0;i<2;i++){
  const a=mid+(i-.5)*band;
  for(let p=-(f.s*k)%(36*k);p<w;p+=36*k){
   rule(p-6,a-5,p,a,'#49627480',1.6);rule(p,a,p-6,a+5,'#49627480',1.6);
  }
 }
 for(const p of [28,h-28])rule(0,p,w,p,'#728b9b',1.4);
 for(let p=-(f.s*k)%(12*k);p<w;p+=12*k)rule(p,mid,p+5*k,mid,'#91a7b7',2);
 for(const [a,b] of [[0,from],[to,w]]){
  if(b<=a)continue;
  c.save();c.beginPath();c.rect(a,27,b-a,2*band);c.clip();
  c.fillStyle='#0a121cbd';c.fillRect(a,27,b-a,2*band);
  for(let p=a;p<b+h;p+=11)rule(p,27,p-h,h-27,'#69879b46');
  c.restore();
  if(b-a>54)text('未观测',(a+b)/2,mid+4,soft);
 }
 rule(to,25,to,h-25,'#75e6d9',1.5);
 text('前视 '+Math.round(f.coverage.front)+' m',to-5,17,mint,'right');
 text(f.coverage.rear?'后视 '+f.coverage.rear+' m':'后视关闭',9,17,soft,'left');
 const lead=f.vehicles[0];
 for(const [i,o] of f.vehicles.entries()){
  if(!o.seen&&!truth)continue;
  const u=x(o.s),v=y(o.r),color=i===0?gold:o.id==='fast'?blue:'#c2d4df';
  if(!o.seen){
   c.strokeStyle='#c7dcf8';c.setLineDash([3,3]);c.beginPath();
   c.roundRect(u-size/2,v-size*.2,size,size*.4,4);c.stroke();c.setLineDash([]);
   continue;
  }
  const slowing=prev&&o.v<prev.vehicles[i].v;
  car(c,u,v,size,color,slowing);
  text(speed(o.v),u,v-size*.21-5,color);
 }
 const u=x(0),v=y(f.r);
 car(c,u,v,size,mint,f.brake>.001);
 if(f.indicator&&Math.floor(f.time*3)%2)rule(u-size*.45,v+f.indicator*size*.19,u-size*.30,v+f.indicator*size*.19,'#ffb125',4);
 text(speed(f.v),u,v-size*.21-5,mint);
 const b=x(lead.s);
 if(lead.seen&&b-u>87&&Math.abs(lead.r-f.r)<2.05&&
   !['left','passing','right'].includes(f.phase)&&f.clear!=null){
  const bottom=h-13;
  rule(u,bottom,b,bottom,'#526b7d');
  for(const p of [u,b])rule(p,bottom-4,p,bottom+4,'#7b9cae');
  c.fillStyle='#0b1925';c.fillRect((u+b)/2-31,bottom-9,62,18);
  text(f.clear.toFixed(1)+' m',(u+b)/2,bottom+4,soft);
 }
}

// All traces use one time and speed scale. The dashed curve is the same
// scripted lead in each run. The current frame is drawn separately.
function trace(el,frames,index,active,span){
 const {w,h,c}=surface(el);
 if(!w)return;
 const x=i=>i/(hz*seconds)*w,y=v=>3+(h-6)*(.08+(30-v)/span);
 c.fillStyle='#233748';c.fillRect(0,h/2,w,1);
 for(const lead of [true,false]){
  c.strokeStyle=lead?gold:active?mint:blue;
  c.setLineDash(lead?[3,3]:[]);c.lineWidth=lead?1:1.8;c.beginPath();
  for(let i=0;i<frames.length;i+=6){
   const f=frames[i];c.lineTo(x(i),y(lead?f.vehicles[0].v:f.v));
  }
  c.stroke();
 }
 c.fillStyle='#ecf7ff';c.fillRect(x(index),0,1,h);
 c.beginPath();c.arc(x(index),y(frames[index].v),2.8,0,Math.PI*2);c.fill();
}

export function createAhead(net,resume){
 const d=document.createElement('dialog');
 d.id='aheadLab';d.className='panel';d.setAttribute('aria-labelledby','ahTitle');
 const kinds=Object.keys(scenes);
 d.innerHTML=`
 <div class="row ah-head"><div><small>ROADLAB　/　高速决策实验</small><h2 id="ahTitle">慢车前面，还有什么？</h2></div>
  <div class="ah-line"><button id="ahPace">高速跟车对照</button><button id="ahClose">返回驾驶　×</button></div></div>
 <div class="ah-line ah-bar">
  <div class="ah-line" id="ahKind">${kinds.map(k=>'<button data-kind="'+k+'">'+scenes[k]+'</button>').join('')}</div>
  <div class="ah-line ah-config">
   <select id="ahMotion" aria-label="车流变化"><option value="sustained">持续减速</option><option value="brief">短暂减速</option><option value="far">近车匀速</option></select>
   <span>初始净距</span><select id="ahGap" aria-label="初始净距"><option value="98">98 m</option><option value="75">75 m</option><option value="55">55 m</option></select>
   <select id="ahWet" aria-label="路面"><option value="dry">干地</option><option value="wet">低附着</option></select>
   <label><input type="checkbox" id="ahRear" checked>后方可见</label>
  </div>
 </div>
 <div id="ahNote"></div>
 <div class="ah-box">
  <div class="ah-line ah-key"><strong>自车</strong><strong>同一辆前车</strong><span>车速 km/h　·　车身放大示意</span>
   <label><input type="checkbox" id="ahTruth">显示隐藏车辆</label></div>
  <canvas id="ahTrack" aria-label="双车道俯视，车头朝右。斜线区不可见，虚线车辆只供复盘"></canvas>
  <div class="ah-read"><div><b id="ahAction"></b><div id="ahReason"></div></div>
   <div><span>自车 km/h</span><b id="ahSpeed"></b></div><div><span>油门</span><b id="ahGas"></b></div><div><span>制动</span><b id="ahBrake"></b></div></div>
  <div class="ah-transport"><button class="primary" id="ahPlay">▶ 播放</button><input type="range" id="ahSeek" min="0" max="${seconds*hz}" aria-label="回放时刻"><b id="ahClock"></b></div>
  <div class="ah-line ah-jumps"><button id="ahStart">从头看</button><button id="ahEarly">1 s · 看远车</button><button id="ahNear">2 s · 前车减速</button>
   <button id="ahLift">首次滑行</button><button id="ahStop">首次制动</button><button id="ahChange">开始左移</button><button id="ahBack">完成回右</button></div>
 </div>
 <div class="ah-line ah-results"><b>同一时刻对照</b><span id="ahProfile"></span></div>
 <table><thead><tr><th>${seconds} 秒全程</th><th class="ah-spark">车速　·　虚线为前车</th><th>首次滑行</th><th class="ah-extra">首次制动</th><th>制动峰值<span class="ah-extra"> / 时长</span></th><th>开始左移</th><th class="ah-extra" title="仍占用车道的最低模拟急停余量">最低余量</th><th>前进</th></tr></thead><tbody id="ahStats"></tbody></table>
 <div id="ahFinding"></div><div id="ahFoot"></div>`;
 document.body.append(d);
 const $=key=>d.querySelector('#ah'+key),put=(key,value)=>{if($(key).textContent!==value)$(key).textContent=value};
 let runs,kind='queue',index=4*hz,request=null,span;
 const jumps={Lift:'firstLift',Stop:'firstBrake',Change:'left',Back:'back'};
 function pause(){
  if(request!=null)cancelAnimationFrame(request);
  request=null;put('Play','▶ 播放');
 }
 function draw(){
  if(!d.open||!runs)return;
  const {frames}=runs[kind],f=frames[index];
  road($('Track'),f,frames[index-1],$('Truth').checked);
  const pedal=index===0?'起点':f.brake>.001?'制动':f.throttle>.001?'给油':'松油滑行';
  const status=phase[f.phase]||(f.ahead?.kind==='queue'?'跟随车流':'保持右道');
  put('Action',status+'　·　'+pedal);
  let why=f.ahead?.reason||'等待首帧观测';
  if(f.ahead?.follow)why='近车也已减速，按未来 1.5 秒的预计间距跟车';
  if(f.phase==='passing')why=f.reason?'回右等待 · '+f.reason:'核对右道前后间隙';
  else if(f.phase==='signalRight'||f.phase==='right')why='已越过慢车，继续核对右道间隙';
  else if(f.phase==='done')why='已完成超车，恢复巡航';
  else if(f.reason)why=f.reason+'，'+(f.phase==='cancel'?'恢复跟车':'暂缓左移');
  else if(f.ahead?.budget&&['signalLeft','left'].includes(f.phase))why='仍占用原车道，保留跟车急停余量';
  put('Reason',why);put('Speed',speed(f.v));put('Gas',pct(f.throttle));put('Brake',pct(f.brake));
  put('Clock',f.time.toFixed(2)+' / '+seconds+' s');$('Seek').value=index;
  for(const k of kinds)trace(runs[k].chart,runs[k].frames,index,k===kind,span);
 }
 function move(i){
  pause();index=Math.min(Math.max(0,Math.round(i)),runs[kind].frames.length-1);draw();
 }
 function select(k){
  kind=k;
  for(const b of $('Kind').children)b.setAttribute('aria-pressed',String(b.dataset.kind===k));
  for(const key of kinds)runs[key].row.classList.toggle('active',key===k);
  put('Note',k==='queue'&&$('Motion').value==='far'?
   '远车减速一秒就恢复，近车始终匀速。看第 1 秒，远处动静会不会让自车误踩刹车。':notes[k]);
  for(const [id,prop] of Object.entries(jumps))$(id).disabled=runs[k].stats[prop]==null;
  move(index);
 }
 function simulate(){
  pause();
  const mode=$('Motion').value,recoverAt={sustained:Infinity,brief:3,far:1.5}[mode];
  const options={gap:+$('Gap').value,wet:$('Wet').value==='wet',rear:$('Rear').checked,recoverAt};
  span={sustained:12,brief:2.6,far:.6}[mode];
  put('Profile','前车 '+{sustained:'108 → 72',brief:'108 → 100.8 → 108',far:'恒定 108'}[mode]+' km/h　·　切换场景保留进度'+(mode==='sustained'?'':'　·　已放大车速变化'));
  put('Near',mode==='far'?'2 s · 近车匀速':'2 s · 前车减速');
  runs={};$('Stats').replaceChildren();
  for(const key of kinds){
   const run=runs[key]=runAhead(net,{...options,kind:key}),s=run.stats;
   const row=run.row=$('Stats').insertRow();
   row.innerHTML='<td><button>'+scenes[key]+'</button></td><td class="ah-spark"><canvas aria-label="车速走势"></canvas></td>'+
    '<td>'+stamp(s.firstLift)+'</td><td class="ah-extra">'+stamp(s.firstBrake)+'</td><td>'+pct(s.peak)+'<span class="ah-extra"> / '+s.brakeTime.toFixed(1)+' s</span></td><td>'+stamp(s.left)+'</td>'+
    '<td class="ah-extra">'+s.minReserve.toFixed(1)+' m</td><td>'+Math.round(s.metres)+' m</td>';
   run.chart=row.querySelector('canvas');row.querySelector('button').onclick=()=>select(key);
  }
  const q=runs.queue.stats,m=runs.masked.stats;
  const delta=m.firstLift!=null&&q.firstLift!=null?m.firstLift-q.firstLift:0;
  put('Finding',(delta>0?'看见远车后，提前 '+delta.toFixed(2)+' 秒滑行。':'远车减速时，自车有短暂滑行。')+
   '可见与受挡两组的制动峰值为 '+pct(q.peak)+' 和 '+pct(m.peak)+'，最低模拟急停余量为 '+q.minReserve.toFixed(1)+' 和 '+m.minReserve.toFixed(1)+' m，行程相差 '+Math.abs(q.metres-m.metres).toFixed(2)+' m。'+
   (options.rear?'':'后视已关闭，四组均不主动超车。'));
  put('Foot',chassisSpec.id+' 款 03　·　四组共 '+kinds.reduce((sum,k)=>sum+runs[k].stats.contacts,0)+' 次接触　·　斜线区不可见，虚线车仅供复盘。使用仿真视距和速度，未接入实车或日常智驾。');
  select(kind);
 }
 for(const b of $('Kind').children)b.onclick=()=>select(b.dataset.kind);
 for(const id of ['Motion','Gap','Wet','Rear'])$(id).onchange=simulate;
 for(const [id,prop] of Object.entries(jumps))$(id).onclick=()=>move(hz*runs[kind].stats[prop]);
 $('Truth').onchange=draw;
 $('Close').onclick=()=>d.close();$('Pace').onclick=()=>{location.hash='pace'};
 $('Seek').oninput=e=>move(+e.target.value);
 $('Start').onclick=()=>move(0);$('Early').onclick=()=>move(hz);$('Near').onclick=()=>move(2*hz);
 $('Play').onclick=()=>{
  if(request!=null)return pause();
  if(index>=runs[kind].frames.length-1)index=0;
  const start=performance.now()-index*1000/hz;
  put('Play','Ⅱ 暂停');
  function step(t){
   const end=runs[kind].frames.length-1;
   index=Math.min(end,Math.max(0,Math.round((t-start)*hz/1000)));draw();
   if(index<end)request=requestAnimationFrame(step);else pause();
  }
  request=requestAnimationFrame(step);
 };
 new ResizeObserver(draw).observe($('Track'));
 d.onclose=()=>{pause();resume()};
 return {modal:()=>d.open,open(){d.showModal();simulate()},close:()=>d.close()};
}
