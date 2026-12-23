// One continuous, bidirectional road. Chainage u is horizontal centreline distance.
const {sin,cos,atan2,hypot,abs,min,max,floor,PI}=Math;
const bound=(x,a,b)=>max(a,min(b,x));
const smooth=x=>x*x*(3-2*x);
const fade=(v,a,b)=>smooth(bound((v-a)/(b-a),0,1));
const mix=(a,b,t)=>a+(b-a)*t;
const wrap=a=>atan2(sin(a),cos(a));
const heading=(p,q)=>atan2(q.x-p.x,p.z-q.z);
const distance=(p,q)=>hypot(q.x-p.x,q.z-p.z);
function step(p,d,yaw){return {x:p.x+d*sin(yaw),z:p.z-d*cos(yaw)}}

// Tangent circular fillets followed by short moving averages soften the steering transitions.
function centerline(controls){
 const raw=[controls[0]];
 function sample(q){
  const p=raw.at(-1),n=Math.ceil(distance(p,q));
  for(let j=1;j<=n;j++)raw.push({x:mix(p.x,q.x,j/n),z:mix(p.z,q.z,j/n)});
 }
 for(let i=1;i<controls.length-1;i++){
  const p=controls[i-1],q=controls[i],r=controls[i+1];
  const a=heading(p,q),da=wrap(heading(q,r)-a),t=Math.tan(abs(da)*.5);
  if(t<1e-5){sample(q);continue}
  const d=min(.475*distance(p,q),.475*distance(q,r),q.radius*t);
  const radius=d/t*Math.sign(da),begin=step(q,-d,a);
  sample(begin);
  const center=step(begin,radius,a+PI/2);
  const n=Math.ceil(abs(da*radius));
  for(let j=1;j<=n;j++)raw.push(step(center,-radius,a+da*j/n+PI/2));
 }
 sample(controls.at(-1));
 let points=raw;
 for(const span of [7,5,4]){
  points=points.map((p,i,ps)=>{
   const n=min(i,ps.length-i-1,span);
   let x=0,z=0;
   for(let k=i-n;k<=i+n;k++){x+=ps[k].x;z+=ps[k].z}
   return {x:x/(2*n+1),z:z/(2*n+1)};
  });
 }
 let total=0;
 points.forEach((p,i)=>{if(i)total+=distance(p,points[i-1]);p.s=total});
 const path=[];
 let j=1;
 for(let u=0;u<Math.ceil(total);u++){
  const s=u*total/Math.ceil(total);
  while(points[j].s<s)j++;
  const a=points[j-1],b=points[j],f=(s-a.s)/(b.s-a.s);
  path.push({x:mix(a.x,b.x,f),z:mix(a.z,b.z,f),s});
 }
 path.push(points.at(-1));
 for(let i=0;i<path.length;i++)path[i].yaw=heading(path[max(i-1,0)],path[min(path.length-1,i+1)]);
 for(let i=0;i<path.length;i++){
  const a=path[max(0,i-3)],b=path[min(i+3,path.length-1)];
  path[i].k=wrap(b.yaw-a.yaw)/(b.s-a.s);
 }
 return path;
}
// Uniform station spacing, with both endpoints included. Yaw is measured
// from -Z towards +X. Closed circuits wrap their own distance before lookup.
export function roadFrame(path,length,u,r=0){
 const s=bound(u,0,length),scale=(path.length-1)/length;
 const i=min(floor(s*scale),path.length-2),a=path[i],b=path[i+1],f=s*scale-i;
 const yaw=a.yaw+wrap(b.yaw-a.yaw)*f;
 return {s,r,x:mix(a.x,b.x,f)+r*cos(yaw),z:mix(a.z,b.z,f)+r*sin(yaw),
  y:mix(a.y,b.y,f),yaw,grade:mix(a.grade,b.grade,f),k:mix(a.k,b.k,f)};
}
let cache;
export function makeExpress(){
 if(cache)return cache;
 const path=centerline([
  [-600,-462],[-600,-690,130],[-815,-910,120],[-1040,-890,107],
  [-1130,-1100,76],[-1460,-1050,98],[-1610,-1180,89],
  [-1460,-1300,68],[-1120,-1290,72],[-1020,-1450,66],
  [-1220,-1580,84],[-1650,-1480,76],[-1950,-1660,90],
  [-1800,-1870,112],[-1440,-1930,99],[-1350,-2110,94],
  [-1560,-2350,164],[-1520,-2650,202],[-1270,-2940,280],
  [-800,-3240,585],[-100,-3270,520],[580,-3490,625],
  [1430,-3010,605],[1550,-2150,530],[1420,-1560,465],
  [980,-1160,470],[583,-970,188],[583,-465]
 ].map(([x,z,radius])=>({x,z,radius})));
 const length=path.at(-1).s,scale=(path.length-1)/length;
 const nearest=(x,z)=>path.reduce((q,p)=>hypot(p.x-x,p.z-z)<hypot(q.x-x,q.z-z)?p:q).s;
 const crest=nearest(-1470,-1930),entry=nearest(-1210,-2980),exit=nearest(1040,-1210);
 const bridge=nearest(1540,-2400);
 // Shared stationing for the scenery, road audio and bridge joint crossings.
 const portals=[[entry-80,entry-20],[exit+20,exit+80]],deck=[bridge-535,bridge+535];
 const joints=Array.from({length:21},(_,i)=>mix(deck[0],deck[1],i/20));
 function rockSide(s){
  const face=sin(.0083*s+.9);
  return Math.sign(face)*fade(abs(face),.02,.9)*(1-fade(s,4480,4750));
 }
 function elevation(s){
  const climb=fade(s,55,crest),descent=fade(s,crest,entry+840);
  return 148*climb-112*descent+7*fade(s,entry+1160,bridge)-43*fade(s,bridge+120,length-60)
    +3*sin(s/107)*fade(s,70,350)*(1-fade(s,crest-400,crest));
 }
 for(const p of path){
  p.y=elevation(p.s);p.grade=(elevation(p.s+1)-elevation(p.s-1))*.5;
 }
 function at(u,r=0){
  const point=roadFrame(path,length,u,r),s=point.s;
  const d=min(s-entry,exit-s),dual=fade(d,-240,-90),aux=fade(d,-150,-40)*(1-fade(d,180,260));
  // Flare the paved mouth where the city turning arcs meet the connector.
  // The same width drives the mesh and the kerb. Guard rails start at 22 m.
  const mouth=min(s,length-s);
  const width=4.65+4.275*dual+3.65*aux+2.8*(1-fade(mouth,40,126))+1.05*(1-fade(mouth,11,20));
  return Object.assign(point,{dual,aux,width});
 }
 // Local search on each simulation step, with full recovery from teleports.
 function project(car,hint=car.roadS){
  let best=Infinity,j=0;
  function scan(lo,hi,by){
   for(let i=max(0,lo);i<=min(path.length-1,hi);i+=by){
    const p=path[i],d=(p.x-car.x)**2+(p.z-car.z)**2;
    if(d<best){best=d;j=i}
   }
  }
  if(Number.isFinite(hint)){const i=Math.round(hint*scale);scan(i-16,i+16,1)}
  if(best>22**2){scan(0,path.length-1,20);scan(j-21,j+21,1)}
  const p=path[j],x=car.x-p.x,z=car.z-p.z;
  const s=bound(p.s+x*sin(p.yaw)-z*cos(p.yaw),0,length);
  const q=at(s),r=(car.x-q.x)*cos(q.yaw)+(car.z-q.z)*sin(q.yaw);
  return {...q,r,dist:hypot(car.x-q.x,car.z-q.z)};
 }
 const stops=[
  [30,'松岚山道',540],[31,'云顶垭口',crest],[32,'环湾入口',entry-275],
  [33,'望海大桥',bridge],[34,'白帆出口',exit+285]
 ].map(([node,name,s])=>({...at(s),name,node}));
 const info=u=>u<entry-240?'松岚山道':u<entry+180?'环湾入口':u<exit-180?
   abs(u-bridge)<550?'望海大桥':'S7 环湾高速':u<exit+240?'白帆出口':'滨海连接线';
 cache={at,project,length,crest,bridge,entry,exit,stops,info,portals,deck,joints,rockSide};
 return cache;
}

