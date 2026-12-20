import {clamp} from './drive_net.js';
import {buildRoute} from './drive_sim.js';

const $=id=>document.getElementById(id);
export const lengthText=m=>m<1000?Math.max(0,Math.round(m))+' m':(m/1000).toFixed(2)+' km';
const stopAt=(net,id)=>net.express?.stops.find(p=>p.node===id);
export const nameOf=(net,id)=>stopAt(net,id)?.name||net.places.find(p=>p.node===id)?.name||'路口 '+String(id+1).padStart(2,'0');
const tau=Math.PI*2;
const coast=[620,675,710,728,709,734,740,712,680,649,640].map((x,i)=>({x,z:-3840+320*i}));
coast.unshift({x:620,z:-5000});
coast.push({x:640,z:1800});
const sea=[...coast,{x:4600,z:1800},{x:4600,z:-5000}];

// Cache bounds on short pieces so the HUD never traces the entire expressway or route.
const cache=new WeakMap();
function pieces(points){
 if(cache.has(points))return cache.get(points);
 const result=[];
 for(let i=0;i<points.length-1;){
  const start=i,first=points[i];
  let x0=first.x,z0=first.z,x1=x0,z1=z0;
  do{
   const {x,z}=points[++i];
   x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);
  }while(i<points.length-1&&x1-x0<95&&z1-z0<95&&i-start<128);
  result.push({start,end:i,x0,x1,z0,z1});
 }
 cache.set(points,result);
 return result;
}
function scenery(net){
 const ex=net.express,roads=[];
 function road(a,b,kind){
  const points=[];
  for(let s=a;s<b;s+=7)points.push(ex.at(s));
  points.push(ex.at(b));
  roads.push({points,kind});
 }
 if(ex){
  road(0,ex.entry,'pass');
  road(ex.entry,ex.bridge-510,'freeway');
  road(ex.bridge-510,ex.bridge+510,'bridge');
  road(ex.bridge+510,ex.exit,'freeway');
  road(ex.exit,ex.length,'pass');
 }
 const contours=[];
 for(const [x,z,w,h] of [[-1870,-2030,1400,1540],[-1180,-1140,840,780],[-840,-2860,860,640]]){
  for(let t=1;t>.04;t-=.073){
   const line=[];
   for(let i=0;i<=90;i++){
    const a=tau*i/90,r=t*(1+.095*Math.cos(3*a+t)+.045*Math.cos(7*a)+.035*Math.sin(9*a));
    line.push({x:x+w*r*Math.cos(a),z:z+h*r*Math.sin(a)});
   }
   contours.push(line);
  }
 }
 const blocks=[];
 for(let y=0;y<4;y++)for(let x=0;x<5;x++){
  const j=y*6+x,quad=[j,j+1,j+7,j+6].map(k=>net.nodes[k]);
  const center=quad.reduce((s,p)=>({x:s.x+p.x/4,z:s.z+p.z/4}),{x:0,z:0});
  blocks.push({center,park:[0,8,9,12,18].includes(j),
    points:quad.map(p=>({x:.84*p.x+.16*center.x,z:.84*p.z+.16*center.z}))});
 }
 return {roads,contours,blocks};
}

