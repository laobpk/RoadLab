import {axes,clamp,dist,heading,wrap,shift,locate,pathTo,spawn,pavementAt} from './drive_net.js';
import {lanePlan,offset,annotate,preview,expeditions,departure} from './drive_guidance.js';
import {advanceVehicle,resetDynamics,chassisSpec,applyChassis} from './drive_dynamics.js';
import {createStreetSight} from './drive_sight.js';
import {createObserver} from './drive_prediction.js';
import {createPassing} from './drive_passing.js';
import {selectWeather,weatherProfile} from './drive_weather.js';
import {marginProfile} from './drive_margin.js';
import {pacePlan} from './drive_pace.js';
import {measuredRange,inView,scanAhead,aheadBound} from './drive_ahead.js';
const mix=(a,b,t)=>a+(b-a)*t;
const ease=t=>t*t*t*(10-15*t+6*t*t);
const MAX=.62;
export const standard={cruise:1,headway:1.65,accel:2.5,brake:4,corner:1};
export const vehicle=net=>applyChassis({...spawn(net),id:'ego',type:'car',v:0,accel:0,steer:0,yawRate:0,gear:1});

// Approximate flat-road depth for the optional camera experiment.
export function cameraLimit(boxes){
 const f=180/Math.tan(29*Math.PI/180),pitch=Math.atan(.68/35.4);
 let speed=Infinity;
 for(const [l,t,r,b,confidence,label] of boxes){
  if(confidence<.38||b>356||b<189||!['行人','自行车','摩托车','汽车','卡车','公交车'].includes(label))continue;
  const distance=1.33/Math.tan(Math.atan((b-180)/f)+pitch);
  const lateral=((l+r)*.5-320)*distance/f-.26;
  if(Math.abs(lateral)>1.45||distance<1||distance>27)continue;
  speed=Math.min(speed,Math.sqrt(Math.max(0,5*(distance-3.8))));
 }
 return speed;
}

