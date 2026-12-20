import {makeScene} from './scene.js';
import {visionLab} from './vision.js';
fetch('/faults/status').then(r=>document.querySelector('[data-faults]').hidden=!r.ok);
const $=id=>document.getElementById(id), all=q=>[...document.querySelectorAll(q)];
const labels={cut:'右侧切入',brake:'前车急减速',park:'静止车辆',ideal:'10 Hz',flip:'Z Flip5 · 1 s',fast:'Z Flip5 · 0.5 s',gap:'断流'};
const clips=['works','morning','night'], names={works:'施工 · 11/03 早间',morning:'早高峰 · 11/06',night:'夜间 · 11/03',flip:'手机实测 · 1 秒档',fast:'手机实测 · 0.5 秒档'};
const fields='x s v yaw curvature accel tx ts tv tyaw age observedX observedGap source contact edge nearest ttc desiredCurvatureInvM desiredAccelMps2'.split(' ');
const makeFrames=rows=>rows.map(row=>Object.fromEntries(fields.map((k,i)=>[k,row[i]])));
let mode=0,view=0,overlay=true,playing=false,t=0,end=20,seq=0,manual=false,keys=[[0,0,0,0]],down=new Set();
let frames=[],rep={},cfg={},records={},batch=[],logs=[],clip=-1,custom=[],backend='native',draw,last=performance.now();
let frozen=false,roadPath=null,jointData=null;
const vision=visionLab({
 pause:()=>play(false),metrics,redraw:paint,chase:f=>draw(f,0,false),jump,
 loading:on=>{
  for(const id of ['metrics','metricsTitle','model','reason'])visible(id,!on);
  document.querySelector('.transport').style.visibility=on?'hidden':'visible';
 },
 lock:on=>{
  frozen=on;
  for(let k of ['play','reset','next','seek','export'])$(k).disabled=on;
  for(let k of ['vRaw','vOverlay','vChase'])$(k).disabled=on;
 },
 load:(v,pos)=>{
  if(mode!==3)return;
  if(v.fields.join(',')!==fields.join(','))throw Error('版本不匹配');
  frames=makeFrames(v.frames);rep=v.score;end=rep.stop;t=pos;
  roadPath=v.path||null;
  jointData=v.cfg.scene==='joint'&&v.cfg.event!=='solo'?v:null;
  if(jointData)roadPath=null;
  $('chartName').textContent=roadPath?'车道跟踪':'速度曲线';
  $('line1').textContent=roadPath?'━ 中心偏差 m':'━ 自车 km/h';
  $('line2').textContent=roadPath?'━ 压线余量 m':'━ 目标 km/h';
  $('foot').textContent=roadPath?'合成 RGB　·　YOLOP 横向控制　·　恒速实验':'合成 RGB　·　YOLOP 纵向跟车　·　车道线仅展示';
  if(jointData){
   $('foot').textContent='合成 RGB　·　联合驾驶　·　离线评测';
   $('chartName').textContent='联合驾驶';
   $('line1').textContent='━ 自车速度 km/h';
   $('line2').textContent='━ 视觉净距 m';
  }
  $('seek').max=end;paint();
 }
});
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const fmt=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
const visible=(id,yes)=>$(id).hidden=!yes;
const active=(q,i)=>all(q).forEach((el,j)=>el.classList.toggle('active',j===i));
function notify(msg){$('notice').textContent=msg;visible('notice',!!msg)}
function error(e){play(false);notify('操作失败 · '+e.message);console.error(e)}
function play(on){
 if(on&&t>=end)t=0;
 playing=on;last=performance.now();$('play').textContent=on?'Ⅱ':'▶';
}
function setup(){
 const p=$('profile').value,s=$('scenario').value,phone=['flip','fast','custom'].includes(p);
 $('when').textContent=$('start').value+' s';
 $('velocity').textContent=+($('target').value)+(s==='brake'?6:0)+' m/s';
 $('latency').textContent=$('delay').value+' ms';
 $('freq').textContent=phone?'日志时序':'合成目标';
 for(const id of ['start','target'])$(id).closest('.range').hidden=s==='park';
 $('delay').closest('.range').hidden=phone;
 return {scene:s,profile:p,start:+$('start').value,speed:+$('target').value,delay:+$('delay').value,
         ...(p==='custom'?{times:custom}:{}),keys:keys.map(k=>k.slice())};
}
async function fetchRun(params){
 let r=await fetch('/sim',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)});
 if(!r.ok)throw Error(await r.json());
 if(r.headers.get('X-Fields')!==fields.join(','))throw Error('运行库字段不一致');
 let raw=new Float64Array(await r.arrayBuffer()),n=fields.length;
 return {rep:JSON.parse(r.headers.get('X-Report')),frames:makeFrames(Array.from({length:raw.length/n},(_,i)=>raw.subarray(i*n,i*n+n)))};
}
function commit(result,params){
 frames=result.frames;rep=result.rep;cfg=params;
 end=(frames.length-1)/50;t=Math.min(end,t);$('seek').max=end;
 $('model').textContent=backend==='native'?'C++　/　运动学':'MetaDrive　/　Bullet';
 paint();
}
async function update(reset=true){
 const id=++seq;
 if(reset){play(false);t=0;down.clear();keys=[[0,+manual,0,0]]}
 const params=setup();
 try{
   const result=await fetchRun(params);
   if(id===seq)commit(result,params);
 }catch(e){if(id===seq)error(e)}
}
function drive(isManual){
 if(mode!==0||!frames.length)return;
 manual=isManual;
 if(!manual)down.clear();
 const tick=Math.floor(t*50+1e-6),has=(a,b)=>+(down.has(a)||down.has(b));
 const cmd=[tick,+manual,has('KeyD','ArrowRight')-has('KeyA','ArrowLeft'),has('KeyW','ArrowUp')-has('KeyS','ArrowDown')];
 keys=keys.filter(k=>k[0]<tick);
 keys.push(cmd);update(false);
}
function setView(i){
 view=i;active('#views button:not(#lines)',i);
 $('lines').classList.toggle('active',overlay);paint();
}
function jump(seconds){
 if(frozen)return;
 play(false);t=clamp(seconds,0,end);paint();
}
function changeTab(i){
 roadPath=null;jointData=null;
 if(mode===3)vision.exit();
 for(const id of ['metrics','metricsTitle','model','reason'])visible(id,true);
 document.querySelector('.transport').style.visibility='visible';
 play(false);down.clear();seq++;mode=i;t=0;
 active('nav button',i);
 ['simControls','logControls','compare','vControls'].forEach((id,j)=>visible(id,i===j));
 for(const id of ['scene','views','hud'])visible(id,i!==1&&i!==3);
 visible('keys',i===0);visible('phone',i===1);visible('vStage',i===3);
 visible('tag',false);notify('');
 $('metricsTitle').textContent=i===1?'采样状态':'车辆状态';
 $('chartName').textContent=i===1?'采集曲线':'速度曲线';
 $('line1').textContent=i===1?'━ 车辆候选数':'━ 自车 km/h';
 $('line2').textContent=i===1?'━ 处理耗时 ms':'━ 目标 km/h';
 $('foot').textContent=i===1?'日志回放　 ·　无米制距离与风险推断':'合成观测　 ·　直路三车道　 ·　无车辆连接';
 $('status').textContent=i===1?'●　LOCAL　 /　 REPLAY':'●　LOCAL　 /　 50 Hz';
 if(i===1){loadRecord();return}
 frames=[];backend='native';
 if(i===3){
   $('model').textContent='YOLOP　/　CPU';
   $('metricsTitle').textContent='观测与控制';
   $('foot').textContent='合成 RGB　·　YOLOP 纵向跟车　·　车道线仅展示';
   $('status').textContent='●　LOCAL　 /　 RGB';
   vision.enter(custom);return;
 }
 if(i===0){manual=false;update();return}
 if(batch.length)compare(0,'native');else notify('请先运行 metadrive_run.py 生成对照数据');
}
function makeTable(){
 const box=$('table');box.innerHTML='<span>时序</span><span>C++</span><span>MetaDrive</span>';
 batch.forEach((item,i)=>{
  if(item.scene!==batch[i-1]?.scene)box.append(Object.assign(document.createElement('b'),{textContent:labels[item.scene]}));
  box.append(Object.assign(document.createElement('span'),{textContent:labels[item.profile]}));
  for(let k of ['native','metadrive']){
   const r=item[k],b=document.createElement('button');
   b.textContent=r.contact?'碰撞':fmt(r.gap,2);if(r.contact)b.style.color='#ff946e';
   b.onclick=()=>compare(i,k);box.append(b);
  }
 });
}
async function compare(i,k){
 const id=++seq, item=batch[i];play(false);
 if(!frames.length||cfg.scene!==item.scene||cfg.profile!==item.profile)t=0;
 backend=k;
 active('#table button',2*i+(k==='metadrive'?1:0));
 const params={scene:item.scene,profile:item.profile,keys:[[0,0,0,0]],start:2.6,speed:17,delay:100};
 try{
  const result=k==='native'?await fetchRun(params):{rep:item.metadrive,frames:makeFrames(item.frames)};
  if(id===seq)commit(result,params);
 }catch(e){error(e)}
}
function parseLog(rows){
 if(!rows.length)throw Error('没有可用记录');
 let zero=rows[0].receivedNs,prev=-1,ready=-1;
 return rows.map((r,i)=>{
  let a=(r.receivedNs-zero)/1e9,b=(r.completedNs-zero)/1e9;
  let boxes=r.vehicleBoxes??[],runs=r.sceneLaneRuns??[];
  if(![a,b].every(Number.isFinite)||a<=prev||b<a||b<ready||b>86400||
    !Array.isArray(boxes)||!boxes.every(v=>Array.isArray(v)&&v.length>=4&&v.every(Number.isFinite))||
    !Array.isArray(runs)||runs.length%3||!runs.every(Number.isFinite)||
    (r.imageWidth??640)!==640||(r.imageHeight??360)!==360)throw Error('第 '+(i+1)+' 条时间或 640×360 坐标格式无效');
  prev=a;ready=b;
  return {a,b,boxes,runs,ms:(b-a)*1000};
 });
}
function loadRecord(){
 const name=$('record').value,rows=records[name];clip=clips.indexOf(name);play(false);t=0;
 if(!rows){logs=[];notify('请打开 Z Flip5 的 perception.jsonl');return}
 logs=clip>=0?rows.map((f,i)=>({a:i*.5,b:i*.5,boxes:f.vehicleBoxes,runs:f.sceneLaneRuns,ms:f.pcMs})):parseLog(rows);
 end=clip>=0?30:logs.at(-1).b+1;
 $('seek').max=end;
 $('model').textContent=clip>=0?'PC　/　离线结果':'Z Flip5　/　时序';
 visible('video',clip>=0);visible('raster',clip<0);visible('inject',clip<0);
 visible('quality',clip<0);
 if(clip<0){
   const ms=logs.map(r=>r.ms).sort((a,b)=>a-b);
   const p95=ms[Math.ceil(.95*ms.length)-1];
   let worst=0,at=0,expired=0;
   logs.forEach((r,i)=>{
     if(r.b-r.a>=2.5)expired++;
     if(i&&r.a-logs[i-1].a>worst){worst=r.a-logs[i-1].a;at=logs[i-1].a}
   });
   $('statistics').textContent='处理 P95 '+fmt(p95,0)+' ms · 完成时已过期 '+expired+' 条';
   $('worst').textContent='最长采样间隔 '+fmt(worst,2)+' s　·　定位前 3 秒';
   $('worst').disabled=logs.length<2;
   $('worst').onclick=()=>jump(at-3);
 }
 if(clip>=0&&!$('video').src)$('video').src='/clip.mp4';
 $('recInfo').textContent=clip>=0?'原画和离线分析并排回看。画面按 2 Hz 采样结果展示，未叠加手机延迟。':'按推理完成时间显示，接收后 2.5 秒清空。可把当前时刻之后的采样及完成时间用于虚拟目标。';
 paint();
}
function logged(){
 let lo=0,hi=logs.length;
 while(lo<hi){let mid=(lo+hi)>>1;if(logs[mid].b<=t)lo=mid+1;else hi=mid}
 return logs[lo-1];
}
function showLog(){
 if(!logs.length)return;
 let l=logged(),valid=l&&(clip>=0||t-l.a<2.5);
 if(clip>=0){
  const video=$('video'),pos=30*clip+Math.min(29.9,t);
  if(!video.seeking&&Math.abs(video.currentTime-pos)>.045)video.currentTime=pos;
  notify(video.error?'浏览器无法解码本地视频':'');
 }else{
  let c=$('raster').getContext('2d');
  let g=c.createLinearGradient(0,0,0,360);g.addColorStop(0,'#345263');g.addColorStop(.46,'#1a303e');g.addColorStop(1,'#08111c');
  c.fillStyle=g;c.fillRect(0,0,640,360);
  c.fillStyle='#334854';for(let y of [160,174,198,238,309])c.fillRect(0,y,640,1);
  if(valid){
   c.fillStyle='#59ebce';
   for(let i=0;i<l.runs.length;i+=3)c.fillRect(l.runs[i+1],l.runs[i],l.runs[i+2]-l.runs[i+1],3);
   c.strokeStyle='#ffb959';c.lineWidth=2;
   for(let [x,y,r,b] of l.boxes)c.strokeRect(x,y,r-x,b-y);
  }
  notify(!l?'等待首次结果':!valid?'观测已过期':!l.boxes.length&&!l.runs.length?'此帧无车辆框或车道采样':'');
 }
 metrics([['车辆候选',valid?l.boxes.length:'—',''],['车道线段',valid?l.runs.length/3:'—',''],['处理耗时',valid?fmt(l.ms,0):'—','ms'],['样本总数',logs.length,''],['采样频率',fmt((logs.length-1)/logs.at(-1).a,2),'Hz'],['采样跨度',fmt(logs.at(-1).a),'s']]);
 $('reason').textContent=clip>=0?'画面中的编号为跟踪候选，未经人工核验。':'没有候选不代表道路畅通。较早的手机版本可能未保存车道线。';
}
function metrics(items){
 const el=$('metrics');
 if(el.childElementCount!==items.length)el.innerHTML=items.map(()=>'<div class="metric"><label></label><div><b></b><span></span></div></div>').join('');
 items.forEach(([name,v,u],i)=>{
   let a=el.children[i];
   for(let [sel,value] of [['label',name],['b',v],['span',u]]){let item=a.querySelector(sel);if(item.textContent!==String(value))item.textContent=value}
 });
}
function showFrame(){
 if(!frames.length)return;
 const i=Math.min(frames.length-1,Math.floor(t*50+1e-6)),f=frames[i],isHuman=f.source===0;
 manual=isHuman;
 active('.driver button',isHuman?1:0);
 let pos=draw(f,view,overlay),gap=f.ts-f.s-4.5;
 $('speed').textContent=fmt(f.v*3.6,0);
 $('badge').textContent=['手动驾驶','算法驾驶','等待观测'][f.source];
 const tag=$('tag');visible('tag',overlay&&pos&&gap>0);
 if(pos){tag.style.left=pos[0]+'px';tag.style.top=pos[1]+'px';tag.textContent='GT  '+fmt(gap)+' m'}
 metrics([['纵向净距 · 真值',fmt(gap),'m'],['观测净距',f.age<0||f.age>=1.65?'—':fmt(f.observedGap),'m'],
  ['观测年龄',f.age<0?'—':fmt(f.age*1000,0),'ms'],['车速变化率',fmt(f.accel),'m/s²'],
  ['横向位置',fmt(f.x,2),'m'],['重叠时 TTC',f.ttc<0?'—':fmt(f.ttc,2),'s']]);
 let msg=f.contact?'发生碰撞':f.edge?'驶出道路边界':t>=end?'实验结束':f.source===2?(f.age<0?'等待首次观测':'观测超时，模拟减速'):isHuman?'手动输入':f.desiredAccelMps2<-.1?'算法请求减速':f.desiredAccelMps2>.1?'算法请求加速':'算法保持车速';
 $('reason').textContent=msg+'　·　期望加速度 '+fmt(f.desiredAccelMps2)+' m/s²。'+
 (t>=end?'全程最小净距 '+fmt(rep.gap,2)+' m。':'青色区域为当前曲率投影，GT 为真值。');
 notify(t>=end?msg+'　/　'+fmt(end,2)+' s':f.source===2&&t>.8?'观测超时　·　降级减速':'');
}
function graph(){
 const c=$('graph'),w=c.clientWidth,h=c.clientHeight,ctx=c.getContext('2d');
 if(!w||!h)return;
 if(c.width!==w*2||c.height!==h*2){c.width=w*2;c.height=h*2}
 ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,w,h);
 let log=mode===1,rows=log?logs:frames;if(!rows.length)return;
 const height=h-19;
 ctx.font='11px Consolas';ctx.lineWidth=1;ctx.fillStyle='#8897a6';
 for(let i=0;i<=5;i++){
  let x=w*i/5;
  ctx.fillText(fmt(end*i/5,end%5?1:0)+'s',clamp(x-8,1,w-31),h-1);
  ctx.fillStyle='#283441';ctx.fillRect(x,0,1,height);ctx.fillStyle='#8897a6';
 }
 for(let i=0;i<4;i++){ctx.fillStyle='#26303b';ctx.fillRect(0,i*height/3,w,1)}
 if(mode===3){
  ctx.fillStyle='#ff805526';
  for(let i=0;i<rows.length;i++)if(rows[i].source===2)ctx.fillRect(i*w/(rows.length-1),0,w/(rows.length-1),height);
  $('hint').textContent='橙色底纹为等待或降级';
 }else $('hint').textContent='点击曲线定位';
 let limits=log?rows.reduce((v,r)=>[Math.max(v[0],r.boxes.length),Math.max(v[1],r.ms)],[1,1]):[Math.max(30,...rows.map(r=>r.v)),0];
 if(!log)limits[1]=limits[0];
 if(jointData){
  const vmax=10*Math.ceil(Math.max(10,...rows.map(r=>r.v*3.6),...rows.map(r=>r.observedGap))/10);
  limits=[vmax,vmax];ctx.fillStyle='#b8c6d6';
  ctx.fillText(String(vmax),1,10);ctx.fillText('0',1,height-3);
  $('hint').textContent='虚线为跟车目标切换';
  let tracked=0;
  for(const obs of jointData.samples){
   if(!obs.hit)continue;
   if(tracked&&tracked!==obs.hit.track){
    ctx.fillStyle='#ffcf73';const x=Math.ceil(obs.b*50-1e-8)/50*w/end;
    for(let y=0;y<height;y+=7)ctx.fillRect(x,y,1,4);
   }
   tracked=obs.hit.track;
  }
 }
 const scale=roadPath?Math.max(1,...roadPath.map(p=>Math.max(Math.abs(p.offset),Math.abs(p.margin)))):1;
 if(roadPath){
  ctx.fillStyle='#788694';ctx.fillRect(0,height/2,w,1);
  ctx.fillText('+'+scale.toFixed(1),1,10);ctx.fillText('0',1,height/2-2);
 }
 for(let j of [1,0]){
   ctx.beginPath();ctx.strokeStyle=j?'#ffbc65':'#68edc3';ctx.lineWidth=1.8;
   let pen=false;
   for(let i=0;i<rows.length;i++){
    const r=rows[i],v=log?(j?r.ms:r.boxes.length):jointData?(j?r.observedGap:r.v*3.6):(j?r.tv:r.v);
    if(jointData&&j&&(r.age<0||r.source===2)){pen=false;continue}
    const y=roadPath?height/2-(height/2-5)*(j?roadPath[i].margin:roadPath[i].offset)/scale:height-2-(height-6)*v/limits[j];
    const x=(log?r.a:i/50)*w/end;
    if(pen)ctx.lineTo(x,y);else ctx.moveTo(x,y);pen=true;
   }
   ctx.stroke();
 }
 ctx.fillStyle='#f0f6ff';ctx.fillRect(clamp(w*t/end,0,w-2),0,2,height);
}
function paint(){
 $('clock').textContent=fmt(t,2)+' / '+fmt(end,2)+' s';$('seek').value=t;
 if(mode===1)showLog();
 else if(mode===3){const i=Math.floor(t*50+1e-6);vision.show(i/50,frames[i])}
 else showFrame();
 graph();
}
function loop(now){
 if(playing){
   t=Math.min(end,t+Math.min(.12,(now-last)/1000)*parseFloat($('rate').value));
   if(t>=end)play(false);
   paint();
 }
 last=now;requestAnimationFrame(loop);
}
$('play').onclick=()=>{play(!playing);paint()};
$('next').onclick=()=>jump(mode===1?Math.min(end,t+.1):(Math.floor(t*50+1e-6)+1)/50);
$('reset').onclick=()=>jump(0);
$('seek').oninput=e=>jump(+e.target.value);
$('graph').onclick=e=>jump(e.offsetX*end/$('graph').clientWidth);
$('auto').onclick=()=>drive(false);$('manual').onclick=()=>drive(true);
all('nav button').forEach((b,i)=>b.onclick=()=>changeTab(i));
all('#views button:not(#lines)').forEach((b,i)=>b.onclick=()=>setView(i));
$('lines').onclick=()=>{overlay=!overlay;setView(view)};
for(let el of all('#simControls input,#simControls select')){el.onchange=()=>update();el.oninput=setup}
$('record').onchange=loadRecord;
$('video').onseeked=()=>{if(mode===1&&clip>=0&&!playing)showLog()};
$('video').onloadedmetadata=()=>{if(mode===1&&clip>=0)showLog()};
$('import').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;play(false);
 try{
   if(file.size>100*1024*1024)throw Error('文件超过 100 MB');
   let rows=(await file.text()).trim().split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s));
   parseLog(rows);records.local=rows;
   if(!$('record').querySelector('[value=local]'))$('record').add(new Option('本地导入 · Z Flip5','local'));
   $('record').value='local';loadRecord();
 }catch(e){error(e)}finally{$('import').value=''}
};
$('inject').onclick=()=>{
 let rows=logs.filter(r=>r.a+1e-6>=t&&r.a<t+20);
 if(!rows.length||rows.length>2500){notify('请选择含有采样的时间段');return}
 custom=rows.map(r=>[Math.max(0,r.a-t),Math.max(0,r.b-t)]);
 let p=$('profile');
 if(!p.querySelector('[value=custom]'))p.add(new Option('回放选段 · 实测时序','custom'));
 p.value='custom';changeTab(0);
};
$('export').onclick=()=>{
 if(mode===3){vision.download();return}
 const data=mode===1?{type:'replay',samples:logs}:{type:'simulation',backend,cfg,rep,stepSeconds:.02,frames,
  intents:frames.map((f,i)=>({timestampNs:i*20000000,validUntilNs:i*20000000+40000000,
    desiredCurvatureInvM:f.desiredCurvatureInvM,desiredAccelMps2:f.desiredAccelMps2,
    source:['sim.human','sim.baseline','sim.stale'][f.source]}))};
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
 a.download='RoadLab-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
};
const codes=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
addEventListener('keydown',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)$('play').click()}
 if(e.code==='KeyC'&&mode!==1&&!e.repeat){if(mode===3)vision.cycle();else setView((view+1)%3)}
 if(mode===0&&codes.includes(e.code)){
  e.preventDefault();if(e.repeat)return;
  if(t>=end)t=0;down.add(e.code);drive(true);play(true);
 }
});
addEventListener('keyup',e=>{if(down.delete(e.code)&&mode===0)drive(true)});
addEventListener('blur',()=>{play(false);if(down.size){down.clear();drive(true)}});
addEventListener('resize',paint);
async function boot(){
 draw=makeScene($('scene'));
 [records,batch]=await Promise.all(['/records','/batch'].map(p=>fetch(p).then(r=>r.json())));
 for(let k in names)if(records[k])$('record').add(new Option(names[k],k));
 for(let id of ['flip','fast'])if(!records[id])$('profile').querySelector('[value='+id+']').remove();
 makeTable();changeTab(['#vision','#bend','#joint'].includes(location.hash)||location.hash.startsWith('#run-')?3:0);requestAnimationFrame(loop);
}
boot().catch(error);