function draw(g,net,trip,route,actors,terrain,scope){
 const full=scope!=='mini',all=scope==='all',c=trip.car,ex=net.express;
 const W=g.canvas.width,H=g.canvas.height;
 const unit=full?clamp(Math.min(W/640,H/520),1.55,2.5):2;
 const scale=full?(all?Math.min(W/4070,H/4450):Math.min(W/1510,H/1250)):W/(390+Math.max(0,Math.abs(c.v)-15)*10);
 const X=W/2-(full?(all?-175:0):c.x)*scale;
 const Z=H/2-(full?(all?-1440:0):c.z)*scale;
 const px=p=>X+p.x*scale,py=p=>Z+p.z*scale;
 const visible=(p,r=0)=>px(p)>-r&&px(p)<W+r&&py(p)>-r&&py(p)<H+r;
 const bounds={x0:(-X-28)/scale,x1:(W-X+28)/scale,z0:(-Z-28)/scale,z1:(H-Z+28)/scale};
 const labels=[];
 function line(points,from=0){
  const path=new Path2D();
  let last=-1;
  for(const {start,end,x0,x1,z0,z1} of pieces(points)){
   if(end<=from||x0>bounds.x1||x1<bounds.x0||z0>bounds.z1||z1<bounds.z0)continue;
   const first=Math.max(start,from);
   if(first!==last)path.moveTo(px(points[first]),py(points[first]));
   for(let i=first+1;i<=end;i++)path.lineTo(px(points[i]),py(points[i]));
   last=end;
  }
  return path;
 }
 function stroke(path,color,width){
  g.lineWidth=width;g.strokeStyle=color;g.stroke(path);
 }
 function fill(points,color){
  g.beginPath();for(const p of points)g.lineTo(px(p),py(p));
  g.closePath();g.fillStyle=color;g.fill();
 }
 function dot(p,r,color){
  g.fillStyle=color;g.beginPath();g.arc(px(p),py(p),r*unit,0,tau);g.fill();
 }
 function text(str,x,y,size,color){
  g.font='600 '+size*unit+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  g.fillStyle=color;g.fillText(str,x,y);
 }
 function tag(str,x,y,bg,fg,pad=9){
  const size=all?12:13,h=unit*(size+10);
  g.font='600 '+size*unit+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  const w=g.measureText(str).width+unit*pad*2;
  x=clamp(x,w/2+4*unit,W-w/2-4*unit);
  y=clamp(y,h/2+4*unit,H-h/2-4*unit);
  g.fillStyle=bg;g.beginPath();g.roundRect(x-w/2,y-h/2,w,h,unit*5);g.fill();
  g.strokeStyle='#d1fafa33';g.lineWidth=unit*.6;g.stroke();
  g.fillStyle=fg;g.fillText(str,x,y);
  return {x,y,w,h};
 }
 g.lineJoin=g.lineCap='round';g.textAlign='center';g.textBaseline='middle';
 const land=g.createLinearGradient(0,0,0,H);
 land.addColorStop(0,'#1c3839');land.addColorStop(1,'#122431');
 g.fillStyle=land;g.fillRect(0,0,W,H);
 if(bounds.z0<-560){
  const peak=g.createRadialGradient(X-1600*scale,Z-1890*scale,0,X-1600*scale,Z-1890*scale,1850*scale);
  peak.addColorStop(0,'#4f7561');peak.addColorStop(.54,'#234e44');peak.addColorStop(1,'#193d3900');
  g.fillStyle=peak;g.fillRect(0,0,W,H);
  for(const points of terrain.contours)stroke(line(points),'#aac98b35',.6*unit);
 }
 if(bounds.x1>610){
  const water=g.createLinearGradient(X+640*scale,0,X+2350*scale,0);
  water.addColorStop(0,'#185977');water.addColorStop(1,'#102c4c');
  fill(sea,water);
  for(const [offset,col] of [[0,'#70d6d288'],[38,'#6ac6d34a'],[100,'#6ac6d325']]){
   g.save();g.translate(offset*scale,0);stroke(line(coast),col,unit);g.restore();
  }
 }
 if(full){
  const grid=new Path2D(),interval=(all?500:200)*scale;
  for(let x=X%interval;x<W;x+=interval){grid.moveTo(x,0);grid.lineTo(x,H)}
  for(let y=Z%interval;y<H;y+=interval){grid.moveTo(0,y);grid.lineTo(W,y)}
  stroke(grid,'#b2d7e10c',unit*.7);
 }
 for(const block of terrain.blocks)if(visible(block.center,165*scale))fill(block.points,block.park?'#225146':'#2a4351');
 const city=new Path2D();
 for(const e of net.edges){
  const a=net.nodes[e.a],b=net.nodes[e.b];
  if(!visible(a,280*scale))continue;
  city.moveTo(px(a),py(a));city.lineTo(px(b),py(b));
 }
 for(const [col,w] of [['#0e1b28',25],['#748f9b',17],['#3a5565',12]])stroke(city,col,w*scale);
 for(const {points,kind} of terrain.roads){
  const path=line(points),bridge=kind==='bridge',dual=kind!=='pass';
  const w=full?(dual?5:3.2)*unit:(dual?19:11)*scale;
  stroke(path,'#101f29',w+3*unit);stroke(path,bridge?'#a0d9f1':dual?'#8eb3da':'#b6ccb5',w+unit);
  stroke(path,dual?'#416782':'#59746a',w);
  if(dual)stroke(path,'#9bcbdd',.65*unit);
 }
 if(ex&&(all||!full)){
  for(const s of [ex.bridge-320,ex.bridge+320]){
   const p=ex.at(s);if(!visible(p,26*unit))continue;
   g.save();g.translate(px(p),py(p));g.rotate(p.yaw);
   for(const side of [-1,1]){
    const dy=side*(full?6*unit:11*scale);
    g.fillStyle='#c8ebff';g.fillRect(dy-2*unit,-3*unit,4*unit,6*unit);
   }
   g.restore();
  }
 }
 if(full)for(const n of net.nodes)dot(n,all?1.8:3.5,'#94b9ca');
 else for(const a of actors)if(a.type!=='marking'&&!trip.sight?.hidden.has(a)&&
  !(a.id==='crossing'&&!trip.sight?.subject)&&visible(a,6))dot(a,a.type==='car'?2.6:1.7,a.type==='car'?'#ffbd71':'#eda6e8');
 const path=line(route.points,full?0:trip.i);
 const routeWidth=(full?(all?3.4:4.6):5.8)*unit;
 stroke(path,'#09262b',routeWidth+3.5*unit);stroke(path,'#59efd4',routeWidth);
 if(full){
  const step=unit*(all?65:88)/scale;
  for(let s=step;s<route.total-step*.3;s+=step){
   const p=route.at(s);if(!visible(p))continue;
   g.save();g.translate(px(p),py(p));g.rotate(p.yaw);
   g.beginPath();g.moveTo(-3.4*unit,1.8*unit);g.lineTo(0,-1.6*unit);g.lineTo(3.4*unit,1.8*unit);
   g.strokeStyle='#e8ffff';g.lineWidth=2*unit;g.stroke();g.restore();
  }
 }
 const dest=stopAt(net,route.goal)||net.nodes[route.goal];
 if(all){
  tag('S7  环湾高速',X+120*scale,Z-3090*scale,'#194a68','#cdf3ff');
  text('白  帆  湾',X+1110*scale,Z-2010*scale,11,'#8dcee1');
  if(W/unit>500)text('松  岚  山',X-1000*scale,Z-2350*scale,12,'#8dbba9');
 }else if(!full&&Number.isFinite(c.roadS)){
  const info=ex.info(c.roadS);
  tag(info,W-(info.length*5.2+17)*unit,17*unit,'#0b1f32db','#ccedf7',7);
 }
 if(full){
  function label(p,dx,dz){
   const sel=p.node===route.goal;
   const box=tag(p.name,px(p)+dx*unit,py(p)+dz*unit,sel?'#ffc16d':'#0c1d2dea',sel?'#1b2930':'#e4f5ff');
   labels.push({...box,node:p.node});
  }
  if(all){
   for(const p of ex.stops){
    const [dx,dz]=[[-35,19],[48,0],[48,0],[-48,0],[44,13]][p.node-30];
    label(p,dx,dz);dot(p,5,'#102433');dot(p,3,'#e8f8ff');
   }
   if(!stopAt(net,route.goal))label({...dest,node:route.goal,name:nameOf(net,route.goal)},dest.x>0?50:-50,0);
   else text('湾 岸 城 区',X,Z-660*scale,11,'#b4cbd2');
  }else{
   const list=net.places.slice().sort((a,b)=>(a.node===route.goal)-(b.node===route.goal));
   for(const p of list){
    const dx=(px(p)-px(c))/unit,dz=(py(p)-py(c))/unit;
    const shift=Math.abs(dx)<52&&Math.abs(dz)<22?(dx<0?-1:1)*(52-Math.abs(dx)):0;
    label(p,shift,0);
   }
  }
 }
 if(visible(dest,15*unit)){
  dot(dest,full?8:9,'#0b2330');dot(dest,full?6:7,'#ffb953');dot(dest,2.5,'#182431');
 }
 if(visible(c)){
  g.save();g.translate(px(c),py(c));g.rotate(c.yaw);g.scale(unit,unit);
  g.beginPath();g.moveTo(0,-13);g.lineTo(8.5,9);g.lineTo(0,6);g.lineTo(-8.5,9);
  g.closePath();g.fillStyle='#fff';g.fill();g.strokeStyle='#0e5963';g.lineWidth=2.4;g.stroke();g.restore();
 }
 text('↑ N',23*unit,20*unit,13,'#e4f0ff');
 if(full){
  const meters=all?500:100,x=18*unit,y=H-15*unit;
  g.beginPath();g.moveTo(x,y-3*unit);g.lineTo(x,y);g.lineTo(x+meters*scale,y);g.lineTo(x+meters*scale,y-3*unit);
  g.strokeStyle='#b7ced6';g.lineWidth=unit;g.stroke();
  text(meters+' m',x+meters*scale/2,y-10*unit,10,'#b7ced6');
  const nodes=all?[...net.nodes,...ex.stops]:net.nodes;
  return (x,z)=>{
   const near=nodes.map(n=>({node:n.node??n.id,d:Math.hypot(px(n)-x,py(n)-z)})).sort((a,b)=>a.d-b.d)[0];
   if(near.d<5*unit)return near.node;
   const hit=labels.findLast(b=>Math.abs(b.x-x)<=b.w/2&&Math.abs(b.y-z)<=b.h/2);
   return hit?.node??(near.d<Math.max(unit*24,scale*180)?near.node:null);
  };
 }
}

