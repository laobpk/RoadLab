// Only completed observations are drawn in replay. Live thumbnails show acquisition.
const $=id=>document.getElementById(id);
const names={bend:'连续弯道',cut:'右侧切入',brake:'前车急减速',park:'静止车辆',five:'5 Hz',flip:'Z Flip5 · 1 s',fast:'Z Flip5 · 0.5 s',custom:'回放选段'};
const fmt=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
const display=(id,on)=>$(id).hidden=!on;
const outcome=r=>r.contact?'碰撞':r.edge?'越界':fmt(r.gap,2)+' m';
const events={merge:'弯中加塞',brake:'弯中制动',follow:'弯中跟车',solo:'原车道复测',studio:'场景编辑器'};
async function api(url,opts){
 const r=await fetch('/vision/'+url,opts===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(opts)});
 if(!r.ok)throw Error(r.status===400?await r.json():'请求失败 '+r.status);
 return r.json();
}

export function visionLab(ui){
 let id='',data=null,active=false,busy=false,job='',timer,view=0,epoch=0,cache=new Map(),drawKey='',times=[];
 const canvas=$('vImage'),ctx=canvas.getContext('2d');
 const message=text=>{display('vMessage',!!text);$('vMessage').textContent=text};
 const lock=on=>{
  busy=on;display('vBusy',on);display('vConfig',false);
  for(const k of ['vDesc','vSummary','vActions','vHistory'])display(k,!on);
  display('vRoad',!on&&!!data?.path);
  display('vEvents',!on&&!!data?.cfg.event&&$('vEvents').childElementCount>0);
  if(active)ui.loading(on);
  for(let k of ['vHistory','vNew'])$(k).disabled=on;
  $('vNew').textContent='＋ 新实验';
  if(active)ui.lock(on||!data);
 };
 function fail(e){
  lock(false);message(String(e.message||e));
  if(active&&data)ui.load(data,0);
 }
 function layer(i){
  view=i;drawKey='';
  ['vOverlay','vRaw','vChase'].forEach((k,j)=>$(k).classList.toggle('active',j===view));
  display('vImage',view!==2);display('scene',view===2);
  if(!busy)ui.redraw();
 }
 function bitmap(key,obs,forceOverlay=false){
  const path=obs?'/vision/'+key+'/'+obs.image:'';
  const token=path+'-'+view+'-'+forceOverlay;
  if(drawKey===token)return;
  drawKey=token;
  ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,640,360);
  if(!obs)return;
  if(!cache.has(path)){
   let img=new Image();img.src=path;
   cache.set(path,img.decode().then(()=>img));
   if(cache.size>35)cache.delete(cache.keys().next().value);
  }
  cache.get(path).then(img=>{
   if(token!==drawKey||!active)return;
   ctx.drawImage(img,0,0,640,360);
   if(view===1&&!forceOverlay)return;
   ctx.fillStyle='#28ffdbac';
   for(let i=0;i<obs.runs.length;i+=3)ctx.fillRect(obs.runs[i+1],obs.runs[i],obs.runs[i+2]-obs.runs[i+1],3);
   if(obs.fit){
    const {coeff:[a,b,c],near,far}=obs.fit;
    const points=side=>{
     const pts=[];
     for(let z=near;z<=far;z+=.16)pts.push([320+470*(a+b*z+c*z*z+side)/z,160+705/z]);
     return pts;
    };
    ctx.beginPath();
    for(let [x,y] of points(-1.73).concat(points(1.73).reverse()))ctx.lineTo(x,y);
    ctx.fillStyle='#36bcff38';ctx.fill();
    ctx.beginPath();for(let [x,y] of points(0))ctx.lineTo(x,y);
    ctx.strokeStyle='#ffd779';ctx.lineWidth=2;ctx.stroke();
   }
   obs.boxes.forEach(([l,a,r,b,s],j)=>{
    const col=j===obs.hit?.index?'#ffcd64':'#a7c0d2';
    ctx.strokeStyle=col;ctx.lineWidth=1.4;ctx.strokeRect(l,a,r-l,b-a);
    const m=obs.candidates?.find(p=>p.index===j),lead=j===obs.hit?.index;
    const title=m?(lead?'LEAD ':'ID ')+m.track:'CAR '+fmt(s,2);
    const x=Math.max(0,Math.min(574,lead?l:r-60)),y=Math.min(342,Math.max(0,m&&!lead?b+2:a-18));
    ctx.fillStyle='#101824ec';ctx.fillRect(x,y,60,16);
    ctx.font='bold 11px Consolas';ctx.fillStyle=col;ctx.fillText(title,x+6,y+12);
   });
  }).catch(()=>{if(drawKey===token)message('相机帧加载失败')});
 }
 function lanePanel(t,f,obs){
  const i=Math.round(t*50),p=data.path[i],fit=obs?.fit;
  const k=f.curvature*1000,dir=Math.abs(k)<.15?'直行':k>0?'右转':'左转';
  $('vCaption').textContent=fmt(f.v*3.6,0)+' km/h　·　'+dir+'　·　曲率 '+fmt(k,2)+' / km　·　'+(p.margin<=0?'已压线':f.source===2?'等待标线':'视觉转向');
  ui.metrics([['中心偏差 · 真值',fmt(p.offset,2),'m'],['压线余量 · 真值',fmt(p.margin,2),'m'],
   ['配对行数',fit?.pairs??'—',''],['观测年龄',obs?fmt((t-obs.a)*1000,0):'—','ms'],
   ['估计车道宽',fmt(fit?.width,2),'m'],['目标曲率',fmt(f.desiredCurvatureInvM*1000,2),'/km']]);
  $('reason').textContent=f.source===2?(obs?'标线缺失或结果超时，目标曲率归零。':'等待首次识别。'):
    '青色为模型分割，金线为拟合中心。下方曲线中，压线余量低于零表示车身越过标线内缘。';
  if(data.cfg.event){
   const valid=f.source!==2,hit=valid?obs?.hit:null;
   const label=hit?'跟车 #'+hit.track:valid?(data.cfg.event==='solo'?'原车道复测':'巡航'):'等待有效标线';
   const reason=obs?.identity==='lost'?'原车道身份丢失，拒绝重新认领邻道。':!valid?'当前没有可用的双侧标线测量。':hit?
    '跟车 #'+hit.track+'，估计接近速度 '+fmt(hit.closing)+' m/s。'+
    (obs.audit?'事后匹配到'+(data.cfg.world?'车辆 '+(obs.audit.actor+1):obs.audit.actor?'蓝车':'橙车')+'。':'事后匹配不确定。'):'未选中跟车目标。';
   $('vCaption').textContent=fmt(f.v*3.6)+' km/h　·　'+dir+'　·　'+label+'　·　'+fmt(f.desiredAccelMps2)+' m/s²';
   $('reason').textContent=(f.contact?'发生模拟碰撞。':p.margin<=0?'已压线。':'')+reason+
     (obs?'　交付 '+fmt(obs.b,2)+' s。':'');
   ui.metrics([['压线余量 · 真值',fmt(p.margin,2),'m'],['中心偏差 · 真值',fmt(p.offset,2),'m'],
    ['视觉净距',fmt(hit?.gap,2),'m'],['观测年龄',obs?fmt((t-obs.a)*1000,0):'—','ms'],
    ['当前曲率',fmt(k,2),'/km'],['当前加速度',fmt(f.accel,2),'m/s²']]);
  }
  const g=$('vRoad').getContext('2d'),total=data.path.length;
  const coords=(j,x)=>[23+632*j/(total-1),84+(x-data.cfg.bend)*3.65];
  g.clearRect(0,0,680,166);
  for(let layer=0;layer<3;layer++){
   g.beginPath();
   for(let j=0;j<(layer===2?i+1:total);j+=2)g.lineTo(...coords(j,layer===2?data.frames[j][0]:data.path[j].centre));
   g.strokeStyle=['#9fb6c9','#253c4f','#5aecc3'][layer];g.lineWidth=[17,13,5][layer];g.stroke();
  }
  g.beginPath();g.arc(...coords(i,f.x),8,0,2*Math.PI);g.fillStyle=p.margin<=0?'#ff7759':'#fcce75';g.fill();
  g.font='20px Microsoft YaHei';g.fillStyle='#d4e2ee';g.fillText('行驶轨迹  /  横向放大',18,25);
 }
 function show(t,f){
  if(!data||busy||!f)return;
  const tick=Math.round(t*50),obs=data.samples.findLast(o=>o.b<=tick/50+1e-9);
  if(view===2)ui.chase({...f,bend:data.cfg.bend,dashed:data.cfg.dashed,traffic:data.path?.[tick]?.traffic,world:data.cfg.world,time:t});else bitmap(id,obs);
  $('vTime').textContent=view===2?'3D  /  '+fmt(t,2)+' s':obs?'RGB  /  '+fmt(obs.a,2)+' s':'等待推理';
  if(data.path){lanePanel(t,f,obs);return}
  const state=f.contact?'模拟碰撞':f.edge?'越界':f.source===2?(obs?'观测不可用':'等待首帧'):f.desiredAccelMps2<-.1?'请求减速':f.desiredAccelMps2>.1?'请求加速':'保持车速';
  $('vCaption').textContent=fmt(f.v*3.6)+' km/h　 ·　'+state+'　 ·　'+fmt(f.desiredAccelMps2)+' m/s²';
  const hit=obs?.hit;
  ui.metrics([['视觉净距 · 采样时',fmt(hit?.gap,2),'m'],['真值净距 · 采样时',fmt(obs?.truthGap,2),'m'],
   ['检测得分',fmt(hit?.score,2),''],['观测年龄',obs?fmt((t-obs.a)*1000,0):'—','ms'],
   ['PC 推理与后处理',fmt(obs?.pcMs,0),'ms'],['横向估计',fmt(hit?.x,2),'m']]);
  $('reason').textContent=(!obs?'本次观测完成前，控制器看不到图像结果。':
    !hit?(obs.masked?'镜头遮挡，无有效测量。':'无可用框，测距缺失。'):
    f.source===2?'观测已超时。':Math.abs(hit.x)>=2.15?'目标在跟车范围外。':'目标进入跟车范围，估计接近速度 '+fmt(hit.closing)+' m/s。')+
    (obs?'　交付 '+fmt(obs.b,2)+' s。青色为车道候选。':'');
 }
 async function select(runid,position){
  const token=++epoch;
  ui.pause();message('');
  const result=await api(runid+'/run.json');
  if(token!==epoch||!active)return;
  data=result;id=runid;
  $('vHistory').value=id;
  const s=data.score;
  $('vDesc').textContent=names[data.profile]+'　·　阈值 '+fmt(data.threshold,2)+'　·　'+(data.blind?'镜头遮挡':'正常画面');
  $('vEvents').replaceChildren();
  if(!data.path)$('vSummary').innerHTML='可测距 <b>'+s.usable+' / '+s.samples+'</b> 帧　平均误差 <b>'+fmt(s.rangeMAE,2)+'</b> m<br>最小净距　视觉 <b>'+outcome(s)+'</b>　真值输入 '+outcome(data.reference);
  if(data.path){
   const q=data.cfg;
   $('vDesc').textContent=names[data.profile]+' · '+fmt(q.speed*3.6,1)+' km/h · '+(q.dashed?'虚线':'实线')+' · '+(data.blind?'遮挡':'正常');
   $('vSummary').innerHTML='双线拟合 <b>'+s.usable+' / '+s.samples+'</b>　最大偏差 <b>'+fmt(s.maxError,2)+'</b> m<br>视觉转向 '+(s.firstExit===null?'<b>未压线</b>':'<b class="warn">'+fmt(s.firstExit,2)+' s 压线</b>')+
    (q.event?'　'+(s.contact!==null?'<b class="warn">碰撞</b>':q.event==='solo'?'恒速复测':'最小净距 <b>'+fmt(s.gap,2)+'</b> m'):'　关闭后 '+fmt(data.reference.firstExit,2)+' s 压线');
   if(q.event){
    $('vEvent').value=q.world?'merge':q.event;
    if(q.world){
     const a=document.createElement('a');a.href='/studio.html#'+id;
     a.textContent='编辑此场景 ↗';a.style.color='#68edc3';$('vDesc').append('　',a);
    }
    const link=(at,label)=>{
     if(!Number.isFinite(at)||at>s.stop||at<0)return;
     const b=document.createElement('button');b.textContent=label+' '+fmt(at,2)+'s';
     b.onclick=()=>ui.jump(at);$('vEvents').append(b);
    };
    let old=0;
    for(const o of data.samples){
      if(!o.hit)continue;
      if(old&&old!==o.hit.track&&$('vEvents').childElementCount<2)link(Math.ceil(o.b*50-1e-8)/50,'切换目标');
      old=o.hit.track;
    }
    if(s.peakDecel>.1)link(data.frames.findIndex(f=>f[5]===-s.peakDecel)/50,'最大减速');
    link(s.firstExit,'压线');link(s.contact,'碰撞');link(s.outside,'驶离道路');link(s.work,'进入施工区');
    const action={cut:'切入',pass:'超车',return:'回道',exit:'驶出',brake:'制动'};
    for(const [tick,car,event] of (s.events||[]).slice(0,4))link(tick/50,'#'+(car+1)+action[event]);
   }
   $('vSpeed').value=q.speed;$('vShape').value=q.bend;$('vDash').checked=q.dashed;
  }
  $('vLog').href='/vision/'+id+'/perception.jsonl';
  display('vLog',true);lock(false);
  $('vScene').value=data.cfg.scene;
  $('vProfile').value=data.profile==='custom'&&!times.length?'five':data.profile;
  $('vThreshold').value=data.threshold;$('vBlind').checked=data.blind;
  if(data.profile==='five')$('vDelay').value=Math.round(1000*data.cfg.times[0][1]);
  controls();
  ui.load(result,Math.min(position??(data.blind?4.5:data.cfg.event==='merge'?4.8:data.path?7.6:4.4),s.stop));
 }
 async function list(prefer){
  const rows=await api('runs');if(!active)return;
  const sel=$('vHistory');sel.replaceChildren();
  for(let [i,r] of rows.entries()){
   const label=r.bend?((r.bend>0?'右':'左')+'起 S 弯 '+(Math.abs(r.bend)>10?'急弯 ':'' )+(r.dashed?'虚线':'')):names[r.scene];
   const weather={day:'晴天',night:'夜晚',rain:'降雨',fog:'浓雾',glare:'逆光'};
   const scene=r.event==='studio'?'编辑器 · '+(r.source||weather[r.weather]):events[r.event]||label;
   sel.add(new Option('#'+String(rows.length-i).padStart(2,'0')+'　'+scene+' · '+names[r.profile]+(r.blind?' · 遮挡':''),r.id));
  }
  const desired=location.hash==='#vision'?'cut':location.hash==='#bend'?'bend':'joint';
  const choice=prefer||id||location.hash.match(/^#run-(\d{19})$/)?.[1]||rows.findLast(r=>r.scene===desired&&r.profile==='five'&&!r.blind&&(!r.event||r.event==='merge'))?.id||rows[0]?.id;
  if(choice)await select(rows.some(r=>r.id===choice)?choice:rows[0].id);
  else{
   lock(false);display('vLog',false);display('vConfig',true);
   message('选择场景并运行首个视觉实验。');
  }
 }
 async function track(state){
  if(!active)return;
  if(state.status==='running'){
    job=state.id;lock(true);
    $('vCount').textContent=state.count?'推理中　'+state.count+' / '+state.total:'加载相机与模型…';
    $('vProgress').value=state.count/(state.total||1);
    $('vTime').textContent='LIVE  /  '+fmt(state.obs?.a,2)+' s';
    $('vCaption').textContent='正在计算闭环轨迹　·　实时预览采样帧';
    if(state.obs)bitmap(job,state.obs,true);
    clearTimeout(timer);
    timer=setTimeout(()=>api('status').then(track).catch(fail),350);
    return;
  }
  const finished=job&&job===state.id;job='';
  if(finished&&state.status==='done')await list(state.id);
  else {
    await list();
    if(finished)message(state.status==='error'?state.error:'任务已停止，保留上次完成的实验。');
  }
 }
 function controls(){
   const bend=$('vScene').value==='bend',joint=$('vScene').value==='joint';
   display('vEvent',joint);
   $('vSpeedTitle').textContent=joint&&$('vEvent').value!=='solo'?'巡航速度':'固定车速';
   display('vBend',bend||joint);
   $('vThreshold').closest('.range').hidden=bend;
   $('vKmh').textContent=fmt(+$('vSpeed').value*3.6,1)+' km/h';
   $('vDelay').closest('.range').hidden=$('vProfile').value!=='five';
   $('vDelayNum').textContent=$('vDelay').value+' ms';
   $('vThresholdNum').textContent=fmt(+$('vThreshold').value,2);
 }
 $('vConfig').oninput=controls;
 $('vNew').onclick=()=>{
   const open=$('vConfig').hidden;display('vConfig',open);
   $('vNew').textContent=open?'收起设置':'＋ 新实验';
   if(open&&times.length){$('vProfile').value='custom';controls()}
 };
 $('vConfig').onsubmit=async e=>{
   e.preventDefault();ui.pause();lock(true);message('');layer(0);bitmap('',null);
   const profile=$('vProfile').value;
   const opts={scene:$('vScene').value,profile,blind:$('vBlind').checked,threshold:+$('vThreshold').value,delay:+$('vDelay').value};
   if(profile==='custom')opts.times=times;
   if(opts.scene==='bend'||opts.scene==='joint')Object.assign(opts,{bend:+$('vShape').value,laneSpeed:+$('vSpeed').value,dashed:$('vDash').checked});
   if(opts.scene==='joint')opts.event=$('vEvent').value;
   try{
     const task=await api('start',opts);job=task.id;
     await track(task);
   }catch(e){fail(e)}
 };
 $('vCancel').onclick=()=>api('start',{cancel:job}).catch(fail);
 $('vHistory').onchange=()=>select($('vHistory').value).catch(fail);
 ['vOverlay','vRaw','vChase'].forEach((k,i)=>$(k).onclick=()=>layer(i));
 return {
  async enter(custom){
   active=true;times=custom;drawKey='';view=0;
   let o=$('vProfile').querySelector('option[value=custom]');o.disabled=!times.length;
   o.textContent=times.length?'当前回放选段 · 实测时序':'回放选段 · 先注入时序';
   for(let k of ['flip','fast'])$('vProfile').querySelector('option[value='+k+']').disabled=!$('profile').querySelector('option[value='+k+']');
   layer(0);ui.lock(true);
   try{await track(await api('status'))}catch(e){fail(e)}
  },
  exit(){active=false;epoch++;clearTimeout(timer);ui.lock(false)},
  show,cycle(){if(!busy)layer((view+1)%3)},
  download(){if(id&&!busy){let a=document.createElement('a');a.href='/vision/'+id+'/run.json';a.download='RoadLab-Vision-'+id+'.json';a.click()}},
 };
}
