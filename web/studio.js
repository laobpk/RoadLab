import {makeScene} from './scene.js';
import {setupMining} from './mining.js';
const $=id=>document.getElementById(id),draw=makeScene($('view'));
const weather=['day','night','rain','fog','glare'],labels=['晴天','夜晚','降雨','浓雾','逆光'];
const color=['#ff942f','#469dff','#f95a6a','#f4e1b7','#16b999','#927add','#97aec4'];
const car=(lane,s,v,role='stay',at=4)=>({lane,s,v,role,at});
const base={version:1,bend:6,dashed:false,speed:16,branch:'exit',junction:50,tunnel:170,work:260,weather:'day',
 cars:[car(0,51,15,'brake',5),car(1,23,13,'exit'),car(-1,18,23),car(0,105,18)]};
const presets=[base,{...base,bend:-5,weather:'rain',branch:'fork',dashed:true,speed:11,cars:[car(0,24,20,'auto'),car(0,43,9),car(1,14,17,'exit')]},
 {...base,weather:'night',work:115,tunnel:200,branch:'none',bend:4,cars:[car(1,18,15,'cut',2),car(-1,35,19),car(0,58,14)]},
 {...base,work:0,tunnel:0,branch:'none',bend:0,cars:[]}];
let world,selected=0,keys=[],times=[],data,playing=false,t=0,cam=0,job='',revision=0,timer,preset=0,dirty=true,valid=false;
const txt=(id,v)=>$(id).textContent=v;
const fail=e=>txt('error',e.message||e);
const fields=['bend','dashed','speed','branch','junction','work','tunnel','egoLane'],actor=['lane','s','role','v','at'];
const modes={cruise:'巡航',follow:'跟车',stop:'接近施工区',park:'停车等待',pass:'向左超车',bypass:'施工绕行',hold:'保持借道',return:'返回原道',abort:'取消变道'};
const drivers={plan:'自主决策',follow:'仅跟车',cruise:'恒速对照'};
let policy='cruise',cases=[];
function selectPolicy(p){
 policy=Object.hasOwn(drivers,p)?p:'cruise';
 for(const b of $('policies').children)b.classList.toggle('on',policy===b.dataset.policy);
}
for(const b of $('policies').children)b.onclick=()=>{
 play(false);keys=[];selectPolicy(b.dataset.policy);schedule();
};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const active=(el,i)=>Array.from(el.children).forEach((b,j)=>b.classList.toggle('on',i===j));
async function api(path,payload){
 const res=await fetch('/'+path,payload===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!res.ok)throw Error(res.status===400?await res.json():'本地服务请求失败 '+res.status);
 return res.json();
}
function tab(i){
 active(document.querySelector('nav'),i);
 document.querySelectorAll('.pane').forEach((p,j)=>p.hidden=i!==j);
 if(i===2)historyList().catch(fail);
}
function choose(i){
 selected=i;const c=world.cars[i];
 $('car').hidden=!c;$('remove').disabled=!c;$('add').disabled=world.cars.length>=12;
 $('vehicles').replaceChildren();
 world.cars.forEach((v,j)=>{
   const b=document.createElement('button');b.textContent='● '+(j+1);
   b.style.color=color[j]||color[2+(j-2)%5];b.classList.toggle('on',j===i);
   b.onclick=()=>choose(j);$('vehicles').append(b);
 });
 if(c){
   for(const k of actor)$(k).value=c[k];
   $('trigger').hidden=!['brake','cut'].includes(c.role);
 }
 map();
}
function sync(){
 for(const k of fields)if(k==='dashed')$(k).checked=world[k];else $(k).value=world[k];
 $('junction').disabled=world.branch==='none';
 txt('shape',world.bend+' m');txt('rate',(3.6*world.speed).toFixed(1)+' km/h');
 active($('weather'),weather.indexOf(world.weather));choose(selected);
 const src=world.source;
 txt('source',src?src.name+' · '+src.time.toFixed(2)+' s · '+src.reason+' · '+(src.estimated?src.estimated+' 辆估算':'示例车流'):'');
}
function play(on){
 playing=on;txt('play',on?'Ⅱ 暂停':'▶ 播放');if(on&&t>=20)t=0;
}
function seek(v){t=clamp(v,0,20);dirty=true}
function documentData(){return {world,keys,policy,times,profile:$('profile').value}}
function remember(){
 try{localStorage.setItem('roadlab.studio',JSON.stringify(documentData()))}catch{}
}
function schedule(delay=0){
 const token=++revision;clearTimeout(timer);valid=false;
 $('run').disabled=!job;$('save').disabled=$('report').disabled=true;
 timer=setTimeout(async()=>{
  try{
    const d=await api('studio',{world,keys,policy});
    if(token!==revision)return;
    data=d;world=d.world;valid=true;
    $('save').disabled=$('report').disabled=false;$('run').disabled=false;
    remember();events();dirty=true;txt('error','');
  }catch(e){if(token===revision){play(false);fail(e)}}
 },delay);
}
function load(d,n=4){
 if(!d?.world||!Array.isArray(d.world.cars)||d.world.cars.length>12||!Array.isArray(d.keys||[])||
    (d.profile==='custom'&&!d.times?.length))throw Error('场景格式无效');
 play(false);seek(0);selected=0;world=structuredClone(d.world);keys=d.keys||[];times=d.times||[];
 $('profile').querySelector('[value=custom]').disabled=!times.length;
 world.egoLane??=0;
 selectPolicy(d.policy||'cruise');
 $('profile').value=d.profile||'five';$('preset').value=n;if(n!==4)preset=n;
 sync();schedule();
}
async function restore(d){
 if(!['five','fast','flip','custom'].includes(d.profile||'five')||!Array.isArray(d.times||[])||
    (d.times||[]).some((f,i)=>!Array.isArray(f)||f.length!==2||!f.every(Number.isFinite)||
      f[0]<0||f[0]>20||f[1]<f[0]||f[1]>f[0]+3600||(i>0&&(f[0]<=d.times[i-1][0]||f[1]<d.times[i-1][1]))))
    throw Error('时序数据无效');
 const parsed=await api('studio',{world:d.world,keys:d.keys||[]});
 load({...d,world:parsed.world});
}
function change(){
 play(false);keys=[];seek(0);$('preset').value=4;sync();schedule(95);
}
for(const k of [...fields,...actor]){
 const el=$(k);
 el[el.type==='range'?'oninput':'onchange']=()=>{
   const obj=fields.includes(k)?world:world.cars[selected];
   obj[k]=k==='dashed'?el.checked:['branch','role'].includes(k)?el.value:Number(el.value);
   if(k==='branch'&&obj.branch==='none')world.cars.forEach(c=>{if(c.role==='exit')c.role='stay'});
   change();
 };
}
function presetLoad(n){load(n>=5?cases[n-5]:{world:presets[n]},n)}
$('preset').onchange=e=>presetLoad(+e.target.value);
$('reset').onclick=()=>presetLoad(preset);
$('profile').onchange=remember;
$('remove').onclick=()=>{world.cars.splice(selected,1);selected=Math.max(0,selected-1);change()};
$('add').onclick=()=>{
 let s=30;while(world.cars.some(c=>c.lane===0&&Math.abs(c.s-s)<10))s+=14;
 selected=world.cars.push(car(0,s,16,'auto'))-1;tab(0);change();
};
Array.from(document.querySelectorAll('nav button')).forEach((b,i)=>b.onclick=()=>tab(i));
Array.from($('weather').children).forEach((b,i)=>b.onclick=()=>{world.weather=weather[i];change()});
Array.from($('cams').children).forEach((b,i)=>b.onclick=()=>{cam=i;active($('cams'),i);dirty=true});
$('play').onclick=()=>play(!playing);
$('start').onclick=()=>{play(false);seek(0)};
$('auto').onclick=()=>{keys=[];schedule()};
$('time').oninput=e=>{play(false);seek(e.target.value/25)};
const down=new Set();
function manual(){
 const tick=Math.round(t*50);
 keys=keys.filter(k=>k[0]<tick);
 keys.push([tick,down.has('d')-down.has('a'),down.has('w')-down.has('s')]);
 schedule();
}
window.onkeydown=e=>{
 if(e.repeat||e.target.type==='number'||e.target.tagName==='TEXTAREA')return;
 const k=e.key.toLowerCase();
 if(k===' '){e.preventDefault();play(!playing)}
 if(['a','d','w','s'].includes(k)){down.add(k);play(true);manual()}
};
window.onkeyup=e=>{if(down.delete(e.key.toLowerCase()))manual()};
window.onblur=()=>{if(down.size){down.clear();manual()}};
function events(){
 const root=$('events');root.replaceChildren();
 const names={brake:'制动',pass:'超车',return:'回道',exit:'驶出',cut:'切入'};
 function link(at,label,style=''){
   let b=document.createElement('button');b.textContent=at.toFixed(2)+'s　'+label;
   b.className=style;b.onclick=()=>{play(false);seek(at)};root.append(b);
 }
 const timeline=data.events.map(([i,j,type])=>[i/50,'#'+(j+1)+' '+names[type]]);
 for(const [tick,mode] of data.transitions)timeline.push([tick/50,modes[mode],'action']);
 if(keys.length)timeline.push([keys[0][0]/50,'手动接管']);
 const score=data.score,issues=[];
 for(const [k,label] of Object.entries({outside:'驶离道路',work:'进入施工区',contact:'碰撞'})){
  if(score[k]!=null){timeline.push([score[k],label,'issue']);issues.push(label)}
 }
 for(const entry of timeline.sort((a,b)=>a[0]-b[0]))link(...entry);
 txt('outcome','20 s　·　纵向 '+score.distance.toFixed(1)+' m　·　峰值减速 '+score.peakDecel.toFixed(1)+' m/s²　·　'+(issues.join(' / ')||'未碰撞或越界'));
 if(!root.childElementCount)root.textContent='当前预览无事件';
}
function radar(w,s,x,traffic){
 const g=$('radar').getContext('2d');
 const pos=z=>165+(z-s)*3.45;
 g.clearRect(0,0,480,144);
 g.strokeStyle='#74879a';g.lineWidth=2;g.setLineDash([10,9]);
 for(const y of [50,94]){g.beginPath();g.moveTo(0,y);g.lineTo(480,y);g.stroke()}
 if(w.work){g.fillStyle='#ff8045';for(let i=0;i<15;i++)g.fillRect(pos(w.work+i*3),102,7,27)}
 function car(x,z,col){
   const dx=x-w.bend*(1-Math.cos(z/38));
   g.fillStyle=col;g.beginPath();g.roundRect(pos(z)-10,66+dx*12,20,12,3);g.fill();
 }
 traffic.forEach((q,i)=>car(q.x,q.s,color[i]||color[2+(i-2)%5]));
 car(x,s,'#63ebc0');
}
function render(){
 const [x,s,v,yaw,accel,curvature,outside,work,contact,cars]=data.frames[Math.round(t*25)],w=data.world;
 const traffic=cars.map(([x,s,yaw,brake])=>({x,s,yaw,brake}));
 const plan=data.decisions[Math.round(t*25)];
 draw({x,s,yaw,accel,curvature,tx:0,ts:0,tyaw:0,traffic,bend:w.bend,dashed:w.dashed,world:w,time:t,plan},cam,!!plan);
 $('decision').hidden=$('nearby').hidden=!plan;
 if(plan)radar(w,s,x,traffic);
 if(plan){
   txt('driver','仿真地图 + 周边车流   /   10 Hz');
   txt('intent',modes[plan.mode]);txt('reason',plan.reason);
   txt('target','评估 '+['左道','中道','右道'][plan.target+1]);
   for(const k of ['front','rear'])txt(k,(k==='front'?'前 ':'后 ')+(plan[k]==null?'—':plan[k].toFixed(1)+' m'));
 }
 txt('km',Math.round(v*3.6));txt('dist',s.toFixed(1)+' m');
 txt('warning',contact?'模拟碰撞':work?'进入施工区':outside?'驶离道路':'');
 txt('stamp',t.toFixed(2)+' / 20 s');$('time').value=Math.round(t*25);
 txt('mode',keys.some(k=>k[0]<=t*50)?'手动接管':drivers[data.policy]);$('auto').disabled=!keys.length;
}
let last=0;
function loop(now){
 if(playing){seek(t+Math.min(.12,(now-last)/1000));if(t>=20)play(false)}
 if(data&&dirty){render();dirty=false}
 last=now;requestAnimationFrame(loop);
}
const canvas=$('map'),ctx=canvas.getContext('2d');
const px=s=>28+(s+40)*(canvas.clientWidth-55)/390,py=l=>61+28*l;
function map(){
 if(!world)return;
 const width=canvas.clientWidth;canvas.width=width*2;canvas.height=236;ctx.scale(2,2);
 ctx.fillStyle='#202d3a';ctx.fillRect(16,19,width-32,84);
 ctx.fillStyle='#9eb2c5';ctx.font='11px Consolas';ctx.textAlign='center';
 for(const s of [-40,0,50,100,150,200,250,300,350])ctx.fillText(s,px(s),13);
 ctx.strokeStyle='#607081';ctx.setLineDash([7,7]);
 for(const y of [47,75]){ctx.beginPath();ctx.moveTo(16,y);ctx.lineTo(width-16,y);ctx.stroke()}
 if(world.tunnel){ctx.fillStyle='#66d3ff22';ctx.fillRect(px(world.tunnel),19,px(64)-px(0),84)}
 if(world.work){ctx.fillStyle='#ff924364';ctx.fillRect(px(world.work),75,px(45)-px(0),28)}
 if(world.branch!=='none'){ctx.fillStyle='#70ebd0';ctx.fillText('↘',px(world.junction),115)}
 function dot(s,l,c,label,sel){
   const x=px(s),y=py(l);ctx.fillStyle=c;
   ctx.beginPath();ctx.roundRect(x-11,y-8,22,16,4);ctx.fill();
   if(sel){ctx.setLineDash([]);ctx.strokeStyle='white';ctx.lineWidth=1.7;ctx.stroke()}
   ctx.fillStyle='#101d29';ctx.font='bold 11px Consolas';ctx.fillText(label,x,y+4);
 }
 dot(0,world.egoLane,'#63ebc0','E',false);
 world.cars.forEach((c,i)=>dot(c.s,c.lane,color[i]||color[2+(i-2)%5],i+1,i===selected));
}
let drag=false;
canvas.onpointerdown=e=>{
 const i=world.cars.findIndex(c=>Math.abs(px(c.s)-e.offsetX)<13&&Math.abs(py(c.lane)-e.offsetY)<11);
 if(i<0)return;
 tab(0);choose(i);drag=true;canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
 if(!drag)return;
 const c=world.cars[selected];c.s=clamp(Math.round((e.offsetX-28)*390/(canvas.clientWidth-55)-40),-40,350);
 c.lane=clamp(Math.round((e.offsetY-61)/28),-1,1);sync();
};
canvas.onlostpointercapture=()=>{if(drag){drag=false;change()}};
window.onresize=()=>{map();dirty=true};
function download(obj,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
 a.download='RoadLab-'+name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
$('save').onclick=()=>download(documentData(),world.weather);
$('report').onclick=()=>download({...documentData(),...data,frameHz:25,tickHz:50},policy+'-trace');
$('open').onclick=()=>$('file').click();
$('file').onchange=async e=>{
 try{const file=e.target.files[0];if(file)await restore(JSON.parse(await file.text()))}
 catch(err){fail(err)}finally{e.target.value=''}
};
function fromLog(k,f){
 const w=structuredClone(base);
 if(f.cars.length)w.cars=f.cars;
 w.source={...f.source,estimated:f.cars.length};
 if(k==='night')w.weather='night';
 if(k==='works')w.work=95;
 load({world:w,times:f.times,profile:f.times.length?'custom':'five'});tab(0);
}
function summary(s){
 const hazards=[['firstExit','压线'],['contact','碰撞'],['work','进入施工区'],['outside','驶离道路']]
   .filter(([key])=>s[key]!=null).map(([key,label])=>s[key].toFixed(2)+'s '+label);
 return '双线 '+s.usable+'/'+s.samples+' · 偏差峰值 '+s.maxError.toFixed(2)+' m · 峰值减速 '+s.peakDecel.toFixed(1)+' m/s² · '+
   (hazards.join(' / ')||'无越界或碰撞');
}
async function openRun(id){
 const d=await api('vision/'+id+'/run.json');
 const fixed=d.cfg.times.length===101&&d.cfg.times.every(([a,b],i)=>a===i/5&&Math.abs(b-a-.2)<1e-6);
 load({world:d.cfg.world,profile:fixed?'five':'custom',times:fixed?[]:d.cfg.times});tab(0);
}
async function historyList(){
 const rows=(await api('vision/runs')).filter(r=>r.event==='studio'),root=$('history');
 root.replaceChildren();if(!rows.length)root.textContent='尚无已完成的实验';
 for(const [i,r] of rows.entries()){
  const node=document.createElement('div');node.className='entry';
  const title=document.createElement('b');title.textContent='#'+(rows.length-i)+'　'+labels[weather.indexOf(r.weather)]+' · '+(r.source||'自建')+' · '+(r.speed*3.6).toFixed(1)+' km/h';
  const sub=document.createElement('small');sub.textContent=summary(r.score);
  const link=document.createElement('a');link.href='/#run-'+r.id;link.textContent='打开回放 ↗';
  const b=document.createElement('button');b.textContent='恢复场景';b.onclick=()=>openRun(r.id).catch(fail);
  const row=document.createElement('div');row.className='row';row.append(b,link);
  node.append(title,document.createElement('br'),sub,row);root.append(node);
 }
}
async function poll(state){
 const busy=state.status==='running';
 job=busy?state.id:'';
 $('progress').hidden=!busy;$('progress').value=state.count/(state.total||1);
 txt('run',busy?'停止实验':'运行视觉闭环 ↗');$('run').disabled=!busy&&!valid;
 if(busy){
   txt('status','视觉推理中　'+state.count+' / '+(state.total||'…')+'　·　使用启动时的场景快照');
   setTimeout(()=>api('vision/status').then(poll).catch(fail),600);return;
 }
 if(state.status==='done'){
   const d=await api('vision/'+state.id+'/run.json');
   txt('status','本次实验　'+summary(d.score));$('result').href='/#run-'+state.id;$('result').hidden=false;
   await historyList();
 }else txt('status',state.error||'实验已停止');
}
$('run').onclick=async()=>{
 try{
   $('result').hidden=true;
   const opts=job?{cancel:job}:{scene:'joint',world,profile:$('profile').value,times,delay:200};
   const state=await api('vision/start',opts);
   if(!opts.cancel)await poll(state);
 }catch(e){fail(e)}
};
async function boot(){
 requestAnimationFrame(loop);
 setupMining(fromLog,fail).catch(fail);
 const id=location.hash.slice(1);
 try{
   cases=await api('decision-cases');
   for(const [i,c] of cases.entries())$('preset').add(new Option('0'+(i+5)+'　'+c.name,i+5),$('preset').querySelector('[value="4"]'));
   const idx=cases.findIndex(c=>c.id===id);
   if(idx>=0)presetLoad(idx+5);
   else if(/^\d{19}$/.test(id))await openRun(id);
   else if(localStorage.getItem('roadlab.studio'))await restore(JSON.parse(localStorage.getItem('roadlab.studio')));
   else load({world:base},0);
 }catch(e){load({world:base},0);txt('status','未能恢复场景，已载入预设。'+e.message)}
 const status=await api('vision/status');if(status.status==='running')poll(status);
}
window.addEventListener('hashchange',()=>{
 const key=location.hash.slice(1),idx=cases.findIndex(c=>c.id===key);
 if(idx>=0)presetLoad(idx+5);
 else if(/^\d{19}$/.test(key))openRun(key).catch(fail);
});
boot().catch(fail);