// Heights are taken from the actual route, including partial legs and reverse travel.
function elevationProfile(box,route,peak){
 box.hidden=peak<1;
 if(box.hidden)return;
 const g=box.querySelector('canvas').getContext('2d'),W=g.canvas.width,H=g.canvas.height;
 const points=route.points;
 const start=Math.round(points[0].y||0),end=Math.round(points.at(-1).y||0);
 box.querySelector('small').textContent='起点 '+start+' m  →  终点 '+end+' m';
 const line=new Path2D(),scale=W/Math.max(.1,route.total);
 g.clearRect(0,0,W,H);
 for(const p of points)line.lineTo(p.s*scale,H-6-(p.y||0)/Math.max(peak,15)*(H-14));
 g.lineWidth=4;g.strokeStyle='#68f4d8';g.stroke(line);
 line.lineTo(W,H);line.lineTo(0,H);line.closePath();
 const fill=g.createLinearGradient(0,0,0,H);
 fill.addColorStop(0,'#64f1d677');fill.addColorStop(1,'#64f1d60a');
 g.fillStyle=fill;g.fill(line);
}

export function navigation(net,getTrip,actors,onSet){
 const mini=$('mini').getContext('2d'),big=$('chart').getContext('2d'),terrain=scenery(net);
 const atlas=$('atlas'),dialog=$('map'),chart=big.canvas;
 atlas.innerHTML=`<div class="scopes" role="group" aria-label="地图范围">
  <button data-scope="city"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 17h16M4 17V6h6v11m0-14h6v14M7 9v1m0 3v1m6-8v1m0 3v1"/></svg>城区</button>
  <button data-scope="all"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m2 5 5-2 6 2 5-2v12l-5 2-6-2-5 2zM7 3v12m6-10v12"/></svg>全域</button>
 </div><div class="stops"></div>`;
 const scopes=atlas.querySelectorAll('[data-scope]'),stops=atlas.querySelector('.stops');
 const intro=dialog.querySelector('aside>p');
 const graph=document.createElement('div');graph.className='elevation';graph.hidden=true;
 graph.innerHTML='<div>沿途海拔<small></small></div><canvas width="570" height="90"></canvas>';
 $('selection').append(graph);
 let preview,hitTest,scope='city';
 function resize(){
  if(!dialog.open||!preview)return;
  const w=chart.clientWidth*2,h=chart.clientHeight*2;
  if(!w||!h)return;
  if(chart.width!==w||chart.height!==h){chart.width=w;chart.height=h}
  hitTest=draw(big,net,getTrip(),preview,actors,terrain,scope);
 }
 function showScope(next){
  scope=next;
  const all=scope==='all';
  for(const b of scopes){
   const active=b.dataset.scope===scope;
   b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active));
  }
  stops.hidden=!all;$('places').hidden=all;
  intro.textContent=all?'选择山道或高速沿线站点。切回城区可精确选择市内路口。':'选择地标或任意路口。白色箭头是你的位置，切至全域可前往山道和高速。';
  chart.setAttribute('aria-label',all?'山海环线全域地图':'湾岸城区路网');
  resize();
 }
 function select(id){
  const trip=getTrip();
  preview=buildRoute(net,trip.car,id);
  $('chosen').textContent=nameOf(net,id);
  const n=preview.turns.filter(t=>t.action==='left'||t.action==='right').length;
  const outside=preview.ids.some(k=>k>=30);
  let peak=0;
  if(outside)for(const p of preview.points)peak=Math.max(peak,p.y||0);
  elevationProfile(graph,preview,peak);
  $('range').textContent=lengthText(preview.total)+'　·　'+(peak>=1?'最高 '+Math.round(peak)+' m':n+' 次转弯');
  for(const b of dialog.querySelectorAll('[data-node]')){
   const active=+b.dataset.node===id;
   b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active));
  }
  showScope(outside?'all':scope);
 }
 for(const b of scopes)b.onclick=()=>showScope(b.dataset.scope);
 function add(p,parent,note=''){
  const b=document.createElement('button');b.dataset.node=p.node;
  b.textContent=p.name;b.onclick=()=>select(p.node);
  if(note){
   const small=document.createElement('small');small.textContent=note;b.append(small);
  }
  parent.append(b);
 }
 for(const p of net.places)add(p,$('places'));
 for(const p of net.express.stops)add(p,stops,['连续弯道','海拔 '+Math.round(p.y)+' m','S7 · 入口','S7 · 跨海','滨海连接线'][p.node-30]);
 chart.onclick=e=>{
  const {left,top,width,height}=chart.getBoundingClientRect();
  const id=hitTest((e.clientX-left)*chart.width/width,(e.clientY-top)*chart.height/height);
  if(id!=null)select(id);
 };
 new ResizeObserver(resize).observe(chart);
 $('go').onclick=()=>{onSet(preview.goal);dialog.close()};
 $('closeMap').onclick=()=>dialog.close();
 return {
  open(){
   const trip=getTrip();scope='city';
   dialog.showModal();dialog.scrollTop=0;dialog.querySelector('aside').scrollTop=0;
   select(trip.goal);
  },
  update(){const trip=getTrip();draw(mini,net,trip,trip.route,actors,terrain,'mini')}
 };
}

