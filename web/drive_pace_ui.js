import {chassisSpec} from './drive_dynamics.js';
import {runPace,hz,dip,fork,duration} from './drive_pace_trial.js';

const colors=['#9fb8ff','#62f1ce','#ffcc79'];
const label=['原跟车','滑行优先'];
const speed=v=>(v*3.6).toFixed(1);
const pct=x=>(x*100).toFixed(1)+'%';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

export function surface(el){
 const w=el.clientWidth,h=el.clientHeight,ratio=Math.min(3,window.devicePixelRatio||1);
 if(el.width!==Math.round(w*ratio)||el.height!==Math.round(h*ratio)){
  el.width=Math.round(w*ratio);el.height=Math.round(h*ratio);
 }
 const c=el.getContext('2d');
 c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h);
 return {w,h,c};
}

// Top down car with its nose to the right. Keep the body and the separation
// on the same longitudinal scale, even as a stopped leader fills the view.
export function car(c,x,y,length,color,brake){
 c.save();c.translate(x,y);c.scale(length/50,length/50);
 function rect(color,x,y,w,h,r=1){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
 }
 rect('#0007',-24,-9,51,23,6);
 for(const s of [-1,1]){
  rect('#07121a',-19,10*s-1,9,2);rect('#07121a',10,10*s-1,9,2);
  rect(color,6,11*s-1.25,3,2.5);
 }
 rect(color,-25,-10,50,20,5);rect('#fff3',-21,-9,41,2);
 rect('#0a1929',-17,-8,30,16,4);rect('#31475a',6,-6,5,12,2);
 rect(color,-11,-6.8,16,13.6,2);rect('#fff2',-10,-6.2,13,3);
 rect('#fff2',15,-6,7,12,2);
 for(const sy of [-8,4]){
  rect('#e2f8ff',22,sy,2,4);
  c.shadowColor='#ff352b';c.shadowBlur=brake?9:0;
  rect(brake?'#ff4539':'#853331',-25,sy,3,4);c.shadowBlur=0;
 }
 c.restore();
}

function track(canvas,now,gap){
 const {w,c,h}=surface(canvas);
 const k=(w-28)/(Math.max(63,gap)+14);
 const front=w-12-2.25*k;
 now.forEach((f,i)=>{
  const y=h*(.25+i*.5),left=front-(2.25+f.clear)*k;
  c.fillStyle='#213140';c.fillRect(0,y-23,w,46);
  c.fillStyle='#536575';c.fillRect(0,y+21,w,1);
  c.fillStyle='#9caebe88';
  for(let x=-((f.s+f.clear)*k)%(9*k);x<w;x+=9*k)c.fillRect(x,y-21,3*k,2);
  car(c,left-chassisSpec.length*k/2,y,chassisSpec.length*k,colors[i],f.brake>.001);
  car(c,front,y,4.5*k,colors[2],f.leadBrake);
  c.font='600 12px "Segoe UI",sans-serif';c.textAlign='center';
  const width=front-2.25*k-left;
  if(width>78){
   c.fillStyle=colors[i];c.fillText(f.clear.toFixed(1)+' m',left+width/2,y+4);
   c.fillRect(left+4,y,width/2-34,1);c.fillRect(left+width/2+30,y,width/2-34,1);
   for(const x of [left+4,left+width-4])c.fillRect(x,y-3,1,7);
  }else{
   c.fillStyle=colors[i];c.fillText(f.clear.toFixed(1)+' m',left-4.7*k-32,y+4);
  }
 });
}