function cubic(p,q,t){
 const d=dist(p,q),len=d*(Math.abs(wrap(q.yaw-p.yaw))>.6?.40:.32);
 const b=shift(p,len),a=shift(q,-len),s=1-t;
 const calc=k=>s*s*s*p[k]+3*s*s*t*b[k]+3*s*t*t*a[k]+t*t*t*q[k];
 return {x:calc('x'),z:calc('z')};
}
export function buildRoute(net,car,goal,passing=false){
 const ids=pathTo(net,car,goal),nodes=net.all,road=locate(net,car);
 // Keep the original inner-lane guide when navigation starts there. Otherwise
 // reserve the left lane for passing and retain both ramp transitions.
 const onHighway=road.dir&&road.roadS>=net.express.entry+300&&road.roadS<=net.express.exit-300;
 const keepRight=onHighway?road.r>4.275:passing;
 const points=[],turns=[],changes=[];
 let prior=null,lane=road.r>3.6?5.4:1.8;
 function append(p,a,b){
  const end=points.at(-1),d=end?dist(end,p):0;
  if(end&&d<.01)return;
  const pt={x:p.x,y:p.y||0,z:p.z,s:(end?.s||0)+d,a,b};
  if(p.roadS!=null)Object.assign(pt,{roadS:p.roadS,roadR:p.roadR,dir:p.dir,grade:p.grade});
  if(end)end.yaw=pt.yaw=heading(end,pt);
  points.push(pt);
 }
 for(let i=1;i<ids.length;i++){
  const a=ids[i-1],b=ids[i],c=ids[i+1],len=net.length(a,b);
  const start=i===1?clamp(road.s,0,len-2):a>=30?0:17;
  const delta=c==null?0:wrap(net.on(b,c,0).yaw-net.on(a,b,len).yaw);
  const action=c==null?'arrive':delta>.65?'right':delta<-.65?'left':'straight';
  const end=c==null?Math.max(start+.1,len-22):b>=30?len:Math.max(start+1,len-17);
  if(net.outside(a,b)){
   const dir=Math.sign(nodes[b].u-nodes[a].u),plan=lanePlan(net.express,dir);
   if(keepRight)plan.splice(1,2);
   const count=Math.ceil(end-start),entry=nodes[a].u*dir+start;
   const initial=i===1?road.r:lane;
   const turnOut=b<30&&action==='right';
   const turnLane=d=>turnOut?3.55*ease(clamp((d-len+124)/84,0,1)):0;
   const desired=offset(net.express,entry*dir,dir,plan)+turnLane(start);
   const error=initial-desired;
   const opening=a<30||i===1?Math.min(100,(end-start)*.85):0;
   for(let j=0;j<=count;j++){
    const d=mix(start,end,j/count),u=nodes[a].u+dir*d;
    let r=offset(net.express,u,dir,plan);
    if(opening)r+=error*(1-ease(clamp((d-start)/opening,0,1)));
    r+=turnLane(d);
    const p=net.on(a,b,d,r);
    if(!j&&prior){
     const n=Math.ceil(dist(prior,p)*1.45);
     for(let k=1;k<n;k++)append(cubic(prior,p,k/n),a,b);
     turns.at(-1).exit=points.at(-1).s;
    }
    append(p,a,b);lane=r;prior=p;
    const mark=points.at(-1).s;
    for(const ch of plan){
     if(u*dir>=ch.start&&u*dir<ch.end&&ch.mark==null){
      ch.mark={s:mark,end:mark+ch.end-u*dir,from:ch.from,to:ch.to,kind:ch.kind,a,b};
      changes.push(ch.mark);
     }
     if(ch.mark&&u*dir>=ch.end&&!ch.done){ch.mark.end=mark;ch.done=true}
    }
   }
   const s=points.at(-1).s;
   turns.push({a,b,c,s,exit:s,action,delta,stop:s+len-end-14});
   continue;
  }
  if(a===0||a===5)lane=lane>3.6?5.4:1.8;
  const want=action==='left'?1.8:action==='right'?5.4:lane;
  const change=Math.abs(want-lane)>1&&end-start>55;
  const changeAt=start+Math.min(12,(end-start)*.1),span=Math.min(55,(end-start)*.72);
  const from=net.on(a,b,start,lane);
  if(prior){
   const num=Math.ceil(dist(prior,from)*1.45);
   for(let j=1;j<num;j++)append(cubic(prior,from,j/num),a,b);
   turns.at(-1).exit=points.at(-1).s;
  }
  append(from,a,b);
  const len0=points.at(-1).s;
  if(change)changes.push({s:len0+changeAt-start,end:len0+changeAt-start+span,a,b,to:want,from:lane});
  const steps=Math.max(1,Math.ceil(end-start));
  for(let j=1;j<=steps;j++){
   const d=mix(start,end,j/steps);
   const r=change?mix(lane,want,ease(clamp((d-changeAt)/span,0,1))):lane;
   prior=net.on(a,b,d,r);append(prior,a,b);
  }
  if(change)lane=want;
  const s=points.at(-1).s;
  turns.push({a,b,c,s,exit:s,action,delta,stop:s+len-end-14});
 }
 const total=points.at(-1).s;
 function at(s){
  if(s>=total)return {...shift(points.at(-1),s-total),y:points.at(-1).y};
  if(s<=0)return {...shift(points[0],s),y:points[0].y};
  let lo=0,hi=points.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(points[mid].s<=s)lo=mid;else hi=mid}
  const a=points[lo],b=points[hi],p=shift(a,s-a.s);
  p.y=mix(a.y,b.y,(s-a.s)/(b.s-a.s));
  return p;
 }
 const route={ids,goal,points,turns,changes,total,at,keepRight};
 if(ids.some(n=>n>=30))annotate(route,net.express);
 return route;
}

