const $=id=>document.getElementById(id);
fetch('/faults/status').then(r=>document.querySelector('[data-faults]').hidden=!r.ok);
const modes={cruise:'巡航',follow:'跟车',stop:'接近施工区',park:'停车等待',pass:'向左超车',bypass:'施工绕行',hold:'保持借道',return:'返回原道',abort:'取消变道'};
const cameras=['前视','后视','左侧','右侧'],mint='#63ebc0',amber='#ffd184';
let data,id,frame=0,playing=false,revision=0,images=[],cases=[],job='',timer;
const atlas=$('atlas').getContext('2d'),bird=$('bird').getContext('2d');
const fail=e=>$('status').textContent=e.message||String(e);
async function api(path,body){
 const r=await fetch('/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 if(!r.ok)throw Error(r.status===400?await r.json():'请求失败 '+r.status);
 return r.json();
}
function pause(){playing=false;$('play').textContent='▶ 播放';clearTimeout(timer)}
function photo(i){
 if(!images[i]){
  const img=new Image();img.src='/bev/'+id+'/'+data.samples[i].image;
  images[i]=img.decode().then(()=>img);
 }
 return images[i];
}
function paintViews(f,img){
 const g=atlas;g.drawImage(img,0,0);
 for(const [i,boxes] of f.views.entries()){
  g.save();g.translate(i%2*640,Math.floor(i/2)*360);
  g.beginPath();g.rect(0,0,640,360);g.clip();
  const labels=[];
  if($('boxes').checked)for(const [l,t,r,b,score,source] of boxes){
    const c=source?amber:mint;
    g.lineWidth=2.5;g.strokeStyle=c;g.strokeRect(l,t,r-l,b-t);
    let y=Math.max(0,t-24);const x=Math.min(l,570);
    while(y>25&&labels.some(([u,v])=>Math.abs(u-x)<62&&Math.abs(v-y)<24))y-=25;
    labels.push([x,y]);
    g.fillStyle='#08131de8';g.fillRect(x,y,62,23);
    g.fillStyle=c;g.font='bold 16px Consolas';g.fillText(source?'AXLE':(score*100).toFixed()+'%',x+6,y+17);
  }
  g.fillStyle='#08131dea';g.fillRect(14,13,135,36);
  g.fillStyle='white';g.font='bold 19px Microsoft YaHei';g.fillText('0'+(i+1)+'   '+cameras[i],25,38);
  g.fillStyle=mint;g.fillText(boxes.length,119,38);
  g.lineWidth=6;g.strokeStyle='#101922';g.strokeRect(0,0,640,360);g.restore();
 }
}
function paintBird(f){
 const g=bird,c=g.canvas;
 c.width=Math.max(420,c.clientWidth*2);c.height=Math.max(540,c.clientHeight*2);
 const W=c.width,H=c.height,scale=H/104,mid=W/2;
 const x=u=>mid+u*scale,y=z=>H/2-z*scale;
 function line(x1,y1,x2,y2,col){
  g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.strokeStyle=col;g.stroke();
 }
 g.lineWidth=1.5;g.font='21px Consolas';
 for(let i=-50;i<=50;i+=10){
  line(0,y(i),W,y(i),'#213245');g.fillStyle='#8197ab';g.fillText(i,15,y(i)+7);
 }
 const [ex,s,,a]=f.ego;
 for(const edge of [-5.4,-1.8,1.8,5.4]){
  g.beginPath();g.setLineDash(Math.abs(edge)<2?[13,14]:[]);
  for(let i=-65;i<=65;i++){
    const dx=data.world.bend*(1-Math.cos((s+i)/38))+edge-ex;
    g.lineTo(x(dx*Math.cos(a)-i*Math.sin(a)),y(dx*Math.sin(a)+i*Math.cos(a)));
  }
  g.strokeStyle='#546e86';g.lineWidth=2;g.stroke();
 }
 function vehicle(u,z,col,outline=false){
  g.beginPath();g.roundRect(x(u)-scale,y(z)-scale*2.25,2*scale,4.5*scale,4);
  if(outline){g.setLineDash([6,5]);g.strokeStyle=col;g.lineWidth=3;g.stroke()}
  else{g.fillStyle=col;g.fill()}
 }
 for(const q of f.tracks){
   if(Math.abs(q.xy[1])>50)continue;
   vehicle(...q.xy,q.age>.4?'#489488':mint);
   const right=q.xy[0]>1.6;g.textAlign=right?'left':'right';g.fillStyle=mint;
   g.fillText('#'+q.id,x(q.xy[0])+(right?18:-18),y(q.xy[1])+6);
 }
 if($('truth').checked)for(const pt of f.truth)vehicle(...pt,amber,true);
 vehicle(0,0,'#f4f8ff');g.fillStyle='#213245';g.textAlign='center';g.fillText('↑',mid,y(0)+6);
}
async function show(n){
 if(!data)return;
 const token=++revision;
 frame=Math.max(0,Math.min(100,n));const f=data.samples[frame];
 const img=await photo(frame);if(token!==revision)return;
 paintViews(f,img);paintBird(f);
 $('seek').value=frame;$('stamp').textContent=f.t.toFixed(1)+' / 20 s';$('atlas').dataset.frame=frame;
 const p=f.plan;
 $('plan').innerHTML='<b>'+modes[p.mode]+'</b>'+p.reason+'<br><small>'+ (f.ego[2]*3.6).toFixed(1)+' km/h　·　'+f.accel.toFixed(1)+' m/s²　·　'+f.tracks.length+' 条轨迹</small>';
 if(frame<100)photo(frame+1).catch(fail);
}
function jump(i){pause();show(i).catch(fail)}
async function play(){
 playing=true;$('play').textContent='Ⅱ 暂停';
 async function next(){
  if(!playing)return;
  await show(frame===100?0:frame+1);
  if(frame===100)return pause();
  if(playing)timer=setTimeout(()=>next().catch(fail),200);
 }
 await next();
}
async function select(key){
 pause();const token=++revision;
 const d=await api('bev/'+key+'/run.json');if(token!==revision)return;
 id=key;data=d;images=[];$('history').value=id;$('export').href='/bev/'+id+'/run.json';
 $('events').replaceChildren();
 for(const [tick,m] of data.events){
   const b=document.createElement('button');b.textContent=(tick/50).toFixed(1)+'s　'+modes[m];
   b.onclick=()=>jump(Math.ceil(tick/10));$('events').append(b);
 }
 const s=data.score;
 const output=[['近场匹配 / 真值',s.hits+' / '+s.targets],['匹配位置平均误差',s.mae==null?'—':s.mae.toFixed(2)+' m'],['纵向进度',s.distance.toFixed(1)+' m'],['自车碰撞',s.contact==null?'无':s.contact+' s'],['施工区 / 道路越界',s.work==null&&s.outside==null?'无':'有']];
 $('metrics').innerHTML=output.map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('');
 $('mounts').textContent=d.rig.vehicle+'　/　模拟参数，未标定\n'+d.rig.lenses.map((l,i)=>cameras[i]+'　'+l.mount+'　高度 '+l.height+' m　焦距 '+l.fx+' px').join('\n');
 await show(d.world.cars.some(c=>c.s<0)?14:6);
}
async function list(prefer){
 const rows=await api('bev/runs');$('history').replaceChildren();
 for(const [i,r] of rows.entries()){
   const scene=cases.find(c=>JSON.stringify(c.world)===JSON.stringify(r.world));
   $('history').add(new Option('#'+(rows.length-i)+'　'+(scene?.name||'编辑器场景')+' · '+r.world.cars.length+' 辆',r.id));
 }
 if(rows.length)await select(rows.some(r=>r.id===prefer)?prefer:rows[0].id);
 else fail('请选择一个场景运行首次实验。');
}
async function poll(s){
 if(s.status==='running'){
   job=s.id;$('run').textContent='停止实验';
   $('status').textContent='正在推理 '+s.count+' / 101 组　·　每组四路，完成后自动打开回放';
   setTimeout(()=>api('bev/status').then(poll).catch(fail),800);
 }else if(job){
   job='';$('run').textContent='运行四路实验';
   $('status').textContent=s.error||(s.status==='cancelled'?'已取消':'');
   if(s.status==='done')await list(s.id);
 }
}
$('run').onclick=async()=>{
 try{
   if(job){await api('bev/start',{cancel:job});return}
   const world=cases[$('cases').value].world;
   $('run').disabled=true;await poll(await api('bev/start',{world}));
 }catch(e){fail(e)}finally{$('run').disabled=false}
};
$('play').onclick=()=>{if(data)playing?pause():play().catch(fail)};
$('next').onclick=()=>jump(frame+1);$('back').onclick=()=>jump(frame-1);
$('seek').oninput=e=>jump(+e.target.value);
$('history').onchange=e=>select(e.target.value).catch(fail);
$('truth').onchange=$('boxes').onchange=window.onresize=()=>show(frame).catch(fail);
$('rig').onclick=()=>{pause();$('config').showModal()};$('close').onclick=()=>$('config').close();
async function boot(){
 cases=await api('decision-cases');
 const w=JSON.parse(localStorage.getItem('roadlab.studio')||'null')?.world;
 if(w)cases.push({name:'编辑器当前场景',world:w});
 cases.forEach((c,i)=>$('cases').add(new Option(c.name,i)));
 $('cases').value=location.hash==='#editor'&&w?cases.length-1:1;
 await list(location.hash.slice(1));await poll(await api('bev/status'));
}
boot().catch(fail);
