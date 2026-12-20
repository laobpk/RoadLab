import {makeExpress} from './drive_express.js';
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export const dist=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
export const heading=(a,b)=>Math.atan2(b.x-a.x,a.z-b.z);
export const shift=(p,s,r=0)=>({x:p.x+s*Math.sin(p.yaw)+r*Math.cos(p.yaw),z:p.z-s*Math.cos(p.yaw)+r*Math.sin(p.yaw),yaw:p.yaw});
export const axes=(base,p)=>({s:(p.x-base.x)*Math.sin(base.yaw)-(p.z-base.z)*Math.cos(base.yaw),r:(p.x-base.x)*Math.cos(base.yaw)+(p.z-base.z)*Math.sin(base.yaw)});
// Half-widths in metres. The junction pad also carries the turning arcs
// between the straight strips, including partially skewed intersections.
export const junctionHalf=10.9;
const cityMargin=7.7;
export const streets=['山海大道','林麓路','中环西路','云杉路','东港路','滨海大道'];
export const avenues=['北屿路','松桥路','星港大道','潮汐路','南岸路'];
export function makeNet(){
 const nodes=[],edges=[];
 for(let row=0;row<5;row++)for(let col=0;col<6;col++){
  const id=row*6+col;
  const x=(col-2.5)*240+Math.round(19*Math.sin(col*2.1+row*1.37));
  const z=(row-2)*240+Math.round(18*Math.cos(col*1.37-row*1.6));
  nodes.push({x,z,id,col,row,links:[]});
 }
 function connect(a,b){
  const u=nodes[a],v=nodes[b];
  u.links.push(b);v.links.push(a);
  edges.push({a,b,length:dist(u,v)});
 }
 for(const n of nodes){
  if(n.col<5)connect(n.id,n.id+1);
  if(n.row<4)connect(n.id,n.id+6);
 }
 const strips=edges.map(({a,b,length})=>{
  const {x,z}=nodes[a];
  return {x,z,length,dx:(nodes[b].x-x)/length,dz:(nodes[b].z-z)/length};
 });
 // Geometry only. Navigation applies heading penalties to select a lane,
 // which must never change whether the road under a tyre exists.
 function cityDistance(p){
  let nearest=Infinity;
  for(const e of strips){
   const x=p.x-e.x,z=p.z-e.z;
   const s=x*e.dx+z*e.dz;
   if(s<0||s>e.length)continue;
   nearest=Math.min(nearest,Math.abs(x*e.dz-z*e.dx));
  }
  return nearest;
 }
 const places=[
  ['port','东港码头',23,-65,-53],['park','云溪公园',8,67,62],
  ['tower','天际中心',15,-64,-62],['stadium','星湾体育场',19,72,-65],
  ['station','南岸车站',27,-62,-54],['harbor','白帆湾',5,-58,60],
  ['hill','北山观景台',0,63,55],['hotel','海风酒店',16,72,-55]
 ].map(([kind,name,node,dx,dz],id)=>({id,name,kind,node,x:nodes[node].x+dx,z:nodes[node].z+dz}));
 // Keep the original graph for city traffic. The navigation graph additionally
 // connects the two northern junctions through a bidirectional pass.
 const express=makeExpress(),all=nodes.map(n=>({...n,links:[...n.links]}));
 const stops=[0,...express.stops.map(p=>p.node),5];
 all[0].u=0;all[5].u=express.length;
 for(const p of express.stops)all.push({...p,id:p.node,u:p.s,links:[]});
 for(let j=1;j<stops.length;j++){
  const a=stops[j-1],b=stops[j];all[a].links.push(b);all[b].links.push(a);
 }
 const outside=(a,b)=>a>=30||b>=30;
 const name=(a,b)=>outside(a,b)?express.info((all[a].u+all[b].u)*.5):
  nodes[a].row===nodes[b].row?avenues[nodes[a].row]:streets[nodes[a].col];
 const length=(a,b)=>outside(a,b)?Math.abs(all[b].u-all[a].u):dist(nodes[a],nodes[b]);
 const on=(a,b,s,r=0)=>{
  if(!outside(a,b))return shift({...nodes[a],yaw:heading(nodes[a],nodes[b])},s,r);
  const dir=Math.sign(all[b].u-all[a].u),p=express.at(all[a].u+dir*s,dir*r);
  return {x:p.x,z:p.z,y:p.y,roadS:p.s,roadR:p.r,grade:p.grade*dir,dir,
   yaw:wrap(p.yaw+(dir<0?Math.PI:0)),k:p.k*dir,width:p.width};
 };
 const signal=id=>id<30&&nodes[id].links.length===4;
 const phase=(id,time)=>(time+id*7+3)%30;
 const green=(id,from,time)=>{
  if(!signal(id))return true;
  const t=phase(id,time);
  return nodes[id].row!==nodes[from].row?t<13:t>=15&&t<28;
 };
 const limit=(a,b)=>outside(a,b)?16.67:[0,5].includes(nodes[a].col)&&nodes[b].col===nodes[a].col?20:16.67;
 return {nodes,edges,cityDistance,places,on,signal,phase,green,name,limit,express,all,stops,outside,length};
}

