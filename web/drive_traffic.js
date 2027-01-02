// Deterministic right-hand traffic. Distances and velocities use metres, seconds.
// The public actor records are free of meshes and path internals.
import * as T from './three.js';
import {vehicleModel} from './scene.js';
import {deliveryScene} from './drive_sight.js';
import {makeCrossingVan} from './drive_van.js';
import {createTemper} from './drive_temper.js';

const {sin,cos,hypot,sqrt,abs,min,max,PI}=Math;
const cut=16, clamp=(v,a,b)=>max(a,min(b,v));
const distance=(a,b)=>hypot(a.x-b.x,a.z-b.z);
const forward=(a,b)=>(b.x-a.x)*sin(a.yaw)-(b.z-a.z)*cos(a.yaw);
const lateral=(a,b)=>(b.x-a.x)*cos(a.yaw)+(b.z-a.z)*sin(a.yaw);
const angle=(a,b)=>Math.atan2(sin(b-a),cos(b-a));
const pavement=w=>w.center?clamp((abs(w.pos)-7.64)/.5,0,1)*.14:.14;

// Optional per-car fault for scenario replays. Both rear lamps and the
// high-mounted stop light follow this circuit. Never change motion or intent.
export function brakeLampsOn(actor,time){
 switch(actor.brakeLamp){
  case 'stuck-on':return true;
  case 'failed':return false;
  case 'flicker':return Math.floor(time*4)%2===0;
  default:return !!actor.braking;
 }
}

// Each turn connects lane tangents. Resample in metres so cars keep their speed on curves.
function turn(p,q){
 const da=angle(p.yaw,q.yaw),same=abs(da)<.2;
 const r=(p.x-q.x)*cos(q.yaw)+(p.z-q.z)*sin(q.yaw);
 const reach=same?distance(p,q)/2:clamp(r/sin(da),2,30);
 const mx=p.x+reach*sin(p.yaw),mz=p.z-reach*cos(p.yaw);
 const out=[{...p,s:0}];
 for(let i=1;i<=24;i++){
  const u=i/24,m=1-u;
  const x=m*m*p.x+2*m*u*mx+u*u*q.x,z=m*m*p.z+2*m*u*mz+u*u*q.z;
  const yaw=Math.atan2(m*(mx-p.x)+u*(q.x-mx),-m*(mz-p.z)-u*(q.z-mz));
  const prev=out[i-1];
  out.push({x,z,yaw,s:prev.s+hypot(x-prev.x,z-prev.z)});
 }
 return out;
}

function intersect(a,b){
 // Conservative reservation with full traversal paths. Parallel lanes can proceed together.
 for(let i=0;i<a.length;i+=2)for(let j=0;j<b.length;j+=2){
  const x=a[i].x-b[j].x,z=a[i].z-b[j].z;
  if(x*x+z*z<9)return true;
 }
 return false;
}

