const $=id=>document.getElementById(id), keys=['a','b'];
const cases={wait:'后车逼近',pass:'主动超车',bypass:'施工绕行',stop:'邻道堵塞',solid:'实线跟车',studio:'编辑器当前场景'};
const cameras={front:'前视',rear:'后视',left:'左侧',right:'右侧',all:'全部通道'};
const kinds={drop:'断流',freeze:'画面冻结',pulse:'间歇丢帧',clean:'正常供帧'};
const modes={cruise:'巡航',follow:'跟车',stop:'减速',park:'停稳',pass:'向左超车',bypass:'绕行',hold:'借道',return:'回原道',abort:'撤回变道'};
const colors={a:'#ffba72',b:'#63ebc0'}, panels={};
const offline=window.roadlabReplay;
if(offline){
 for(const el of document.querySelectorAll('header a:not(#download), #config, #history'))el.hidden=true;
 document.querySelector('header small').textContent='离线回放　/　0.9';
}
const sec=t=>t==null?'未发生':Number(t.toFixed(2)).toFixed(Math.round(t*10)!==t*10?2:1)+' s';
const fault=c=>c.kind==='clean'?kinds.clean:cameras[c.camera]+kinds[c.kind]+'　'+(c.start/5).toFixed(1)+'–'+(c.end/5).toFixed(1)+' s';
let data,run,frame=0,revision=0,loading=0,timer,playing=false,job='',cache=new Map(),speed=false;
for(const [id,map] of Object.entries({case:cases,kind:kinds,camera:cameras}))
 for(const [k,name] of Object.entries(map))$(id).add(new Option(name,k));