function cursor(route,car,index){
 const p=route.points;let best=Infinity;
 for(let j=Math.max(0,index-10),end=Math.min(p.length,index+35);j<end;j++){
  const d=dist(p[j],car);if(d<best){best=d;index=j}
 }
 const q=p[index],offset=axes(q,car);
 return {index,s:q.s+offset.s,error:best,point:q};
}
// Hulls and patch use ego-local metres [right, forward] from the axle midpoint.
// Reported distances use the two actual body centres, before the speed clamp.
const height=a=>a.height??(a.type==='ped'?1.9:a.type==='bike'?1.77:1.49);
const centerOffset=a=>(a.centerForward??0)/Math.hypot(1,a.grade??0);
function solid(a){
 return a.active!==false&&a.visible!==false&&a.collidable!==false&&a.type!=='ghost'&&
  Number.isFinite(a.x)&&Number.isFinite(a.z)&&Number.isFinite(a.y??0)&&Number.isFinite(a.yaw)&&
  Number.isFinite(a.grade??0)&&Number.isFinite(a.centerForward??0)&&Number.isFinite(a.width)&&a.width>0&&
  Number.isFinite(a.length)&&a.length>0&&Number.isFinite(height(a))&&height(a)>0;
}
function snapshot(a){
 const {x,z,yaw,length,width,modelId,centerForward=0}=a;
 return {x,y:a.y??0,z,yaw,v:a.v??0,length,width,height:height(a),grade:a.grade??0,modelId,centerForward};
}
function hull(a,r,s,cos,sin){
 const w=a.width/2,l=a.length*.5/Math.hypot(1,a.grade??0);
 return [[-w,-l],[w,-l],[w,l],[-w,l]].map(([x,z])=>[r+cos*x+sin*z,s+cos*z-sin*x]);
}
// Sutherland-Hodgman clip, keep the positive half-plane. Touching without
// overlap doesn't count. Only the near few metres enter this narrow phase.
function clipPatch(poly,inside){
 const out=[];
 if(!poly.length)return out;
 let a=poly.at(-1),p=inside(a);
 for(const b of poly){
  const q=inside(b);
  if((p<0)!==(q<0)){
   const f=p/(p-q);
   out.push([mix(a[0],b[0],f),mix(a[1],b[1],f)]);
  }
  if(q>=0)out.push(b);
  a=b;p=q;
 }
 return out;
}
export function contactGeometry(car,o){
 if(!solid(car)||!solid(o)||o===car)return null;
 const {s,r}=axes(car,o),dy=o.yaw-car.yaw,cos=Math.cos(dy),sin=Math.sin(dy);
 const origin=centerOffset(car),target=centerOffset(o);
 const otherS=s+target*cos,rightM=r+target*sin,forwardM=otherS-origin;
 const centerM=Math.hypot(forwardM,rightM);
 if(centerM>(Math.hypot(car.width,car.length)+Math.hypot(o.width,o.length))*.5)return null;
 const ego=snapshot(car),other=snapshot(o);
 const egoHull=hull(ego,0,origin,1,0),otherHull=hull(other,rightM,otherS,cos,sin);
 let patch=otherHull,overlapM=Infinity;
 // Separating axes of both oriented footprints. Report the smallest planar
 // translation to separate them. Do not enlarge either shape for safety gaps.
 for(const [a,b] of [[egoHull,otherHull],[otherHull,egoHull]]){
  for(let i=0;i<a.length;i++){
   const [x,y]=a[i],[u,v]=a[(i+1)%a.length],len=Math.hypot(u-x,v-y);
   const inside=point=>((u-x)*(point[1]-y)-(v-y)*(point[0]-x))/len;
   const overlap=Math.max(...b.map(inside));
   if(overlap<=1e-8)return null;
   overlapM=Math.min(overlapM,overlap);
   if(a===egoHull)patch=clipPatch(patch,inside);
  }
 }
 // Compare the two road planes at the same position, not the two centres
 // (they differ on a hill). A crossing on a bridge can be far above us.
 const heightDeltaM=other.y+target*other.grade-(ego.y+origin*ego.grade);
 const dyAt=([x,y])=>heightDeltaM+other.grade*((x-rightM)*sin+(y-otherS)*cos)-ego.grade*(y-origin);
 patch=clipPatch(patch,p=>ego.height-dyAt(p)-1e-8);
 patch=clipPatch(patch,p=>other.height+dyAt(p)-1e-8);
 if(patch.length<3)return null;
 const mid=i=>patch.reduce((n,p)=>n+p[i],0)/patch.length;
 const right=mid(0)/ego.width,front=(mid(1)-origin)/ego.length;
 const lateral=Math.abs(right)>.22?(right>0?'右':'左'):'';
 const end=Math.abs(front)>.22?(front>0?'前':'后'):'';
 const side=lateral&&end?lateral+end:end?end+'方':lateral?lateral+'侧':'车身';
 return {id:o.id,type:o.type,zone:o.zone==='highway'?'高速':o.express?'山道':'市区',side,
  forwardM,rightM,heightDeltaM,centerM,overlapM,ego,other,egoHull,otherHull,patch};
}

function sense(car,actors,previous,dt){
 const near=[],speeds=new Map();let gap=null;
 for(const o of actors){
  const d2=(car.x-o.x)**2+(car.z-o.z)**2;
  const curved=o.express&&car.roadS!=null;
  if(d2>(curved?150*150:75*75)||!solid(o)||o===car)continue;
  const {s,r}=curved?{s:car.dir*(o.roadS-car.roadS),r:car.dir*(o.roadR-car.roadR)}:axes(car,o);
  const dy=curved?(o.dir===car.dir?0:Math.PI):wrap(o.yaw-car.yaw),along=Math.cos(dy)*o.v,across=Math.sin(dy)*o.v;
  const len=(car.length+o.length)/2+car.centerForward,clear=s-len;
  if(o.type==='car'&&Math.abs(r)<1.65&&s>1&&Math.abs(dy)<.55)gap=Math.min(gap??Infinity,Math.max(0,clear));
  // Use the observed speed step for the immediate spacing reserve, even
  // beside or behind us. Never consult an NPC's brake command or lamps.
  // Keep the longer filtered estimate in drive_prediction for hard stops.
  let slowing=false;
  if(o.type==='car'){
   const key=o.id??o,last=previous.get(key);
   speeds.set(key,{x:o.x,z:o.z,v:o.v});
   const continuous=last&&dt>0&&dt<=.18&&Math.hypot(o.x-last.x,o.z-last.z)<=Math.max(2,55*dt);
   const drop=continuous?(last.v-o.v)/dt:0;
   slowing=o.v<.2||drop>.6&&drop<=14;
  }
  near.push({o,s,r,along,across,clear,dy,slowing});
 }
 return {near,gap,speeds};
}