// A separate fleet for the mountain pass and the coastal motorway. Coordinates
// always reference the same centreline, even when driving in reverse direction.
function expressTraffic(road,temper){
 const fleet=[];
 const {entry,exit,length}=road;
 let running=false;
 function settle(d){
  d.lane=d.home;d.change=null;d.lateralV=0;d.obj.indicator=0;
  d.review=1+4*d.style;d.hold=2+8*d.style;
 }
 function place(d){
  const {obj:a,s,dir,lane}=d;
  const p=road.at(s),r=dir*(1.85+(lane-1.85)*p.dual);
  const tangent=1-p.k*r;
  a.x=p.x+r*cos(p.yaw);a.z=p.z+r*sin(p.yaw);a.y=p.y;
  a.grade=dir*p.grade/tangent;
  const drift=Math.atan2(d.lateralV,max(a.v,16));
  a.yaw=angle(0,p.yaw+(dir<0?PI:0)+drift);
  a.roadR=r;a.roadS=s;
  // ds is horizontal centreline distance. Preserve speed over the road
  // surface on grades and along the shorter inside of a bend.
  d.scale=hypot(tangent,p.grade)/cos(drift);
  d.curvature=abs(p.k)/tangent;
 }
 function begin(density,ego,player){
  running=true;
  function stream(zone,dir,lane,lo,hi,pitch,speed){
   const start=dir>0?lo:hi,end=dir>0?hi:lo;
   const n=max(1,Math.round((hi-lo)/pitch*density));
   for(let i=0;i<n;i++){
    const phase=(i+(lane>4?.74:.31)+.09*sin(i*5+dir*17+lane*9))/n;
    const style=.5+.5*sin(i*2.39+dir*3.21+lane*19);
    // Occasional faster vehicles in the cruising lane catch slower traffic.
    const touring=lane>4&&style>.29&&style<.48;
    const cruise=lane>4&&style>.74?30.2+2*style:
     (touring?22.84:speed)+(lane>4?.6:1.25)*sin(17.3*i+lane*6+dir*4);
    const obj={id:'express-'+fleet.length,type:'car',length:4.5,width:1.86,
      v:cruise,braking:false,yielding:false,express:true,zone,dir};
    const d={obj,s:start+(end-start)*phase,start,end,dir,home:lane,style,cruise,active:true};
    settle(d);
    place(d);
    if(distance(obj,ego)<135)d.active=false;
    fleet.push(d);
   }
  }
  // Two-way motorway with independent inner and outer lane cruising speeds.
  for(const dir of [1,-1]){
   stream('highway',dir,2.45,entry-50,exit+50,430,31.2);
   stream('highway',dir,6.10,entry-50,exit+50,340,25.4);
  }
  // Single-lane approach traffic comes from the opposite end of the pass.
  const incoming=cos(player.yaw-ego.yaw)>=0?-1:1;
  stream('mountain',incoming,1.85,66,entry-150,490,14.2);
  stream('mountain',incoming,1.85,exit+150,length-66,390,14.2);
 }
 function respawn(d,ego){
  const at=road.at(d.start,d.home*d.dir);
  if(distance(at,ego)<255)return;
  for(const leader of fleet){
   if(!leader.active||d.dir!==leader.dir||abs(leader.obj.roadR-at.r)>2.5)continue;
   if(abs(leader.s-d.start)<95)return;
  }
  settle(d);
  d.s=d.start;d.active=true;
  d.obj.v=d.cruise;
  place(d);
 }
 // A signalled car reserves its destination, but still occupies its source.
 // This also prevents a simultaneous swap between adjacent drivers.
 function occupies(d,lane){
  return abs(d.lane-lane)<2.25||d.change&&(d.change.to===lane||d.change.from===lane);
 }
 function canMove(d,to,ego,player){
  const v=d.obj.v,dir=d.dir;
  if(v<19||min(d.s-entry,exit-d.s)<325)return false;
  function clear(gap,speed,isPlayer){
   const closing=gap>0?d.cruise-speed:speed-v;
   // Judge the rear opening at estimated lane entry. Keep a margin even
   // if the approaching driver maintains speed throughout the signal.
   if(isPlayer&&gap<0){
    const entryTime=(1.85-.58*d.style)+.58*(4.34-.86*d.style);
    return -gap>Math.max(25,5+speed*(.93-.16*d.style))+max(0,closing)*(entryTime+.65);
   }
   const base=isPlayer?64:10+(gap>0?v:speed)*(1.56-.22*d.style);
   return abs(gap)>base+max(0,closing)*(isPlayer?9:6);
  }
  for(const o of fleet){
   if(o===d||!o.active||o.dir!==dir||!occupies(o,to))continue;
   if(!clear(dir*(o.s-d.s),o.obj.v,false))return false;
  }
  // A driver may be preparing a move without indicating. Leave the same
  // space on both lanes around them and allow for a fast car approaching.
  if(dir*player.r>0&&!clear(dir*(player.s-d.s),max(0,ego.v),true))return false;
  return true;
 }
 function consider(d,ego,player,dt){
  if(d.obj.zone!=='highway'||d.change)return;
  d.hold-=dt;d.review-=dt;
  if(d.hold>0||d.review>0)return;
  d.review=.28+.32*(1-d.style);
  const passing=d.lane>4,to=passing?2.45:6.1;
  if(!canMove(d,to,ego,player))return;
  let gap=Infinity,speed=Infinity;
  function inspect(s,u){
   const ahead=d.dir*(s-d.s);
   if(ahead>0&&ahead<gap){gap=ahead;speed=u}
  }
  for(const o of fleet){
   if(o!==d&&o.active&&o.dir===d.dir&&occupies(o,6.1))inspect(o.s,o.obj.v);
  }
  if(abs(player.r*d.dir-6.1)<2.1)inspect(player.s,ego.v);
  if(passing){
   // Only pass a demonstrably slower vehicle, never to gain a tiny gap.
   if(d.cruise-speed<2.1||gap>107+49*d.style||gap<36)return;
  }else if(gap<165+max(0,d.cruise-speed)*12+36*d.style)return;
  d.change={from:d.lane,to,t:-(1.85-.58*d.style),duration:4.34-.86*d.style};
  d.obj.indicator=passing?-1:1;
 }
 function slide(d,ego,player,dt){
  const c=d.change;
  if(!c)return;
  // Recheck the projected front and rear gaps throughout the signal lead-in.
  if(c.t<=0&&!canMove(d,c.to,ego,player)){
   d.change=null;d.obj.indicator=0;d.hold=2;
   return;
  }
  c.t+=dt;
  if(c.t<=0)return;
  const x=min(1,c.t/c.duration),span=c.to-c.from;
  d.lane=c.from+span*x*x*x*(10+x*(-15+6*x));
  d.lateralV=span*30*x*x*(1-x)*(1-x)/c.duration;
  if(x===1){
   d.change=null;d.obj.indicator=0;
   d.hold=5+4*d.style;
  }
 }
 function plan(d,ego,player,dt,time){
  const a=d.obj,v=a.v,dir=d.dir;
  const gap=dir*(player.s-d.s);
  // During tapers or a lane change by this NPC, motion of its own lane
  // centre could otherwise look like the player drifting into its path.
  let response=null;
  if(temper.enabled&&a.zone==='highway'&&!d.change&&dir*player.r>1.35&&
     gap>0&&gap<85&&min(d.s-entry,exit-d.s,player.s-entry,exit-player.s)>220){
   response=temper.observe(a,ego,dt,time,gap,dir*(player.r-a.roadR),
    angle(player.yaw+(dir<0?PI:0),ego.yaw),d.cruise,true);
  }
  // When still visible at the tunnel portal, keep moving through the taper.
  const tail=dir*(d.s-d.end);
  let free=response?.free??d.cruise;
  if(a.zone==='highway'&&tail>0)free=min(free,sqrt(16*16+6*max(0,155-tail)));
  free=min(free,sqrt(3.7/max(.00001,d.curvature)));
  let acceleration=clamp((free-v)*1.4,-4,2.3);
  a.yielding=false;
  function follow(gap,u,courtesy){
   const margin=gap-4.5;
   const timeGap=courtesy?1.85:1.32;
   const request=.38*(margin-3.8-v*timeGap)+1.19*(u-v);
   const brakeLimit=sqrt(max(0,u*u+9*max(0,margin-3)));
   const bound=min(request,1.8*(brakeLimit-v));
   if(courtesy&&bound<acceleration)a.yielding=true;
   acceleration=min(acceleration,bound);
  }
  for(const other of fleet){
   if(!other.active||other===d||other.dir!==dir)continue;
   const gap=dir*(other.s-d.s);
   if(gap<=0||gap>145)continue;
   const lateral=abs(a.roadR-other.obj.roadR);
   if(lateral>2.15&&!(other.change&&occupies(other,d.lane))&&!(d.change&&occupies(d,other.lane))){
    // At the end of a visible run the lanes narrow to a single lane.
    const taper=dir>0?exit-d.s:d.s-entry;
    if(taper>24||a.zone!=='highway')continue;
   }
   follow(gap,other.obj.v,false);
  }
  if(gap>0&&gap<170&&cos(ego.yaw-a.yaw)>.2){
   const offset=dir*(player.r-a.roadR);
   const fromEntry=dir>0?player.s-entry:exit-player.s;
   // The auxiliary lane also feeds back into the outer lane *after*
   // the exit. The two main lanes then narrow into a single connector.
   // Treat the vehicle ahead in that funnel as a leader before the
   // road physically squeezes the bodies together, in either direction.
   const fromExit=dir>0?player.s-exit:entry-player.s;
   const ramp=d.lane>4&&offset>1.35&&offset<5.4;
   const merging=ramp&&fromEntry>=-145&&fromEntry<=175||
    a.zone==='highway'&&fromExit>=0&&fromExit<240&&(ramp||fromExit>=90);
   const dyaw=angle(player.yaw+(dir<0?PI:0),ego.yaw);
   const across=sin(dyaw)*ego.v,along=max(0,ego.v*cos(dyaw));
   // An abrupt close from behind needs room to match speed before
   // the observed drift reaches our lane. Do not infer drift from the
   // road bend or extend the horizon when travelling side by side.
   const horizon=1.2+clamp((v-along-4)/2.5,0,3.2);
   const entering=abs(offset)<4.1&&offset*across<0&&abs(offset)-abs(across)*horizon<2.05;
   if(merging||entering||abs(offset)<2.1||d.change&&abs(player.r*dir-d.change.to)<2.1)
    follow(gap,along,merging||abs(offset)>1.3);
  }
  if(response)acceleration=temper.apply(response,acceleration);
  d.next=max(0,v+dt*clamp(acceleration,-7.5,2.3));
  a.braking=acceleration<-.6||d.next<.2;
 }
 function clear(){
  running=false;fleet.length=0;
 }
 function update(dt,ego,density,actors,time){
  const player=road.project(ego);
  if(player.dist>16){clear();return}
  if(!running)begin(density,ego,player);
  for(const d of fleet)if(!d.active)respawn(d,ego);
  for(const d of fleet)if(d.active)consider(d,ego,player,dt);
  for(const d of fleet)if(d.active)plan(d,ego,player,dt,time);
  for(const d of fleet){
   if(!d.active)continue;
   const a=d.obj;
   slide(d,ego,player,dt);
   d.s+=d.dir*(a.v+d.next)*.5*dt/d.scale;
   a.v=d.next;
   if(d.dir*(d.s-d.end)>0){
    const far=distance(a,ego)>255;
    const behind=forward(ego,a)<-40&&abs(d.s-player.s)>40;
    if(far||behind||d.s<28||d.s>length-28){
     d.active=false;continue;
    }
   }
   place(d);
   actors.push(a);
  }
 }
 return {update,clear,fleet};
}