$('camera').value='rear';
for(const k of keys){
 const panel=$('panel').content.firstElementChild.cloneNode(true);panel.className=k;
 panels[k]=cls=>panel.querySelector('.'+cls);
 panels[k]('tag').textContent=k.toUpperCase();
 panels[k]('policy').textContent=k==='a'?'原策略 · 仅检查启动':'连续性检查 · 四路确认';
 document.querySelector('.pair').append(panel);
}
async function api(path,body){
 if(offline){
  if(path==='runs')return [{id:offline.id,cfg:offline.data.cfg}];
  if(path==='status')return {status:'idle'};
  return offline.data;
 }
 const r=await fetch('/faults/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 if(!r.ok)throw Error(r.status===400?await r.json():'实验请求失败 '+r.status);
 return r.json();
}
function fail(e){pause();$('error').hidden=false;$('error').textContent=e.message||String(e)}
function picture(f){
 if(!f.image)return null;
 if(!cache.has(f.image)){
  const img=new Image();img.src=offline?offline.images[f.image]:'/faults/'+run+'/'+f.image;
  cache.set(f.image,img.decode().then(()=>img));
 }
 return cache.get(f.image);
}
function views(g,f,img,n){
 g.fillStyle='#080f19';g.fillRect(0,0,1280,720);if(img)g.drawImage(img,0,0);
 f.views.forEach((boxes,j)=>{
  g.save();g.translate(j%2*640,Math.floor(j/2)*360);g.beginPath();g.rect(0,0,640,360);g.clip();
  const bad=f.stamps[j]!==n-1;
  if(bad){
   g.fillStyle='#160e18a6';g.fillRect(0,0,640,360);
   g.strokeStyle='#fb88741f';g.lineWidth=2;
   for(let x=-360;x<640;x+=28){g.beginPath();g.moveTo(x,360);g.lineTo(x+360,0);g.stroke()}
   g.textAlign='center';g.fillStyle=n?'#ffa99c':'#9daebf';g.font='bold 35px Microsoft YaHei';
   g.fillText(!n?'待交付':f.stamps[j]==null?'信号中断':'重复帧已丢弃',320,178);
   if(n){g.font='23px Consolas';g.fillText(f.stamps[j]==null?'NO FRAME':'STALE  '+(n-f.stamps[j])*200+' ms',320,222)}
  }else if($('boxes').checked){
   for(const [x,y,r,b,conf,axle] of boxes){
    g.strokeStyle=axle?'#ffdb8c':'#66ffd6';g.lineWidth=4;g.strokeRect(x,y,r-x,b-y);
   }
  }
  g.fillStyle='#07111fe0';g.fillRect(16,15,155,46);g.textAlign='left';g.fillStyle='white';g.font='bold 26px Microsoft YaHei';
  g.fillText(Object.values(cameras)[j],28,48);
  g.fillStyle=bad?'#ff9a88':'#6ce4c6';g.fillText(bad?'—':String(boxes.length),117,48);
  g.strokeStyle='#0a111b';g.lineWidth=8;g.strokeRect(0,0,640,360);g.restore();
 });
}
function bird(g,f,k){
 const s=12,mid=170,y0=422;
 g.fillStyle='#0b1520';g.fillRect(0,0,340,720);
 const [x,z,,yaw]=f.ego;
 const point=(d,r)=>{
  const dx=data.world.bend*(1-Math.cos((z+r)/38))+d-x;
  return [mid+s*(dx*Math.cos(yaw)-r*Math.sin(yaw)),y0-s*(r*Math.cos(yaw)+dx*Math.sin(yaw))];
 };
 g.beginPath();
 for(let r=-42;r<=48;r++)g.lineTo(...point(-5.4,r));
 for(let r=48;r>=-42;r--)g.lineTo(...point(5.4,r));
 g.fillStyle='#1d2c3a';g.fill();
 for(const d of [-5.4,-1.8,1.8,5.4]){
  g.beginPath();g.setLineDash(Math.abs(d)<2&&data.world.dashed?[15,16]:[]);
  for(let r=-42;r<=48;r++)g.lineTo(...point(d,r));
  g.strokeStyle='#5b6f84';g.lineWidth=2;g.stroke();
 }
 g.setLineDash([]);g.font='21px Consolas';g.fillStyle='#8ca2b8';
 for(let t=-20;t<=30;t+=10){
  const y=y0-s*t;
  g.fillText((t>0?'+':'')+t,6,y+6);
  g.fillRect(55,y,275,1);
 }
 const vehicle=([dx,dz],color,dash,own=false)=>{
  const a=mid+dx*s,b=y0-dz*s;
  g.setLineDash(dash?[8,5]:[]);g.lineWidth=dash?3:4;g.strokeStyle=color;
  if(own){
   g.fillStyle=color;g.fillRect(a-12,b-27,24,54);
   g.fillStyle='#173041';g.fillRect(a-9,b-16,18,9);g.fillRect(a-9,b+12,18,6);
  }else g.strokeRect(a-12,b-27,24,54);
 };
 if($('truth').checked)f.truth.forEach(p=>vehicle(p,'#edf2ff',true));
 f.tracks.forEach(p=>vehicle(p,'#5cdacb',false));
 vehicle([0,0],colors[k],false,true);
 const hit=data[k].score.contact;
 if(hit!=null&&f.t>=hit&&f.t<hit+.6){g.strokeStyle='#ff7e77';g.lineWidth=5;g.beginPath();g.arc(mid,y0,48,0,Math.PI*2);g.stroke()}
}
function chart(){
 const el=$('chart'),g=el.getContext('2d'),w=el.clientWidth,h=el.clientHeight;
 el.width=w*2;el.height=h*2;g.scale(2,2);
 const X=t=>52+(w-72)*t/10;
 const high=speed?Math.max(30,...keys.flatMap(k=>data[k].rows.map(f=>f.ego[2]*3.6))):5.4;
 const Y=v=>speed?h-25-v/high*(h-38):12+(v+high)/(high*2)*(h-37);
 for(const [i,f] of data.a.rows.entries())if(i&&f.good.includes(0)){
  g.fillStyle='#a54a524f';g.fillRect(X(f.t),6,Math.min(X(.2)-X(0)+.4,X(10)-X(f.t)),h-29);
 }
 g.font='12px Consolas';g.fillStyle='#98abbe';g.textAlign='right';
 for(const v of speed?[0,Math.round(high/2),Math.floor(high)]:[-3.6,0,3.6]){
  g.fillText(v,43,Y(v)+4);g.fillStyle='#465969';g.fillRect(X(0),Y(v),X(10)-X(0),1);g.fillStyle='#98abbe';
 }
 g.textAlign='center';
 for(let t=0;t<=10;t+=w<650?2:1)g.fillText(t+'s',X(t),h-5);
 for(const k of keys){
  g.strokeStyle=colors[k];g.lineWidth=k==='a'?4:2.5;g.setLineDash(k==='b'?[9,4]:[]);g.beginPath();
  for(const f of data[k].rows)g.lineTo(X(f.t),Y(speed?f.ego[2]*3.6:f.offset));
  g.stroke();g.setLineDash([]);
 }
 const pos=X(frame/5);
 g.fillStyle='#eff8ff';g.fillRect(pos-1,2,2,h-23);
 for(const k of keys){
  const f=data[k].rows[frame];g.fillStyle=colors[k];g.beginPath();g.arc(pos,Y(speed?f.ego[2]*3.6:f.offset),5,0,2*Math.PI);g.fill();
 }
}
async function seek(n){
 const rev=++revision;
 n=Math.min(50,Math.max(0,Math.round(n)));
 const pics=await Promise.all(keys.map(k=>picture(data[k].rows[n])));
 if(rev!==revision)return;
 frame=n;$('seek').value=n;$('stamp').textContent=(n/5).toFixed(1)+' / 10.0 s';
 keys.forEach((k,i)=>{
  const f=data[k].rows[n],p=panels[k];
  views(p('mosaic').getContext('2d'),f,pics[i],n);
  bird(p('over').getContext('2d'),f,k);
  p('mode').textContent=modes[f.plan.mode];
  p('reason').textContent=f.plan.reason;
  p('speed').textContent=(f.ego[2]*3.6).toFixed(1)+' km/h';
 });
 chart();$('replay').dataset.frame=n;
}
function pause(){clearTimeout(timer);playing=false;$('play').textContent='▶ 播放'}
function jump(n){pause();seek(n).catch(fail)}
async function play(){
 if(playing)return pause();
 playing=true;$('play').textContent='Ⅱ 暂停';
 if(frame===50)await seek(0);
 async function advance(){
  if(!playing)return;
  await seek(frame+1);
  if(frame===50)return pause();
  if(playing)timer=setTimeout(()=>advance().catch(fail),200/+$('rate').value);
 }
 timer=setTimeout(()=>advance().catch(fail),200/+$('rate').value);
}
function describe(){
 const c=data.cfg,s=data.a.score,t=data.b.score;
 $('eyebrow').textContent='采集区间　/　'+cases[c.case]+'　·　'+fault(c);
 const title=(v,k)=>v.contact!=null?k+' 在 '+sec(v.contact)+' 接触':k+' 未接触';
 $('headline').textContent=title(s,'A')+'，'+title(t,'B');
 $('context').textContent='异常画面 '+s.rejected.reduce((a,b)=>a+b,0)+' / 200　 ·　计算用时 '+data.seconds+' s';
 for(const k of keys){
  const p=panels[k],score=data[k].score;
  const flags=[['contact','接触'],['work','进入施工区'],['outside','越界']].filter(([key])=>score[key]!=null);
  p('result').textContent=flags.length?flags.map(([key,name])=>name+' '+sec(score[key])).join(' · '):'10 s 内未接触';
  p('result').classList.toggle('warn',flags.length>0);
  p('metrics').replaceChildren();
  for(const [label,value] of [['首次变道',sec(score.firstChange)],['缺帧或恢复期发起',score.firstBlindChange==null?'无':sec(score.firstBlindChange)],['纵向进度',score.distance.toFixed(1)+' m']]){
   const el=document.createElement('span'),b=document.createElement('b');b.textContent=value;el.append(label,b);p('metrics').append(el);
  }
 }
 const marks=[];
 if(c.kind!=='clean')marks.push([(c.start+1)/5,'异常交付']);
 if(t.recovered!=null)marks.push([t.recovered,'四路恢复']);
 for(const k of keys){
  const d=data[k];
  for(const [tick,mode] of d.events)if(['abort','pass','bypass','return'].includes(mode))marks.push([tick/50,k.toUpperCase()+' '+modes[mode]]);
  if(d.score.contact!=null)marks.push([d.score.contact,k.toUpperCase()+' 接触',true]);
 }
 $('marks').replaceChildren();
 for(const [time,name,em] of marks.sort((a,b)=>a[0]-b[0])){
  const b=document.createElement('button');b.textContent=sec(time)+'　'+name;
  b.onclick=()=>jump(Math.ceil(time*5));if(em)b.className='em';$('marks').append(b);
 }
 speed=c.camera==='front'&&c.kind!=='clean';
 setChart();
}
function setChart(){
 $('chartMode').textContent=speed?'车速 ⇄':'横向位置 ⇄';
 $('unit').textContent=speed?'km/h':'相对道路中心 · m';
 chart();
}
async function load(id){
 pause();const version=++loading;++revision;
 const next=await api(id+'/run.json');
 if(version!==loading)return;
 data=next;run=id;cache.clear();
 $('history').value=id;$('replay').hidden=false;$('empty').hidden=true;
 $('download').href=offline?URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})):'/faults/'+id+'/run.json';
 if(!offline)history.replaceState(null,'','#'+id);
 for(const k of ['case','camera','kind'])$(k).value=data.cfg[k];
 for(const k of ['start','end'])$(k).value=data.cfg[k]/5;
 describe();
 const t=data.a.score.contact??data.b.score.contact??(data.cfg.kind==='clean'?3:Math.min(10,data.cfg.start/5+1));
 await seek(Math.ceil(t*5));
}
async function list(preferred){
 const runs=await api('runs');
 $('history').replaceChildren();
 if(!runs.length){$('empty').hidden=false;$('replay').hidden=true;return}
 runs.forEach(({id,cfg},i)=>$('history').add(new Option('#'+(runs.length-i)+'　'+cases[cfg.case]+' · '+fault(cfg),id)));
 const found=runs.find(it=>it.id===preferred)??runs.find(it=>it.cfg.case==='wait'&&it.cfg.camera==='rear'&&it.cfg.kind==='drop'&&it.cfg.start===0&&it.cfg.end===20);
 await load((found||runs[0]).id);
}
async function poll(){
 const s=await api('status');
 if(s.status==='running'){
  job=s.id;$('job').hidden=false;$('config').disabled=true;
  document.querySelector('progress').value=s.count;
  $('count').textContent=s.count+' / 50';
  setTimeout(()=>poll().catch(fail),900);
 }else{
  $('job').hidden=true;$('config').disabled=false;
  if(job&&s.id===job&&s.status==='done')await list(job);
  if(job&&s.status==='error')fail(Error(s.error));
  job='';
 }
}
$('form').onsubmit=async e=>{
 e.preventDefault();$('warning').textContent='';
 try{
  const cfg={};
  for(const k of ['case','camera','kind'])cfg[k]=$(k).value;
  for(const k of ['start','end'])cfg[k]=Math.round(+$(k).value*5);
  if(cfg.case==='studio'){
   cfg.world=JSON.parse(localStorage.getItem('roadlab.studio')||'null')?.world;
   if(!cfg.world)throw Error('请先在场景编辑器保存场景');
  }
  if(cfg.start>=cfg.end)throw Error('终点须晚于起点');
  $('submit').disabled=true;
  const s=await api('start',cfg);
  job=s.id;$('settings').close();$('error').hidden=true;
  poll().catch(fail);
 }catch(e){$('warning').textContent=e.message}
 finally{$('submit').disabled=false}
};
$('cancel').onclick=()=>api('start',{cancel:job}).catch(fail);
$('config').onclick=()=>{pause();$('warning').textContent='';$('settings').showModal()};
$('close').onclick=()=>$('settings').close();
$('history').onchange=e=>load(e.target.value).catch(fail);
$('play').onclick=()=>play().catch(fail);
$('prev').onclick=()=>jump(frame-1);$('next').onclick=()=>jump(frame+1);
$('seek').oninput=e=>jump(+e.target.value);
$('chartMode').onclick=()=>{speed=!speed;setChart()};
$('chart').onpointerdown=e=>jump(50*(e.offsetX-52)/(e.target.clientWidth-72));
for(const k of ['boxes','truth'])$(k).onchange=()=>jump(frame);
window.addEventListener('resize',()=>{if(data)chart()});
window.addEventListener('hashchange',()=>{if(/^#[0-9]{19}$/.test(location.hash))load(location.hash.slice(1)).catch(fail)});
list(location.hash.slice(1)).then(poll).catch(fail);