const inset=42,edge=13;
function chart(el,runs,idx,seconds){
 const {w,h,c}=surface(el);
 const x=t=>inset+(w-inset-edge)*t/seconds;
 const count=Math.round(seconds*hz);
 const src=runs.map(r=>r.frames.slice(0,count+1));
 const all=src.flat();
 const low=Math.max(0,Math.floor(Math.min(...all.map(f=>3.6*Math.min(f.u,f.v)))/5)*5-1);
 const high=Math.ceil(Math.max(...all.map(f=>3.6*Math.max(f.u,f.v)))/5)*5;
 const brake=Math.max(10,Math.ceil(Math.max(...all.map(f=>f.brake))*10)*10);
 const split=h*.55,top=17,base=h-24;
 const y=v=>split-(split-top)*(v-low)/(high-low);
 const z=b=>base-(base-split-32)*b/brake;
 c.fillStyle='#f1c4790c';c.fillRect(x(dip),top,x(fork)-x(dip),base-top);
 c.font='11px "Segoe UI",sans-serif';
 function line(u,v,p,q,color,width=1){
  c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(u,v);c.lineTo(p,q);c.stroke();
 }
 for(const [text,row] of [[high,y(high)],[(low+high)/2,y((low+high)/2)],[low,y(low)],[brake+'%',z(brake)],['0%',base]]){
  line(x(0),row,x(seconds),row,'#294053');
  c.fillStyle='#a3b8ca';c.textAlign='right';c.fillText(text,inset-7,row+3);
 }
 c.textAlign='center';c.fillStyle='#a3b8ca';
 const stride=seconds>10?w>510?2:4:1;
 for(let t=0;t<=seconds;t+=stride)c.fillText(t+'s',x(t),h-5);
 function trace(points,read,color,dash=[]){
  c.strokeStyle=color;c.lineWidth=2;c.lineJoin='round';c.setLineDash(dash);c.beginPath();
  points.forEach((f,i)=>i?c.lineTo(x(f.time),read(f)):c.moveTo(x(f.time),read(f)));
  c.stroke();c.setLineDash([]);
 }
 trace(src[0],f=>y(f.u*3.6),colors[2],[5,4]);
 for(const i of [0,1]){
  trace(src[i],f=>y(f.v*3.6),colors[i]);trace(src[i],f=>z(100*f.brake),colors[i]);
 }
 if(runs[0].kind!=='steady'){
  c.setLineDash([3,4]);line(x(fork),top,x(fork),base,'#dfc49a90');c.setLineDash([]);
  c.textAlign='left';c.fillStyle=colors[2];c.fillText('前车分岔',x(fork)+5,11);
 }
 const mark=x(idx/hz);
 line(mark,top,mark,base,'#effaff95');
 for(const [i,items] of src.entries()){
  const f=items[idx];if(!f)continue;
  for(const row of [y(f.v*3.6),z(f.brake*100)]){
   c.fillStyle=colors[i];c.beginPath();c.arc(mark,row,3.5,0,2*Math.PI);c.fill();
  }
 }
}