export function makeTraffic(scene,net){
 const {nodes,edges}=net;
 const actors=[],drivers=[],walkers=[],reservations=new Set();
 let seed,focus={x:0,z:0},cityCount,encounter=null,suspended=null;
 const temper=createTemper();
 const express=net.express?expressTraffic(net.express,temper):null;
 const random=()=>((seed=seed*16807%2147483647)/2147483647);
 const graphics=scene?trafficModels(scene):null;
 function actor(type,p,length,width,v){
  const a={type,id:'npc-'+actors.length,x:p.x,y:type==='car'?0:.14,z:p.z,yaw:p.yaw,v,length,width,braking:false};
  actors.push(a);
  return a;
 }
 function prepare(d){
  const {a,b,lane}=d;
  const seg=distance(nodes[a],nodes[b]);
  const p=net.on(a,b,seg-cut,lane);
  const options=nodes[b].links.filter(i=>i!==a).map(id=>{
   const next=net.on(b,id,cut,lane);
   return {id,next,delta:angle(p.yaw,next.yaw)};
  });
  const legal=options.filter(t=>abs(t.delta)<.42||(lane>3)===(t.delta>0));
  const choices=legal.length?legal:options;
  const target=choices[Math.floor(random()*choices.length)];
  d.c=target.id;
  d.line=seg-cut;
  d.curve=turn(p,target.next);
  d.indicator=abs(target.delta)<.42?0:Math.sign(target.delta);
  d.end=d.line+d.curve.at(-1).s;
  d.authorized=false;
 }
 function addCar(a,b,s,lane,v){
  const obj=actor('car',net.on(a,b,s,lane),4.5,1.86,v);
  const driver={a,b,lane,s,obj,speed:v};
  prepare(driver);drivers.push(driver);
 }
 function addCrossing(node,from,type,first){
  const isBike=type==='bike',side=random()>.5?1:-1;
  const center=net.on(node.id,from,11,0);
  const heading=center.yaw-side*PI/2;
  const start=net.on(node.id,from,11,side*11.5);
  const obj=actor(type,{...start,yaw:heading},isBike?1.78:.55,isBike?.62:.54,0);
  walkers.push({node:node.id,from,obj,center,yaw:heading,pos:-11.5,speed:isBike?4.5+random():1.65+.38*random(),
    dir:1,moving:false,wait:first?0:random()*14,phase:random()*6});
 }
 function addStroller(a,b,side){
  const length=distance(nodes[a],nodes[b])-38;
  const s=length*(.12+.76*random());
  const p=net.on(a,b,s+19,side*11.5);
  const obj=actor('ped',p,.55,.54,1.2+.6*random());
  walkers.push({obj,a,b,lane:side*11.5,pos:s,dir:1,length,speed:obj.v,phase:random()*6});
 }
 let density=1,delivery=null,sceneTraffic=null,extras=null;
 function reset(level=density,route='city',variant='truck',scripted=null){
  temper.reset();
  delivery=route==='sight'?deliveryScene(net,variant):null;
  sceneTraffic=scripted;extras=null;
  encounter=suspended=null;
  density=Number.isFinite(level)?clamp(level,0,1):density;
  seed=772991;
  express?.clear();
  drivers.length=0;actors.length=0;walkers.length=0;reservations.clear();
  const start=nodes.find(n=>n.col===3&&n.row===4);
  const second=nodes.find(n=>n.col===3&&n.row===3);
  for(const e of edges){
   const first=e.a===start?.id&&e.b===second?.id||e.b===start?.id&&e.a===second?.id;
   for(const [a,b] of [[e.a,e.b],[e.b,e.a]]){
    if(!density||(!first&&density<1&&random()>density))continue;
    if(first&&a===start.id){
     addCar(a,b,103,1.8,7.2);
    }else{
     const lane=random()>.47?1.8:5.4;
     addCar(a,b,first?117:e.length*(.23+.49*random()),lane,8.4+random()*5.6);
    }
   }
   if(density&&(first||random()<.64*density))addStroller(e.a,e.b,random()>.5?1:-1);
  }
  for(const node of nodes){
   if(!density||(density<1&&random()>density))continue;
   const first=node===second&&node.links.includes(start?.id);
   const links=node.links;
   const j=first?links.indexOf(start.id):Math.floor(random()*links.length);
   addCrossing(node,links[j],'ped',first);
   if(node.links.length>=3)addCrossing(node,links[(j+1)%links.length],'bike',false);
  }
  // Leave the chosen approach free at spawn. Remove only after seeding
  // so the rest of the city starts identically in every sight comparison.
  if(delivery||route==='turn'){
   const from=delivery?13:4,to=from+1;
   for(let i=drivers.length-1;i>=0;i--){
    const d=drivers[i];
    if(d.a===from&&d.b===to||delivery&&d.a===to&&d.b===from){
     actors.splice(actors.indexOf(d.obj),1);drivers.splice(i,1);
    }
   }
  }
  if(delivery)actors.push(...delivery.actors);
  cityCount=actors.length;
 }
 function stepWalker(w,dt,time,ego){
  const a=w.obj;
  if(!w.center){
   w.pos+=dt*w.speed*w.dir;
   if(w.pos>=w.length||w.pos<=0)w.dir*=-1;
   const p=net.on(w.a,w.b,w.pos+19,w.lane);
   a.x=p.x;a.z=p.z;a.yaw=p.yaw+(w.dir<0?PI:0);
  }else{
   if(!w.moving){
    w.wait-=dt;
    if(w.wait>0)return;
    // Recheck both directions before leaving the kerb. The centre of each arm
    // is 11 m from the junction, well within the red phase's stop lines.
    const green=net.signal(w.node)&&(net.green(w.node,w.from,time)||net.green(w.node,w.from,time+19.3/w.speed));
    if(green){w.wait=.32;return}
    for(const d of reservations){
     if(d.b===w.node&&(d.a===w.from||d.c===w.from)){w.wait=.32;return}
    }
    function busy(o){
     const dx=o.x-w.center.x,dz=o.z-w.center.z;
     if(abs(dx)>55||abs(dz)>55)return false;
     // A turning car can already straddle the near end of the crossing
     // while the centre of the zebra is far outside its forward cone.
     // Test the body against the entire kerb-to-kerb strip before stepping
     // out. A car waiting behind the stop line leaves this strip clear.
     if(abs(dx)<16&&abs(dz)<16){
      const c=abs(cos(o.yaw-w.yaw)),s=abs(sin(o.yaw-w.yaw));
      const length=(o.length??4.5)*.5,width=(o.width??1.86)*.5;
      const along=dx*sin(w.yaw)-dz*cos(w.yaw);
      const side=dx*cos(w.yaw)+dz*sin(w.yaw);
      if(abs(along)<11.5+c*length+s*width&&abs(side)<s*length+c*width+a.width*.5+.6)return true;
     }
     const along=forward(o,w.center);
     if(abs(lateral(o,w.center))>8.15)return false;
     return along> -3 && (along<2.7||along<o.v*2.7+2.3);
    }
    if(busy(ego)||drivers.some(d=>busy(d.obj))){w.wait=.42;return}
    w.moving=true;
   }
   w.pos+=dt*w.speed*w.dir;
   a.v=w.speed;
   if(abs(w.pos)>=11.5){
    w.pos=11.5*w.dir;w.dir*=-1;
    a.v=0;w.wait=10+random()*16;w.moving=false;
   }
   a.x=w.center.x+sin(w.yaw)*w.pos;
   a.z=w.center.z-cos(w.yaw)*w.pos;
   a.yaw=w.yaw+(w.dir<0?PI:0);
  }
  a.y=pavement(w);w.phase+=dt*a.v*4.7;
 }
 function plan(d,dt,time,ego){
  const a=d.obj,remaining=d.line-d.s;
  let response=null;
  if(temper.enabled&&d.s>cut+2&&remaining>4&&abs(a.x-ego.x)<48&&abs(a.z-ego.z)<48){
   const s=forward(a,ego),r=lateral(a,ego);
   if(d.lane+r>.5&&d.lane+r<7.3&&s<remaining)
    response=temper.observe(a,ego,dt,time,s,r,angle(a.yaw,ego.yaw),d.speed,remaining>55);
  }
  let target=response?.free??d.speed;
  if(d.indicator&&remaining<25)target=min(target,sqrt(30+5*max(0,remaining)));
  // The stop line is at 14 m. Keep the nose 0.6 m behind the line.
  if(remaining<38&&!d.authorized){
   let wait=!net.green(d.b,d.a,time);
   if(!wait){
    // Allow an earlier vehicle to clear the junction before reserving a turn.
    // The ego car might be steered by a human, so don't assume its route.
    const junction=nodes[d.b],r=distance(junction,ego);
    const approaching=forward(ego,junction)>0&&abs(lateral(ego,junction))<9;
    // A green light also releases oncoming cars. Allow for the time needed
    // to accelerate from the line and clear their lane on a left turn.
    if(d.indicator<0&&approaching&&cos(a.yaw-ego.yaw)<-.75&&r<min(90,19+max(0,ego.v)*4.5))wait=true;
    if(r<14.3||(!net.signal(d.b)&&approaching&&ego.v>.5&&r<min(42,16+ego.v*2.65)))wait=true;
   }
   if(!wait){
    for(const other of reservations)if(other.b===d.b&&intersect(other.curve,d.curve)){wait=true;break}
   }
   if(!wait)for(const w of walkers){
    if(w.node!==d.b||!w.moving)continue;
    if(w.from===d.a||w.from===d.c){wait=true;break}
   }
   // Only the lead vehicle in an incoming lane may reserve the intersection.
   // Otherwise a follower processed first can lock the route of the car it follows.
   if(!wait&&remaining<=13&&!drivers.some(p=>p.a===d.a&&p.b===d.b&&p.lane===d.lane&&p.s>d.s)){
    d.authorized=true;d.obj.crossing=d.b;reservations.add(d);
   }
   if(wait)target=min(target,sqrt(8*max(0,remaining-.95)));
  }
  const fx=sin(a.yaw),fz=-cos(a.yaw);
  function follow(b){
   const dx=b.x-a.x,dz=b.z-a.z;
   if(abs(dx)>45||abs(dz)>45)return;
   const z=dx*fx+dz*fz;
   if(z<.1||z>43)return;
   const dv=angle(a.yaw,b.yaw);
   const side=abs(dx*fz-dz*fx);
   const half=(abs(cos(dv))*(b.width??1.86)+abs(sin(dv))*(b.length??4.5))*.5;
   if(side>1.12+half)return;
   if(side>2.2&&b.type==='car'&&abs(dv)>1.8&&remaining<7)return;
   const gap=z-a.length/2-.5*(abs(sin(dv))*(b.width??1.86)+abs(cos(dv))*(b.length??4.5));
   const lead=max(0,(b.v??0)*cos(dv));
   target=min(target,sqrt(max(0,lead*lead+7*(gap-1.8))),max(0,(gap-1.6)/1.16+.45*lead));
  }
  follow(ego);
  for(const b of actors)if(a!==b&&b.type!=='marking')follow(b);
  a.braking=a.v>target+.4||target<.35;
  a.indicator=a.turn=remaining<28?d.indicator:0;
  d.nextV=a.v+clamp(target-a.v,-5.8*dt,2.1*dt);
  if(response){
   const accel=temper.apply(response,(d.nextV-a.v)/dt);
   d.nextV=max(0,a.v+accel*dt);
   a.braking||=accel<-.6;
  }
 }
 function advance(d,dt){
  const a=d.obj;
  d.s+=.5*(a.v+d.nextV)*dt;a.v=d.nextV;
  if(d.s>=d.end){
   reservations.delete(d);d.obj.crossing=null;
   d.s=cut+d.s-d.end;d.a=d.b;d.b=d.c;prepare(d);
  }
  if(d.s<d.line){
   const q=net.on(d.a,d.b,d.s,d.lane);
   a.x=q.x;a.z=q.z;a.yaw=q.yaw;
  }else{
   const s=d.s-d.line;
   let i=1;
   while(i<d.curve.length-1&&d.curve[i].s<s)i++;
   const p=d.curve[i-1],q=d.curve[i],u=(s-p.s)/(q.s-p.s);
   a.x=p.x+u*(q.x-p.x);a.z=p.z+u*(q.z-p.z);
   a.yaw=p.yaw+u*angle(p.yaw,q.yaw);
  }
 }
 function setEncounter(fn=null,first=[],ego=null){
  // Keep the live world's RNG, lane reservations and vehicle objects intact.
  if(fn===null){
   if(suspended){
    actors.length=0;actors.push(...suspended.actors);focus=suspended.focus;
    encounter=suspended=null;
   }
   return;
  }
  if(typeof fn!=='function')throw new TypeError('Encounter must be a function');
  suspended??={actors:actors.slice(),focus};
  encounter=fn;
  actors.length=0;actors.push(...first);focus=ego??focus;
 }
 reset();
 return {actors,reset,setEncounter,setTemper:temper.setTemper,temperStats:temper.temperStats,update(dt,time,ego){
  focus=ego;
  if(encounter){
   const frame=encounter(dt,time,ego);
   if(frame!==actors){actors.length=0;actors.push(...frame)}
   return;
  }
  // Traffic plans from the visible body centre, not the axle midpoint.
  // Keep its read-only view separate from the player's navigation pose.
  if(ego.centerForward){
   const d=ego.centerForward/hypot(1,ego.grade??0);
   ego={x:ego.x+d*sin(ego.yaw),z:ego.z-d*cos(ego.yaw),yaw:ego.yaw,
    v:ego.v,length:ego.length,width:ego.width,type:ego.type};
  }
  actors.length=cityCount;
  if(sceneTraffic){
   extras=sceneTraffic(dt,time,ego);
   actors.push(...extras);
  }
  delivery?.update(time+dt);
  for(const w of walkers)stepWalker(w,dt,time,ego);
  for(const d of drivers)plan(d,dt,time,ego);
  for(const d of drivers)advance(d,dt);
  if(express){
   if(density&&ego.z<=-500)express.update(dt,ego,density,actors,time);
   else if(express.fleet.length)express.clear();
  }
 },render(time){
  if(!graphics)return;
  if(encounter)graphics([],[],focus,time,null,actors);
  else graphics(drivers,walkers,focus,time,express?.fleet,extras??delivery?.actors);
 }};
}

