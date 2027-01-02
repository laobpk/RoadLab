import {expeditions} from './drive_guidance.js';
import {RoadTrip} from './drive_sim.js';
import {clamp} from './drive_net.js';

export const currentJourney=()=>Object.hasOwn(expeditions,location.hash.slice(1))?location.hash.slice(1):'city';

export function journeyPicker(net,start,openLab,openGarage,openWheel,openCoast,openMerge,leaveMerge,openProof,openPassing,openBlind,openStyle,openSplit,openMargin,openPace,openAhead){
 const $=id=>document.getElementById(id);
 const modal=$('journeys');
 $('trips').onclick=()=>modal.showModal();
 $('backTrip').onclick=()=>modal.close();
 const select=key=>{
  modal.close();start(key,$('solo').checked);
  history.replaceState(null,'','#'+key);
 };
 $('sightTrip').onclick=()=>select('sight');
 $('squallTrip').onclick=()=>select('squall');
 $('turnTrip').onclick=()=>select('turn');
 for(const key of ['loop','mountain','highway','bridge','reverse','city']){
  const item=expeditions[key],button=document.createElement('button');
  button.dataset.journey=key;
  const km=(new RoadTrip(net,23,key).route.total/1000).toFixed(2);
  const cover=window.roadLabCovers?.[key]||'/trips/'+key+'.jpg';
  button.innerHTML='<img alt="" src="'+cover+'"><span class="row"><b>'+item.title+'</b><span>'+km+' km</span></span><span class="sub">'+item.detail+'</span>';
  button.onclick=()=>select(key);
  $('routes').append(button);
 }
 window.addEventListener('hashchange',()=>{
  leaveMerge?.();
  if(location.hash==='#pace'&&openPace)return openPace();
  if(location.hash==='#ahead'&&openAhead)return openAhead();
  if(['#margin','#raincam'].includes(location.hash)&&openMargin)return openMargin(location.hash==='#raincam');
  if(location.hash==='#split'&&openSplit)return openSplit();
  if(location.hash==='#blind'&&openBlind)return openBlind();
  if(location.hash==='#style'&&openStyle)return openStyle();
  if(location.hash==='#grip'&&openProof)return openProof();
  if(location.hash==='#passing'&&openPassing)return openPassing();
  if(location.hash==='#merge'&&openMerge)return openMerge();
  if(['#chassis','#pull','#dyno','#stop100','#liftoff'].includes(location.hash)&&openLab)return openLab();
  if(['#garage','#champion','#soundcheck'].includes(location.hash)&&openGarage)return openGarage();
  if(location.hash==='#coast'&&openCoast)return openCoast();
  if(location.hash==='#t300'&&openWheel)return openWheel();
  start(currentJourney(),false);
 });
}

let lastRoute,peaks,series;
function prepare(route){
 lastRoute=route;
 const ps=route.points;
 peaks=[];series=[];
 for(let i=0;i<ps.length;i++){
  const p=ps[i];
  if(p.roadS==null||Math.abs(p.curve)<.0047)continue;
  const sign=Math.sign(p.curve);
  let j=i,k=Math.abs(p.curve);
  while(j+1<ps.length&&ps[j+1].curve*sign>.0032)k=Math.max(k,Math.abs(ps[++j].curve));
  if(ps[j].s-p.s>30)peaks.push({s:p.s,end:ps[j].s,sign,k});
  i=j;
 }
 for(let j=0;j<=256;j++)series.push(route.at(route.total*j/256).y||0);
}
export function mountainHud(trip,put,lengthText){
 const c=trip.car;
 document.getElementById('topography').hidden=c.roadS==null;
 if(c.roadS==null)return;
 const road=trip.net.express,s=trip.s,route=trip.route;
 if(route!==lastRoute)prepare(route);
 const grade=c.grade*100;
 put('height','海拔 '+Math.round(c.y)+' m');
 put('grade',(grade>0?'+':'')+grade.toFixed(1)+'%');
 put('latG',(Math.abs(c.lateral||0)/9.81).toFixed(2)+' g');
 const canvas=document.getElementById('relief'),g=canvas.getContext('2d'),h=canvas.height;
 g.clearRect(0,0,canvas.width,h);
 const level=y=>h-9-y*(h-17)/Math.max(10,...series);
 const pct=clamp(s/route.total,0,1),x=4+pct*512;
 const sky=g.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#6de8c36e');sky.addColorStop(1,'#6de8c300');
 g.beginPath();series.forEach((y,i)=>g.lineTo(4+i*2,level(y)));
 g.strokeStyle='#92c2c8';g.lineWidth=3;g.stroke();
 g.lineTo(516,h);g.lineTo(4,h);g.closePath();g.fillStyle=sky;g.fill();
 g.fillStyle='#ffbd74';g.beginPath();g.arc(x,level(c.y),7,0,Math.PI*2);g.fill();
 put('road',road.info(c.roadS));
 if(trip.arrived||trip.remaining<140)return;
 const bend=peaks.find(k=>k.end>s&&k.s-s<230);
 const change=route.changes.find(t=>t.kind&&t.end>s&&t.s-s<365);
 if(change){
  put('glyph',change.to>change.from?'↗':'↖');
  put('direction',(change.s>s?lengthText(change.s-s)+' ':'')+change.kind);
 }else if(bend){
  put('glyph',bend.sign>0?'↱':'↰');
  const advice=Math.round(Math.min(trip.limit,Math.sqrt((trip.wet?1.72:2.36)/bend.k))*3.6);
  put('direction',(bend.s>s?lengthText(bend.s-s)+' ':'')+(bend.sign>0?'右弯':'左弯'));
  put('road',road.info(c.roadS)+' · 弯速 '+advice+' km/h');
 }else if(trip.next.b>=30&&trip.next.c!=null){
  const dest=road.stops.find(p=>p.node===trip.next.b);
  put('direction',lengthText(Math.max(0,trip.next.s-s))+' '+dest.name);
  put('glyph','↑');
 }
}