function cityPaved(net,p,distance){
 if(distance<=cityMargin)return true;
 return net.nodes.some(n=>Math.abs(n.x-p.x)<=junctionHalf&&Math.abs(n.z-p.z)<=junctionHalf);
}
function onExpress(p){
 return p.dist<=p.width-.78&&!(p.dual>.9&&Math.abs(p.r)<1.33);
}
function connection(road,p){return p.s<30||p.s>road.length-30}
function expressNear(net,car){
 if(car.z>=-462||car.z>=-510&&car.x>=-565&&car.x<=545)return null;
 const p=net.express.project(car);
 return p.dist<24&&p.s>.01&&p.s<net.express.length-.01?p:null;
}
export function pavementAt(net,car){
 const p=expressNear(net,car);
 if(p&&!connection(net.express,p))return {outside:!onExpress(p),surface:p};
 const d=net.cityDistance(car),city=cityPaved(net,car,d);
 // Both branches overlap near the two mountain/coast portals. Only a
 // valid piece of the connector can replace a valid city street.
 if(p&&onExpress(p)&&(!city||p.dist<d))return {outside:false,surface:p};
 return {outside:!city,surface:null};
}

// Project onto the nearest directed street, with a small heading penalty near crossings.
export function locate(net,car){
 let best={cost:Infinity};
 const p=expressNear(net,car);
 if(p){
  if(!connection(net.express,p)||onExpress(p)||!cityPaved(net,car,net.cityDistance(car))){
   const dir=Math.cos(car.yaw-p.yaw)<0?-1:1;
   const j=net.stops.findIndex(id=>net.all[id].u>=p.s);
   const a=net.stops[dir>0?j-1:j],b=net.stops[dir>0?j:j-1];
   const cost=p.dist+5*Math.abs(Math.sin(car.yaw-p.yaw));
   best={a,b,s:Math.abs(p.s-net.all[a].u),length:net.length(a,b),r:dir*p.r,dir,
    cost,dist:p.dist,width:p.width,roadS:p.s};
   if(car.z<-510)return best;
  }
 }
 for(const e of net.edges){
  const base=net.on(e.a,e.b,0);
  const {s,r}=axes(base,car),along=clamp(s,0,e.length),delta=wrap(car.yaw-base.yaw);
  const cost=Math.hypot(s-along,r)+5*Math.abs(Math.sin(delta));
  if(cost>=best.cost)continue;
  const rev=Math.cos(delta)<0;
  best={a:rev?e.b:e.a,b:rev?e.a:e.b,s:rev?e.length-along:along,r:rev?-r:r,length:e.length,cost,dist:Math.hypot(s-along,r)};
 }
 return best;
}

// Search directed junction pairs. Do not route a U-turn through an intersection.
export function pathTo(net,pose,goal){
 const {all:nodes}=net,start=locate(net,pose);
 let open=[{ids:[start.a,start.b],cost:start.length-start.s}],seen=new Set();
 while(open.length){
  open.sort((l,r)=>r.cost-l.cost);
  const {ids,cost}=open.pop(),b=ids.at(-1),a=ids.at(-2);
  if(b===goal)return ids;
  const key=a*nodes.length+b;
  if(seen.has(key))continue;
  seen.add(key);
  const h=net.on(a,b,net.length(a,b)).yaw;
  for(const c of nodes[b].links){
   if(c===a)continue;
   const turn=Math.abs(wrap(net.on(b,c,0).yaw-h))>.5;
   open.push({ids:[...ids,c],cost:cost+net.length(b,c)+(turn?31:0)});
  }
 }
 throw Error('未找到通往目的地的道路');
}
export const spawn=net=>net.on(27,21,60,1.8);