// Split the common geometry once so instance paint never tints tyres or glass.
// Lamps and articulated people likewise use a few shared dynamic buffers.
function trafficModels(scene){
 const paints=[0xf5bf42,0x2565b0,0xb1c1cc,0x732f58,0xe5e9ee,0xa92e36,0x147673,0x243748];
 const coats=[0xff724b,0x2874a6,0xffc75a,0x9c69c5,0xefb6ab,0x306461,0xf1f0ea];
 const cube=new T.BoxGeometry(),root=new T.Group();
 scene.add(root);
 const dummy=new T.Object3D(),matrix=new T.Matrix4(),color=new T.Color(),batches=[];
 const ink=new T.MeshStandardMaterial({color:0xffffff,roughness:.61});
 const light=new T.MeshBasicMaterial({color:0xffffff});
 function batch(geo,material,capacity){
  const b=new T.InstancedMesh(geo,material,capacity);
  b.count=0;b.frustumCulled=false;b.instanceMatrix.setUsage(T.DynamicDrawUsage);
  root.add(b);batches.push(b);return b;
 }
 function bakeCar(){
  const dest=new T.Group(),basic=c=>({color:c,flat:true}),paint={body:true};
  function mesh(p,g,c,x,y,z){
   const m=new T.Mesh(g);
   m.position.set(x,y,z);m.userData.colour=c;p.add(m);
   return m;
  }
  function box(p,c,x,y,z,w,h,d){const m=mesh(p,cube,c,x,y,z);m.scale.set(w,h,d);return m}
  const model=vehicleModel(dest,box,mesh,basic,paint);
  // Smoked sill trim, shoulder seams, door handles and inset wheel spokes.
  for(const side of [-1,1]){
   box(model,0x1d2932,.925*side,.254,0,.047,.085,2.3);
   box(model,0x293643,.932*side,.59,.13,.009,.63,.013);
   for(const z of [-.09,.94])box(model,0x344452,.935*side,.794,z,.024,.039,.165);
   for(const z of [-1.41,1.42])for(let n=0;n<5;n++){
    const k=2*PI*n/5;
    box(model,0x9aa7af,.977*side,.346+.084*cos(k),z+.084*sin(k),.015,.175,.035).rotation.x=k;
   }
  }
  box(model,0x0f1b28,0,.29,2.262,1.48,.098,.032);
  model.updateMatrixWorld();
  const layers=[0,1].map(()=>({pos:[],nor:[],rgb:[]}));
  model.traverse(m=>{
   if(!m.isMesh)return;
   const c=m.userData.colour;
   if(c===model.userData.lamp||c?.transparent)return;
   const {pos,nor,rgb}=layers[c===paint?0:1];
   const g=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();
   g.applyMatrix4(m.matrixWorld);
   pos.push(...g.attributes.position.array);
   nor.push(...g.attributes.normal.array);
   color.setHex(c===paint?0xffffff:c?.flat?c.color:c);
   for(let i=0;i<g.attributes.position.count;i++)rgb.push(color.r,color.g,color.b);
   g.dispose();
  });
  return layers.map(({pos,nor,rgb})=>{
   const result=new T.BufferGeometry();
   for(const [name,data] of [['position',pos],['normal',nor],['color',rgb]])result.setAttribute(name,new T.Float32BufferAttribute(data,3));
   return result;
  });
 }
 const bodyMaterial=new T.MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.14});
 const [shell,trim]=bakeCar().map(g=>batch(g,bodyMaterial,256));
 const parts=batch(cube,ink,1024),lamps=batch(cube,light,1024);
 const heads=batch(new T.SphereGeometry(1,9,7),ink,256);
 const rims=batch(new T.TorusGeometry(.29,.036,6,16),ink,128);
 const shadows=batch(cube,new T.MeshBasicMaterial({color:0x080e17,transparent:true,opacity:.57,depthWrite:false}),256);
 function put(target,m,c){
  const i=target.count;
  if(i>=target.instanceMatrix.count)return;
  target.setMatrixAt(i,m);
  if(c!=null)target.setColorAt(i,color.setHex(c));
  target.count++;
 }
 const base=new T.Object3D();
 function part(pool,c,x,y,z,w,h,d,rx=0,ry=0){
  dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,0);dummy.scale.set(w,h,d);dummy.updateMatrix();
  put(pool,matrix.multiplyMatrices(base.matrix,dummy.matrix),c);
 }
 function position(a,height){
  base.scale.set(1,1,1);
  base.position.set(a.x,height,a.z);base.rotation.set(Math.atan(a.grade||0),-a.yaw,0,'YXZ');base.updateMatrix();
 }
 const navy=0x1a2739,dark=0x151c23,white=0xe6eeef,alloy=0x889fae;
 function drawCar(a,i,t){
  position(a,a.y||0);
  base.scale.set((a.width??1.86)/1.86,1,(a.length??4.5)/4.5);
  base.updateMatrix();
  put(shell,base.matrix,Number.isInteger(a.tint)?a.tint:paints[i%paints.length]);
  put(trim,base.matrix);
  part(shadows,null,.07,.034,.09,2.07,.008,4.66);
  const lit=brakeLampsOn(a,t);
  for(const side of [-1,1]){
   part(lamps,lit?0xff3225:0x952d2e,side*.637,.746,2.261,.38,.102,.03);
   part(lamps,0xe6f4ff,side*.54,.615,-2.232,.38,.074,.07);
   if((a.indicator??a.turn)===side&&Math.floor(t*2.8)%2===0){
    part(lamps,0xffaa0c,side*.73,.746,2.296,.212,.115,.026);
    part(lamps,0xffaa0c,side*.737,.61,-2.265,.166,.088,.078);
    part(lamps,0xffaa0c,side*1.058,1.026,-.739,.04,.045,.137);
   }
  }
  if(lit)part(lamps,0xff2737,0,1.414,.88,.54,.058,.047);
  part(parts,dark,0,.433,-2.24,1.18,.214,.052);
  part(parts,0x92a7b6,0,.435,-2.28,.43,.115,.04);
 }
 function drawPerson(a,i,phase,featured=false){
  const ride=a.type==='bike';
  position(a,a.y||0);
  if(featured&&a.height){
   base.scale.y=a.height/(ride?1.764:1.875);
   base.updateMatrix();
  }
  const pace=a.v?sin(phase):0,coat=featured?0xff673d:coats[i%coats.length],skin=featured||i%4?0xcb8861:0x9f6247;
  const hip=ride?.79:featured?.901-.069*pace*pace:.91-.05*pace*pace;
  const lean=ride?-.119:-.02;
  part(shadows,null,.065,.03,.074,.55,.008,ride?1.82:.62);
  part(heads,coat,0,hip+.305,lean,.233,.383,.176);
  part(parts,skin,0,hip+.617,lean*1.6,.13,.126,.13);
  part(heads,skin,0,hip+.767,lean*1.7,.137,.171,.146);
  part(heads,ride?0xffcc36:0x392c28,0,hip+.847,lean*1.7+.02,.151,.127,.167);
  if(ride)part(parts,0xffcc36,0,hip+.822,lean*1.7-.136,.287,.027,.152);
  if(featured||i%2===0)part(parts,navy,0,hip+.32,lean+.169,.319,.401,.132,lean*2);
  if(featured){
   part(heads,skin,0,hip+.752,lean*1.7-.141,.041,.049,.033);
   part(parts,ride?0x244458:0xffbc33,0,hip+.838,lean*1.7-.12,.289,.053,.153);
   part(parts,0x51cfc7,0,hip+.349,lean+.24,.341,.049,.024,lean*2);
   part(heads,0x762c1c,0,hip+.537,lean+.044,.174,.092,.154);
  }
  for(const d of [-1,1]){
   const walk=pace*d;
   let knee=ride?1.14:.56*walk,calf=ride?-.11:knee-.56*max(0,-walk);
   if(featured&&!ride){
    // Two-link leg IK: keep the sole on the crossing through the stance
    // phase, then bend the knee and raise the returning foot.
    const forward=.319*walk,down=hip-.094-(a.v?.125*max(0,d*cos(phase)):0);
    const reach=hypot(forward,down);
    knee=Math.atan2(forward,down)+Math.acos(clamp((reach*reach+.408**2-.4**2)/(.816*reach),-1,1));
    calf=Math.atan2(forward-.408*sin(knee),down-.408*cos(knee));
   }
   const ky=hip-.408*cos(knee),kz=-.408*sin(knee);
   const foot=ky-.4*cos(calf);
   const leg=d*(ride&&featured?.178:.105);
   part(parts,navy,leg,(hip+ky)/2,kz/2,.159,.439,.16,knee);
   part(parts,navy,leg,ky-.20*cos(calf),kz-.20*sin(calf),.132,.43,.126,calf);
   part(parts,white,leg,foot,kz-.40*sin(calf)-.057,.156,.105,.235);
   const upper=ride?.47:-.57*walk,lower=ride?(featured?1.3:1.16):upper+.32;
   const ey=hip+.52-.29*cos(upper),ez=lean-.29*sin(upper);
   part(parts,coat,d*.239,hip+.52-.145*cos(upper),lean-.145*sin(upper),.116,.32,.13,upper);
   if(featured)part(parts,0xffdb91,d*.239,hip+.52-.195*cos(upper),lean-.195*sin(upper),.121,.049,.137,upper);
   part(parts,coat,d*.239,ey-.137*cos(lower),ez-.137*sin(lower),.106,.304,.107,lower);
   part(heads,skin,d*.239,ey-.305*cos(lower),ez-.305*sin(lower),.065,.084,.065);
   if(featured)part(heads,dark,d*.059,hip+.786,lean*1.7-.135,.012,.014,.012);
   if(ride){
    part(rims,dark,0,.326,d*.57,1,1,1,0,PI/2);
    if(featured)for(let j=0;j<3;j++)part(parts,alloy,0,.326,d*.57,.022,.555,.021,-phase+j*PI/3);
    part(heads,0x8191a4,0,.326,d*.57,.085,.146,.146);
    part(parts,navy,0,.38,d*.405,.077,.097,.39,d*.44);
   }
  }
  if(ride){
   part(parts,coat,0,.449,0,.323,.146,.953);
   part(parts,dark,0,.714,.165,.328,.122,.527);
   part(parts,coat,0,.592,.167,.31,.218,.421);
   part(parts,navy,0,.674,-.557,.076,.737,.104,.117);
   part(parts,navy,0,featured?.982:1.037,-.515,.611,.06,.073);
   if(featured)part(parts,dark,0,.153,-.38,.49,.047,.212);
   part(lamps,0xffebbd,0,.971,-.607,.22,.103,.078);
   part(lamps,0xed5251,0,.636,.421,.23,.072,.033);
  }
 }
 let crossing;
 return (drivers,walkers,ego,t,outer,encounter)=>{
  for(const b of batches)b.count=0;
  if(crossing)crossing.root.visible=false;
  drivers.forEach((d,i)=>{if(distance(d.obj,ego)<260)drawCar(d.obj,i,t)});
  outer?.forEach((d,i)=>{if(d.active&&distance(d.obj,ego)<255)drawCar(d.obj,i,t)});
  encounter?.forEach((a,i)=>{
   if(distance(a,ego)>=255)return;
   if(a.van===true||a.type==='marking'){
    crossing??=makeCrossingVan(root);crossing.draw(a,t);
    if(!a.van)return;
    position(a,a.y||0);
    part(shadows,null,.035,.035,.01,2.22,.008,6.14);
   }else if(a.type==='car')drawCar(a,i,t);
   else if(a.type==='ped'||a.type==='bike'){
    // Bind the animation to distance so rewinding and replaying the same
    // encounter always produces the same stride or wheel orientation.
    const s=a.x*sin(a.yaw)-a.z*cos(a.yaw);
    drawPerson(a,i,s*(a.type==='bike'?1/.326:4.7),true);
   }
  });
  walkers.forEach((w,i)=>{if(distance(w.obj,ego)<145)drawPerson(w.obj,i,w.phase)});
  for(const b of batches){
   b.instanceMatrix.needsUpdate=true;
   if(b.instanceColor)b.instanceColor.needsUpdate=true;
  }
 };
}