export class RoadTrip{
 constructor(net,goal=23,expedition='city'){
  this.net=net;this.car=vehicle(net);this.auto=true;this.time=0;this.meters=0;this.contacts=0;this.events=[];
  this.lastHits=new Set();this.lastContact=null;this.collision=false;
  this.lastRoute=-10;this.reds=0;this.turns=0;this.shifts=0;
  this.expedition=expedition;
  this.streetSight=createStreetSight();this.sight=null;this.approach=null;
  this.observer=createObserver();this.anticipate=true;this.intent=null;
  this.passingEnabled=true;this.passing=createPassing();
  this.setup='road';this.terrain='normal';resetDynamics(this.car);
  const start=departure(net,expedition);
  if(start)Object.assign(this.car,start);
  if(expedition==='squall'){
   resetDynamics(this.car);
   selectWeather(this,'squall');
  }
  this.navigate(start?expeditions[expedition].goal:goal);
 }
 log(label,contact,rear){
  const event={time:+this.time.toFixed(2),label,x:+this.car.x.toFixed(1),z:+this.car.z.toFixed(1)};
  if(contact)event.contact=contact;
  if(rear)event.rear={...rear};
  this.events.push(event);
  if(this.events.length>500)this.events.shift();
 }
 navigate(goal){
  this.ahead=null;
  this.pace=null;
  this.speeds=new Map();
  this.observer.reset();this.intent=null;
  this.passing.reset();this.laneMove=null;
  this.route=buildRoute(this.net,this.car,goal,this.passingEnabled);
  this.goal=goal;this.i=0;this.s=0;this.remaining=this.route.total;
  this.arrived=false;this.lastRoute=this.time;this.released=new Set();this.passed=new Set();
  this.handled=new Set();this.action='沿路行驶';this.next=this.route.turns[0];
  this.log('规划路线 · '+goal);
 }
 toggle(on){
  if(on===this.auto)return;
  if(on){
   if(this.car.v<-.1||!this.onRoad())return false;
   this.car.gear=1;this.navigate(this.goal);
  }
  if(!on){this.passing.reset();this.laneMove=null}
  this.auto=on;this.log(on?'开启智驾':'人工接管');return true;
 }
 onRoad(){const p=locate(this.net,this.car);return p.dist<(p.width||8.9)&&p.r>-.6}
 recover(){
  const l=locate(this.net,this.car);
  const lane=l.dir?offset(this.net.express,l.roadS,l.dir,lanePlan(this.net.express,l.dir)):l.r>3.6?5.4:1.8;
  // A road sample includes its pavement half-width. Copy only pose fields:
  // previously that half-width became the car's collision width after R.
  const {x,y=0,z,yaw,grade=0,roadS=null,roadR=null,dir=null}=this.net.on(l.a,l.b,clamp(l.s,24,l.length-24),lane);
  Object.assign(this.car,{x,y,z,yaw,grade,roadS,roadR,dir,v:0,steer:0,accel:0,yawRate:0,gear:1});
  this.lastHits.clear();this.collision=false;this.streetSight.reset();this.sight=null;this.approach=null;
  resetDynamics(this.car);
  this.navigate(this.goal);this.log('回到车道');
 }
 tick(dt,actors,input={},profile=standard){
  const c=this.car,net=this.net;this.time+=dt;
  const nav=cursor(this.route,c,this.i);
  this.i=nav.index;this.s=nav.s;
  if(!this.auto&&nav.error>8&&this.time-this.lastRoute>1.5&&this.onRoad()){
   this.navigate(this.goal);this.log('偏离路线 · 已重算');
  }
  const route=this.route,s=this.s,remain=this.remaining=Math.max(0,route.total-s);
  const t=this.next=route.turns.find(t=>s<t.exit+1)||route.turns.at(-1);
  const active=s>=t.s-2&&s<t.exit+2&&['left','right'].includes(t.action);
  const shiftNow=route.changes.find(q=>q.end>s&&q.s<=s+1);
  this.laneMove=shiftNow?shiftNow.to>shiftNow.from?'right':'left':null;
  const regional=nav.point.roadS!=null;
  const limit=this.limit=nav.point.limit||net.limit(t.a,t.b);
  profile=weatherProfile(this,dt,profile,limit);
  profile=marginProfile(this,dt,profile,limit);
  this.turning=active||regional&&Math.abs(nav.point.curve)>.005;
  this.crossTrack=nav.error;
  // Perception may be occluded. Keep the physical scene intact for contacts.
  const lab=this.crosswalk?.observe(c,actors,dt);
  const view=this.aheadEnabled&&!lab?measuredRange(input.coverage):null;
  // If no visibility mask was supplied, keep the usual close-range
  // observations but never certify any road as free.
  const observed=lab?lab.tracks:view&&input.coverage?actors.filter(o=>inView(c,o,view)):actors;
  const {near:sensed,gap,speeds}=sense(c,observed,this.speeds,dt);
  this.speeds=speeds;
  const street=this.sight=lab?null:this.streetSight.observe(net,t,c,sensed,dt,!!this.wet,this.weather,this.expedition==='sight');
  // Keep every physical actor for contact checks, but do not pass unseen
  // pedestrians into the route, intent, or ordinary crossing planners.
  const near=street?.hidden.size?sensed.filter(a=>!street.hidden.has(a.o)):sensed;
  const zone=lab||street;
  if(street?.show&&(street.id!==this.lastSightId||street.label!==this.lastSightLabel)){
   this.log('斑马线 · '+street.label);
   this.lastSightId=street.id;this.lastSightLabel=street.label;
  }else if(!street?.show)this.lastSightId=null;
  this.gap=gap;
  this.intent=this.observer.observe(net.express,c,near,this.time,profile.headway,this.anticipate,profile.mergeLead);
  const ahead=t.stop-s-(c.length/2+c.centerForward);
  const light=net.signal(t.b)&&t.c!=null;
  this.red=light&&!net.green(t.b,t.a,this.time);
  this.light=light?ahead:null;
  if(t.c!=null){
   if(ahead<0&&!this.released.has(t)){
    this.released.add(t);
    if(this.red){this.reds++;this.log('红灯越线')}
   }
   if(active&&!this.passed.has(t)){this.turns++;this.passed.add(t);this.log(t.action==='left'?'左转':'右转')}
  }
  if(shiftNow&&!this.handled.has(shiftNow)){
   this.shifts++;this.handled.add(shiftNow);this.log(shiftNow.kind||'导航变道');
  }
  this.ahead=view?scanAhead(c,near,view,dt,this.ahead,limit*profile.cruise,profile.headway):null;
  this.passing.update(this,dt,near,profile);
  const previousPace=this.pace;
  this.pace=null;
  if(this.passing.indicator)this.laneMove=this.passing.indicator<0?'left':'right';
  let action='人工驾驶',cmd=null,steer=input.steer||0,rapidBrake=false;
  this.coastRequested=false;
  const v=Math.max(c.v,0);
  this.optical=false;
  if(!this.auto)this.roadLift=false;
  if(this.auto){
   // When a lane change is cancelled, follow the nearer portion of the
   // recovery path to arrest drift before returning to cruising preview.
   const look=regional?clamp(3+v*.52,4,21)*(1-.45*this.passing.unwind):clamp(3+v*.43,3.5,10);
   const aim=axes({...c,yaw:c.yaw+(c.slipRatio||0)},route.at(s+look));
   steer=Math.atan(2*chassisSpec.wheelbase*aim.r/Math.max(1,aim.s**2+aim.r**2))/MAX;
   // Restrict the colour-based detector to yellow/white single-lane roads.
   // It may steer only when both markings were actually measured.
   const optical=input.lanes;
   if(regional&&c.roadS>145&&c.roadS<net.express.entry-270&&v>3&&optical&&
      this.time>=optical.time&&this.time-optical.time<.20&&optical.confidence>=.64&&
      Math.abs(steer-optical.steer)<.07){
    steer=mix(steer,optical.steer,.68);this.optical=true;
   }
   let target=limit*profile.cruise;
   action=active?t.action==='right'?'右转':'左转':shiftNow?shiftNow.kind||'导航变道':this.passing.label||'巡航';
   const {approach,glide}=this.passing;
   const power=approach&&!this.conditions?Math.min(5,2*profile.accel):profile.accel;
   if(this.conditions&&action==='巡航')action=this.conditions.reason+(target<v-.35?' · 降速':' · 巡航');
   if(this.margin&&target<(this.conditions?.cruise??limit)-.05&&!this.passing.label&&!active&&!shiftNow)
    action=this.margin.reason+(target<v-.35?' · 降速':' · 巡航');
   let bound=power,emergency=false,urgentStop=false;
   if(this.conditions?.release||this.margin?.release){
    bound=-(this.conditions?.assist||0);
    if(!this.passing.label&&!active&&!shiftNow)
     action=(this.conditions?.release?this.conditions.reason:this.margin.reason)+' · 降速';
   }
   const slow=(speed,why)=>{
    if(speed<target){target=Math.max(0,speed);action=why}
   };
   const stop=(meters,why)=>{
    const d=meters-.6;
    slow(Math.min(Math.sqrt(Math.max(0,2*profile.brake*.79*d)),Math.max(0,d*1.4)),why);
    if(d<.25)slow(0,why);
    else bound=Math.min(bound,-v*v/(2*Math.max(.2,d))+Math.max(0,(d-v*.68)*.16));
   };
   const turn=t.action==='left'||t.action==='right';
   const roadLift=this.roadLift=regional&&preview(this,nav,v,profile,slow);
   this.coastRequested=!!(roadLift||this.conditions?.release||this.margin?.release);
   if(roadLift)bound=Math.min(bound,0);
   if(this.ahead?.lift&&['idle','cancel'].includes(this.passing.phase)){
    this.coastRequested=true;
    bound=Math.min(bound,-(this.ahead.demand||0));
    action=this.ahead.kind==='queue'?'车流减速 · 收油':'跟随前车 · 收油';
   }
   slow(this.passing.cap,'等待回归');
   if(approach)slow(approach.speed,this.passing.label);
   if(glide){
    slow(glide.speed,this.passing.label);
    bound=Math.min(bound,glide.bound);
   }
   if(turn){
    const curve=(t.action==='right'?4.2:5.6)*profile.corner;
    slow(Math.sqrt(curve*curve+Math.max(0,t.s-s-5)*profile.brake*1.42),active?'路口转向':'弯前减速');
   }
   if(light&&!this.released.has(t)&&ahead>=0){
    const p=net.phase(t.b,this.time),greenLeft=p<13?13-p:28-p;
    if(this.red||(v>1&&greenLeft<ahead/v+.32&&ahead<v*3.5))stop(ahead,'等待信号');
   }
   if(remain<(regional?Math.max(135,v*v/(profile.brake*1.35)+60):85))stop(remain,'到站减速');
   const change=route.changes.find(q=>s<q.s+10&&q.s<s+32);
   const merge=regional&&route.changes.find(q=>q.kind&&s<q.end&&q.s<s+Math.max(130,v*5));
   // Opt-in only. Never replace a merge, pass, visibility or cut-in plan.
   if(this.paceEnabled&&regional&&!this.passingEnabled&&!merge&&!shiftNow&&!zone&&
      !this.intent&&!this.conditions&&!this.margin&&!this.turning&&limit>=25&&!this.coastRequested){
    const leads=near.filter(a=>a.o.express&&a.o.type==='car'&&a.o.dir===c.dir&&a.s>0&&Math.abs(a.r)<2.05);
    if(leads.length===1)this.pace=pacePlan(c,leads[0],profile.headway,this.wet,dt,previousPace);
   }
   if(zone){
    if(street?.lift&&action==='巡航')action=street.label;
    slow(zone.cap,zone.label);
    if(zone.bound<bound){bound=zone.bound;action=zone.label}
    emergency||=zone.emergency;
   }
   for(const a of near){
    const {s:dz,r,o,along,across,clear}=a;
    // The marked crossing controller has already handled this track.
    if(o===lab?.subject||o===street?.subject?.actor)continue;
    if(o.express&&regional){
     if(o.dir!==c.dir)continue;
     const same=Math.abs(r)<2.05||this.passing.to!=null&&Math.abs(o.roadR*c.dir-this.passing.to)<2.05;
     if(this.ahead&&dz>0&&Math.abs(r)<2.05&&v>3&&o.type==='car'){
      const {cap,lift}=aheadBound(c,a,this.wet);
      if(lift)this.ahead.budget=true;
      if(lift||this.passing.phase==='waiting'&&this.passing.reason&&v-along>1.5){
       this.coastRequested=true;
       bound=Math.min(bound,0);
      }
      bound=Math.min(bound,cap);
     }
     const joining=merge&&Math.abs(o.roadR*c.dir-merge.to)<1.65;
     const cut=a.intrusion;
     // A braking leader can run out of stopping distance well before
     // the ordinary short-gap trigger. Include actuator response and
     // only credit the distance it can cover at its observed deceleration.
     if(this.passing.proactive&&same&&dz>0&&along<.2&&v<2&&clear<5){
      // Hold at a stopped leader rather than pulsing the service brake
      // as the normal follow target tries to close the last metre.
      slow(0,'跟车停车');
     }else if(this.passing.proactive&&same&&dz>0&&v>along&&(a.decel>2||along<.2)){
      const wetStop=this.passing.yieldFollow&&this.wet&&a.slowing&&a.decel>2;
      const braking=Math.min(this.wet?6:9,Math.max(wetStop?5.8:3,(a.decel||0)*1.12));
      const available=clear-3.5+along*along/(2*braking);
      if(available<v*.3+v*v/(2*5.6)){
       emergency=true;
       rapidBrake||=wetStop&&this.passing.to==null;
       // Preserve steering authority during lateral motion. For an
       // imminent straight-line stop, request full dry braking instead.
       urgentStop||=!this.wet&&this.passing.to==null&&available<v*.34+v*v/(2*7.6);
      }
     }
     if(cut&&!joining&&(!merge||cut.entered)){
      // Preserve emergency limits for a genuinely occupied corridor.
      if(cut.entered&&(clear<1.8+Math.max(0,v-along)*.52||
         (cut.need>5.2&&cut.closing>1.5&&clear<cut.closing*1.5)))emergency=true;
      if(cut.cap<bound){
       bound=cut.cap;
       if(cut.cap<-.06)action=cut.entered?'并入跟车':'预判让行';
      }
      continue;
     }
     if(joining&&!same){
      const toMiddle=Math.max(0,(merge.s*.5+merge.end*.5-s)/Math.max(6,v));
      const atMerge=dz+(along-v)*toMiddle;
      if(atMerge>-Math.max(12,along*.75)&&atMerge<Math.max(18,v*1.15)&&dz>-28){
       const room=Math.max(15,v*1.2);
       slow(Math.max(0,along+(dz-room)/Math.max(1.2,toMiddle)),'合流让行');
      }
     }
     if(dz>0&&(same||joining&&merge.s-s<v*1.7)){
      const desired=along+(clear-2.6-v*profile.headway)*.48;
      if(this.pace?.effort!=null&&this.pace.id===o.id){
       this.coastRequested=true;
       bound=Math.min(bound,-this.pace.effort);
       slow(v,this.pace.mode==='coast'?'跟车滑行':'跟车减速');
      }else if(!(approach&&approach.id===o.id||glide&&glide.id===o.id))slow(Math.min(Math.max(0,desired),Math.sqrt(Math.max(0,along**2+2*profile.brake*(clear-2.6)))),
       same?'跟车':'合流让行');
      if(clear<1.8+Math.max(0,v-along)*.52)emergency=true;
     }
     continue;
    }
    // A route set just before the stop line may not have room to change
    // lanes. Stagger parallel turns before their swept envelopes overlap.
    if(turn&&t.s-s<16&&s<t.s+6&&o.type==='car'&&Math.abs(a.dy)<.55&&
       o.turn===(t.action==='left'?-1:1)&&r*o.turn>1.65&&r*o.turn<5.1&&
       dz>-2&&dz<9&&(!this.red||this.released.has(t))){
     stop(Math.max(0,ahead),'相邻车道让行');
    }
    // A side road may already be committed while we coast up to an
    // unsignalled crossing. A straight-through car must also yield to a
    // transverse track until its tail has cleared the conflict corridor.
    if(!light&&ahead>=0&&o.crossing===t.b&&Math.abs(a.dy)>.68){
     const transverse=Math.abs(Math.sin(a.dy))>.55&&(r*across<=0||Math.abs(r)<3.6);
     if((turn||transverse)&&ahead<Math.max(34,6+v*v/(1.5*profile.brake)))stop(ahead,'路口让行');
    }
    // A turn changes the collision corridor. Intersect the planned arc with
    // a moving pedestrian or cyclist's swept path before steering into it.
    if(o.type!=='car'&&o.v>.1&&Math.hypot(dz,r)<38&&turn&&t.s-s<16){
     // Compare the first time the near edge can enter the vehicle's
     // corridor with the time the rear would leave it. Using centre-point
     // arrival alone can stop the car *on* the outgoing zebra during a turn.
     const half=c.width*.5+o.length*.5+.45;
     const nose=c.length*.5+c.centerForward,tail=c.length-nose;
     for(let ahead=1;ahead<=Math.max(14,v*3);ahead+=.6){
      const crossing=axes(o,route.at(s+ahead));
      if(crossing.s< -half||Math.abs(crossing.r)>1.85)continue;
      const enter=Math.max(0,crossing.s-half)/o.v;
      if(enter>3.8||enter>(ahead+tail)/Math.max(2,v)+1.8)continue;
      stop(ahead-nose-.9,o.type==='bike'?'礼让骑行':'礼让行人');break;
     }
    }
    if(change&&o.type==='car'&&along>0&&Math.abs(r-(change.to-change.from))<1.8&&dz<14&&dz>-Math.max(12,along*1.45))
      stop(change.s-s+3,'等待并线');
    if(dz<.2||dz>65)continue;
    const aligned=Math.abs(a.dy)<.8;
    const lateral=1.02+o.width*.5;
    const projecting=clamp(dz/Math.max(2,v),0,2.35);
    const future=r+across*projecting;
    const crossing=!aligned&&(Math.abs(future)<lateral||r*future<=0);
    if(aligned&&Math.abs(r)<lateral&&along>=0){
     const separation=clear-2.45;
     const desired=clamp(along+.48*(separation-v*profile.headway),0,limit*1.1);
     slow(Math.min(desired,Math.sqrt(Math.max(0,along**2+2*profile.brake*separation))),'跟车');
     if(clear<1.8+Math.max(0,v-along)*.52)emergency=true;
    }else if((crossing||Math.abs(r)<lateral)&&clear<Math.max(11,v*2.3)){
     if(!active||clear<7||o.type!=='car')stop(clear-1,o.type==='ped'?'礼让行人':o.type==='bike'?'礼让骑行':'路口让行');
     if(clear<2&&Math.abs(r)<lateral)emergency=true;
    }
   }
   if(input.camera&&this.time-input.camera.time<.65&&this.time>=input.camera.time)
    slow(input.camera.limit,'视觉限速');
   if(Number.isFinite(input.teacher)&&input.teacher>=0)slow(input.teacher,'影子速度学习');
   if(remain<1.15&&v<.05){
    if(!this.arrived)this.log('到达目的地');
    this.arrived=true;
   }
   if(this.arrived){target=0;action='已到达';steer=0}
   const gain=approach&&target>v?3:1.85;
   cmd=clamp(Math.min((target-v)*gain,bound),-Math.max(profile.brake+1,5.2),power);
   if(this.pace?.guard>0&&cmd> -this.pace.guard){cmd=-this.pace.guard;action='跟车制动'}
   if(emergency||this.arrived){cmd=urgentStop?-9.5:-8;if(!this.arrived)action='紧急制动'}
   this.target=target;
  }else{
   const parked=remain<6&&Math.abs(c.v)<.5&&dist(c,route.points.at(-1))<6;
   if(parked&&!this.arrived)this.log('到达目的地');
   this.arrived=parked;
   if(parked)action='已到达';
  }
  this.action=action;
  const old={x:c.x,z:c.z};
  const lastHeight=c.y||0,priorGas=c.throttle??0;
  const gripMode=this.conditions?.film?this.conditions:this.wet;
  advanceVehicle(c,dt,steer,input.gas||0,input.brake||0,cmd,gripMode,this.setup,this.terrain,net.express,
   zone?.lift||this.passing.glide?.lift||this.coastRequested,rapidBrake);
  // Summarise actual pedal output independently of planner intentions. A
  // driver already coasting on entry has no measured lift-off transition.
  if(street?.mid){
   const pass=this.approach??={lift:null,brake:null,detected:null,through:null,mode:this.auto?'auto':'manual'};
   if(pass.through===null){
    if(pass.mode!==(this.auto?'auto':'manual'))pass.mode='mixed';
    if(street.room>0){
     if(c.throttle<=.025&&priorGas>.025)pass.lift??=street.room;
     if(c.braking>.025)pass.brake??=street.room;
     if(street.subject)pass.detected??=street.room;
    }else pass.through=v*3.6;
   }
  }
  let {surface,outside}=pavementAt(net,c);
  if(!this.auto&&outside){
   c.x=old.x;c.z=old.z;c.v=0;c.accel=0;c.actuator=0;c.sideSpeed=0;c.yawRate=0;
   surface=pavementAt(net,c).surface;
   this.action='路缘 · 倒车或复位';
  }
  if(surface){
   const cos=Math.cos(c.yaw-surface.yaw);
   c.dir=cos<0?-1:1;c.roadS=surface.s;c.roadR=surface.r;
   c.y=surface.y;c.grade=surface.grade*cos;
  }else{c.dir=null;c.roadS=null;c.roadR=null;c.y=0;c.grade=0}
  const hits=new Set();
  for(const item of lab||view?actors:sensed){
   const o=lab||view?item:item.o;
   if(o.type==='marking')continue;
   if(Math.abs(o.x-c.x)>6||Math.abs(o.z-c.z)>6)continue;
   const contact=contactGeometry(c,o);
   if(!contact||hits.has(o.id))continue;
   hits.add(o.id);
   if(!this.lastHits.has(o.id)){
    this.lastContact={time:this.time,auto:this.auto,...contact};
    this.contacts++;this.log('接触 · '+o.id,this.lastContact);
   }
  }
  this.lastHits=hits;this.collision=hits.size>0;
  if(this.collision&&c.v>0)c.v=Math.min(c.v,1.2);
  if(!surface&&(Math.abs(c.x)>635||Math.abs(c.z)>515)){this.recover();return}
  this.meters+=Math.hypot(dist(c,old),c.y-lastHeight);
 }
}