export function createPace(net,resume){
 const d=document.createElement('dialog');
 d.id='paceLab';d.className='panel';d.setAttribute('aria-labelledby','paceTitle');
 d.innerHTML=`
  <div class="row"><div><small>ROADLAB　/　高速跟车实验</small><h2 id="paceTitle">什么时候松油就够了？</h2></div>
  <button id="pcClose">返回驾驶　×</button></div>
  <div class="pc-bar">
   <div class="pc-choice" id="pcKind">
    <button data-kind="recover">短暂减速</button><button data-kind="sustained">持续减速</button>
    <button data-kind="stop">突然急停</button><button data-kind="steady">匀速对照</button>
   </div>
   <button id="pcAhead">看更远的车流 →</button>
   <div class="pc-controls">
    <select id="pcWet" aria-label="路面"><option value="dry">干地</option><option value="wet">低附着</option></select>
    <label>初始净距 <input type="range" id="pcGap" min="50" max="75" value="55"><b id="pcMetres"></b></label>
   </div>
  </div>
  <div id="pcScene"></div>
  <div class="pc-grid">
   <div class="pc-left">
    <div class="pc-top"><b>同一辆前车</b><span id="pcFront"></span><span id="pcClock"></span></div>
    <div class="pc-roads"><div id="pcReadings"><div></div><div></div></div>
     <canvas id="pcTrack" aria-label="两个独立回放，前车对齐，车头朝右"></canvas></div>
    <div class="pc-key"><span>车速 · km/h　/　制动开度</span><b>原跟车</b><b>滑行优先</b><b>前车</b></div>
    <canvas id="pcPlot" aria-label="上图车速，下图制动踏板开度，点击对齐时间"></canvas>
    <input type="range" id="pcSeek" min="0" value="0" aria-label="对照时刻">
    <div class="pc-buttons"><button class="primary" id="pcPlay">播放</button><button id="pcStart">回到起点</button><button id="pcFork">3 秒分岔</button>
      <button id="pcBrake">原跟车首次制动</button><button id="pcScale">看全程</button></div>
    <div id="pcCause"></div>
   </div>
   <div class="pc-right">
    <h3>全程对照 <small>${duration} 秒 · 60 Hz</small></h3>
    <table><thead><tr><th></th><th>原跟车</th><th>滑行优先</th></tr></thead><tbody id="pcStats"></tbody></table>
    <div id="pcVerdict"></div>
    <details><summary>如何看净距、起伏和余量</summary>
    <p>两辆自车在独立仿真中跟随完全相同的前车。净距沿路程计算，已扣除车身。车速起伏累加每帧速度变化的绝对值，包含必要的减速。制动时长按踏板超过 0.1% 累计。轨迹按前车位置对齐。</p>
    <p>急停余量假定此刻前车立刻以干地 9.5、低附着 5.8 m/s² 制动，本车延迟 0.45 秒后按 6.2 或 4.8 m/s² 制动，另留 3.5 米。负值表示该假设下余量不足，实际接触另计。模型参数仅用于仿真。</p></details>
   </div>
  </div>
  <div class="pc-foot" id="pcFoot"></div>`;
 document.body.append(d);
 const $=key=>d.querySelector('#pc'+key),put=(key,text)=>$(key).textContent=text;
 let kind='recover',runs,frame=0,seconds=8,playing=false,request=0;
 const get=i=>runs[i].frames[Math.min(frame,runs[i].frames.length-1)];
 function draw(){
  if(!d.open||!runs)return;
  const now=[get(0),get(1)];
  put('Clock',(frame/hz).toFixed(2)+' / '+seconds+' s');
  put('Front',speed(now[0].u)+' km/h　→');
  $('Seek').value=frame;
  for(let i=0;i<2;i++){
   const f=now[i],pedal=f.brake>.001?'制动 '+pct(f.brake):f.throttle>.001?'油门 '+pct(f.throttle):f.v>.1?'松油滑行':'停车';
   $('Readings').children[i].innerHTML='<b>'+label[i]+'　'+speed(f.v)+'</b><span>'+pedal+'</span>';
  }
  const f=now[1];
  const decision=f.action==='紧急制动'?'紧急制动':f.action==='跟车制动'?'保留急停空间':
   f.mode==='match'?'滑行不足，补充制动':f.mode==='coast'?'松油匹配前车速度':f.action;
  put('Cause','滑行优先　·　'+decision+'　·　当前急停余量 '+f.room.toFixed(2)+' m');
  track($('Track'),now,+$('Gap').value);chart($('Plot'),runs,frame,seconds);
 }
 function pause(){
  playing=false;cancelAnimationFrame(request);put('Play','▶ 播放');
 }
 function move(n){
  pause();frame=clamp(n,0,hz*seconds);draw();
 }
 function scale(n){
  seconds=n;$('Seek').max=hz*n;
  put('Scale',seconds===duration?'看前 8 秒':'看全程');
 }
 function update(reset=false){
  pause();
  const gap=+$('Gap').value,wet=$('Wet').value==='wet';
  for(const b of $('Kind').children)b.setAttribute('aria-pressed',b.dataset.kind===kind);
  const scene={recover:'第 3 秒起恢复至原速。',sustained:'第 3 秒后继续降至 72 km/h，保持 3 秒再加速。',
   stop:'第 3 秒起急刹至停车。'};
  put('Scene',kind==='steady'?'前车全程保持 108 km/h，检查是否发生多余干预。':'前车从 108 km/h 匀速起步，第 2 秒开始减速。'+scene[kind]);
  put('Metres',gap+' m');
  runs=[false,true].map(enabled=>({...runPace(net,{kind,gap,wet},enabled),kind}));
  const [a,b]=runs.map(r=>r.stats);
  $('Stats').replaceChildren();
  for(const [title,read] of [
   ['制动峰值',s=>pct(s.peak)],['制动时长',s=>s.brakeTime.toFixed(2)+' s'],
   ['最低车速',s=>speed(s.lowest)+' km/h'],['车速起伏',s=>speed(s.variation)+' km/h'],
   ['行驶距离',s=>s.metres.toFixed(1)+' m'],['最小净距',s=>s.minGap.toFixed(2)+' m'],
   ['最小急停余量',s=>s.minReserve.toFixed(2)+' m'],['接触次数',s=>s.contacts+' 次']]){
   const row=$('Stats').insertRow();row.insertCell().textContent=title;
   for(const s of [a,b])row.insertCell().textContent=read(s);
  }
  const diff=b.metres-a.metres,delta=b.minGap-a.minGap;
  const message=a.contacts||b.contacts?'发生接触，请检查对应车距。':
   b.minReserve<0?'滑行优先的急停余量曾为负。':gap<52.1?'初始净距低于目标，前车减速前已开始调距。':
   a.firstBrake!=null&&b.firstBrake==null?'这次只松油就够了。':
   b.firstBrake!=null?'滑行优先在 '+b.firstBrake.toFixed(2)+' 秒开始制动。':'两种策略均未触发明显制动。';
  const change=(n,up,down)=>Math.abs(n)<.005?'差异不足 1 cm':(n<0?down:up)+' '+Math.abs(n).toFixed(2)+' m';
  put('Verdict',message+(a.contacts||b.contacts?'':' 相比原跟车，行程'+change(diff,'增加','减少')+'，最小净距'+change(delta,'增加','减少')+'。'));
  $('Brake').disabled=a.firstBrake==null;
  $('Fork').disabled=kind==='steady';
  put('Foot',chassisSpec.id+' 款 03　·　同车道跟车，不超车　·　前车速度来自仿真。实验策略只在此对照中启用，不改变当前驾驶设置。');
  if(reset)scale(kind==='recover'?8:duration);
  move(reset?Math.round(fork*hz):frame);
 }
 for(const b of $('Kind').children)b.onclick=()=>{
  kind=b.dataset.kind;
  scale(kind==='recover'&&frame<=8*hz?8:duration);
  update();
 };
 $('Gap').oninput=$('Wet').onchange=()=>update();
 $('Close').onclick=()=>d.close();
 $('Ahead').onclick=()=>{location.hash='ahead'};
 $('Seek').oninput=e=>move(+e.target.value);
 $('Start').onclick=()=>move(0);
 $('Fork').onclick=()=>move(hz*fork);
 $('Brake').onclick=()=>move(Math.round(runs[0].stats.firstBrake*hz));
 $('Scale').onclick=()=>{scale(seconds===duration?8:duration);move(frame)};
 $('Plot').onclick=e=>move(Math.round((e.offsetX-inset)/($('Plot').clientWidth-inset-edge)*seconds*hz));
 $('Play').onclick=()=>{
  if(playing){pause();return}
  if(frame>=seconds*hz)frame=0;
  const start=performance.now()-frame*1000/hz;
  playing=true;put('Play','Ⅱ 暂停');
  function step(t){
   frame=clamp(Math.round((t-start)*hz/1000),0,seconds*hz);draw();
   if(frame<seconds*hz)request=requestAnimationFrame(step);else pause();
  }
  request=requestAnimationFrame(step);
 };
 d.onclose=()=>{pause();resume()};
 new ResizeObserver(draw).observe($('Plot'));
 return {modal:()=>d.open,open(){d.showModal();update(true)},close:()=>d.close()};
}
