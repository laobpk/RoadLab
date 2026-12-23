import * as T from '../three.js';
import {sample,LENGTH,SECTIONS} from './track.js';
import {random,materials,texture} from './materials.js';
import {VERGE} from './driving.js';

const {cos,sin,abs,PI,floor}=Math;
const wrap=s=>(s%LENGTH+LENGTH)%LENGTH;
const tint=new T.Color();
const up=(p,r,h=0)=>[p.x+r*cos(p.yaw),p.y+h,p.z+r*sin(p.yaw)];

// One indexed geometry per material per visible road chunk. The rails, kerbs
// and painted lines use exactly the same sampled heights as the centreline.
class Batch{
 constructor(){this.xyz=[];this.uv=[];this.rgb=[];this.index=[]}
 quad(a,b,c,d,color,light=1,uv=[0,0,1,1],bottom=light){
  const i=this.xyz.length/3,[u,v,U,V]=uv;
  this.xyz.push(...a,...b,...c,...d);this.uv.push(u,v,U,v,u,V,U,V);
  const {r,g,b:blue}=tint.setHex(color);
  for(const k of [bottom,bottom,light,light])this.rgb.push(r*k,g*k,blue*k);
  this.index.push(i,i+1,i+2,i+1,i+3,i+2);
 }
 add(group,mat){
  if(!this.index.length)return;
  const g=new T.BufferGeometry();
  for(const [key,data,n] of [['position',this.xyz,3],['color',this.rgb,3],['uv',this.uv,2]])
   g.setAttribute(key,new T.Float32BufferAttribute(data,n));
  g.setIndex(this.index);g.computeBoundingSphere();
  group.add(new T.Mesh(g,mat));
 }
}

function chunk(start,mat){
 const group=new T.Group(),rand=random(4912+start);
 const b=Object.fromEntries(Object.keys(mat).map(k=>[k,new Batch()]));
 const solid=b.solid;
 let p=sample(start);
 for(let s=start;s<start+168;s+=2){
  const q=sample(s+2),w=p.width*.5,W=q.width*.5;
  const shade=.86+.09*sin(s*.088)+.05*sin(s*.51);
  const pit=s<132,grid=pit||s>LENGTH-16;
  const clearing=(s>1950&&s<2310)||(s>7660&&s<8050)||(s>14130&&s<14540)||(s>17780&&s<19430);
  const shadow=t=>grid||clearing?1:1-.24*Math.max(0,sin(.074*t)+.33*sin(.73*t)+.23*cos(.45*t));
  const treeShadow=shadow(s);
  const span=(batch,x,X,y,Y,h,H,color,light=1,uv)=>
   batch.quad(up(p,x,h),up(p,X,H),up(q,y,h),up(q,Y,H),color,light,uv);
  b.tarmac.quad(up(p,-w),up(p,w),up(q,-W),up(q,W),0x70747c,shadow(s+2),
    [0,s*.16,1.65,s*.16+.32],treeShadow);
  if(s>=12052&&s<12188||s>=16854&&s<16910){
   // Visual concrete panels only. Banking is not part of the current road frame.
   span(b.tarmac,-w+.45,.25,-W+.45,.25,.012,.012,s%6?0xc3c0b7:0xb6b5af,treeShadow,[0,0,1,.5]);
   solid.quad(up(p,-w+.45,.02),up(p,.25,.02),up(sample(s+.043),-w+.45,.02),
    up(sample(s+.043),.25,.02),0x585854);
  }
  for(const sign of [-1,1]){
   const edge=(x,X,h,H,color,l=1,batch=solid,uv)=>
    span(batch,sign*(w+x),sign*(w+X),sign*(W+x),sign*(W+X),h,H,color,l,uv);
   edge(-.28,-.125,.012,.012,0xfbf9ed,.89*treeShadow);
   const curb=grid||abs(p.curvature)>.0022||abs(q.curvature)>.0022;
   edge(-.06,.62,0,curb?.062:0,curb?(s%4?0xe73728:0xf4ede3):0x757572,shade);
   const bank=t=>2+1.8*sin(.013*t+sign)+.5*sin(.09*t);
   const top=bank(s),end=bank(s+2);
   // The two legs at Karussell are only 28 m apart. Keep the inner hillside
   // and canopy clear of the opposite leg, also on the two tight hairpins.
   const inside=sign<0&&((s>=11760&&s<12460)||(s>=180&&s<320)||(s>=7380&&s<7590));
   edge(0,VERGE+.5,-.012,-.025,0x8da744,shade,b.grass,[0,s/6,.62,(s+2)/6]);
   b.grass.quad(up(p,sign*(w+VERGE),-.035),up(p,sign*(w+13),top),up(q,sign*(W+VERGE),-.035),up(q,sign*(W+13),end),0x819d48,shade,[0,s/6,2,(s+2)/6]);
   if(!inside)b.grass.quad(up(p,sign*(w+13),top),up(p,sign*(w+47),top-3),up(q,sign*(W+13),end),up(q,sign*(W+47),end-3),0x65834e,shade,[0,s/6,5,(s+2)/6]);
   const rail=VERGE,red=grid&&sign===1&&floor(s/10)%2;
   for(let j=0;j<3;j++){
    const h=.09+.24*j;
    edge(rail+.08,rail,h,h+.125,red?0x9c1616:0x70777a);
    edge(rail,rail+.08,h+.125,h+.24,red?0xfc3420:0xc7cdd0);
   }
   edge(rail+.08,rail+.18,.81,.83,0xe4e4e3);
   const post=(r,h,wide,col)=>{
    const a=sign*(w+r);
    solid.quad(up(p,a,0),up(p,a+wide,0),up(p,a,h),up(p,a+wide,h),col);
    solid.quad(up(p,a,0),up(q,sign*(W+r),0).map((v,i)=>v*.045+up(p,a,0)[i]*.955),
     up(p,a,h),up(q,sign*(W+r),h).map((v,i)=>v*.045+up(p,a,h)[i]*.955),col);
   };
   const fence=grid||s%1500<790;
   if(s%4===0)post(rail+.18,fence?3.42:.92,.095,0x515b5e);
   if(fence){
    const a=sign*(w+rail+.15),z=sign*(W+rail+.15);
    b.fence.quad(up(p,a,.8),up(q,z,.8),up(p,a,3.42),up(q,z,3.42),0xffffff,1,[0,0,2,2.62]);
    edge(rail+.14,rail+.14,3.4,3.44,0x626b6e);
   }
   if(s%32===0)edge(rail-.055,rail-.055,.22,.7,0xf05d20);
   if(pit&&sign===1)continue;
   for(let row=0;row<(inside?1:2);row++){
    const r=sign*(w+6.4+row*8+rand()*(inside?2.2:5)+(clearing?19:0));
    const height=(row?11:7)+rand()*10;
    const width=height*(.37+rand()*.33);
    const [x,y,z]=up(p,r,clearing?top-4:row?top-2:-1.12);
    const u=floor(rand()*4)*.25;
    for(let a=0;a<2;a++){
     const th=p.yaw+a*PI*.5+.45;
     const dx=cos(th)*width/2,dz=sin(th)*width/2;
     b.trees.quad([x-dx,y,z-dz],[x+dx,y,z+dz],[x-dx,y+height,z-dz],[x+dx,y+height,z+dz],
      0xf7ffeb,.65+rand()*.54,[u+.002,0,u+.248,1],.21);
    }
   }
  }
  p=q;
 }
 for(const [k,batch] of Object.entries(b))batch.add(group,mat[k]);
 return group;
}

function signMap(label,bg,fg,scale=1){
 return texture(1024,128,(g,w,h)=>{
  g.fillStyle=bg;g.fillRect(0,0,w,h);
  g.fillStyle=fg;g.textAlign='center';g.textBaseline='middle';
  g.font='italic 900 '+Math.round(88*scale)+'px Arial';
  g.fillText(label,w/2,h*.53,w*.72);
  g.fillStyle='#ff4028';
  for(const x of [12,42,72,910,940,970]){
   g.beginPath();g.moveTo(x,h);g.lineTo(x+52,0);g.lineTo(x+73,0);g.lineTo(x+21,h);g.fill();
  }
 });
}

function landmarks(scene){
 const station=s=>{
  const p=sample(s),g=new T.Group();
  g.position.set(p.x,p.y,p.z);g.rotation.set(Math.atan(p.grade),-p.yaw,0,'YXZ');
  scene.add(g);return g;
 };
 function box(g,x,y,z,w,h,d,color){
  const obj=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color}));
  obj.position.set(x,y,z);g.add(obj);return obj;
 }
 function panel(g,x,y,z,w,h,map,ry=0){
  const plane=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map}));
  plane.position.set(x,y,z);plane.rotation.y=ry;g.add(plane);return plane;
 }
 const main=station(0),w=sample(0).width/2+VERGE;
 for(const i of [-1,1]){
  box(main,w*i,3,0,.52,6,.82,0x393f46);
  box(main,w*i,1.08,0,.78,2.16,1.1,0xec3c23);
 }
 box(main,0,5.8,0,2*w+.6,1.7,.84,0x1a1f24);
 const banner=signMap('ROADLAB   RACING','#161b21','#fff');
 for(const i of [-1,1])panel(main,0,5.8,i*.44,w*2,1.65,banner,i===1?0:PI);
 const checker=texture(1024,64,(g,w,h)=>{
  g.fillStyle='#f5f4ec';g.fillRect(0,0,w,h);g.fillStyle='#121316';
  for(let i=0;i<48;i++)g.fillRect(i*w/48,i%2*32,w/48,32);
 });
 panel(main,0,.03,0,2*(w-VERGE),.62,checker).rotation.x=-PI/2;
 // T13 pit buildings and grandstand.
 const pit=signMap('NORDSCHLEIFE','#e33823','#fff',.86);
 for(let s=8;s<122;s+=16){
  const g=station(s),x=sample(s).width/2+VERGE+5.6;
  box(g,x,1.95,0,8,3.9,16,0x879199);
  box(g,x-2.7,4.23,0,3.5,.36,16,0x242e38);
  for(let i=-2;i<=2;i++){
   box(g,x-4,2,i*3.12,.12,3.48,2.81,0x343f48);
   box(g,x-3.96,3.18,i*3.12,.28,.53,2.7,0x537183);
  }
  for(let i=0;i<7;i++)box(g,x-3+i,4.6+.43*i,0,1.04,.65,16,i%2?0x363e48:0x525b63);
  for(let i of [-7,0,7])box(g,x,7,i,.18,6.5,.18,0x464c4f);
  box(g,x,9.53,0,10,.28,16,0x434b54).rotation.z=.09;
  panel(g,x-4.51,4.37,0,15.9,1.1,s%32===8?pit:banner,-PI/2);
 }
 const flags=texture(112,512,(g,w,h)=>{
  g.fillStyle='#f33923';g.fillRect(0,0,w,h);g.fillStyle='#fff';
  g.translate(w/2,h/2);g.rotate(-PI/2);g.textAlign='center';g.font='italic 900 70px Arial';
  g.fillText('RACING',0,26);
 });
 for(let s=0;s<126;s+=10){
  const g=station(s),x=-sample(s).width/2-VERGE-1.2;
  box(g,x,3.65,0,.06,7.3,.06,0x515a5f);
  for(const a of [.45,.45+PI])panel(g,x-.38,5.5,0,.85,3.55,flags,a);
 }
 const marker=label=>texture(512,224,(g,w,h)=>{
  g.fillStyle='#f2f3f0';g.fillRect(0,0,w,h);
  g.fillStyle='#ef3c24';g.fillRect(0,0,w,18);
  g.fillStyle='#171822';g.textAlign='center';g.font='bold 88px Arial';
  g.fillText(label,256,148,492);
 });
 for(const {s,name} of SECTIONS){
  if(s<140)continue;
  const g=station(s),x=sample(s).width/2+VERGE-.42;
  box(g,x,1,0,.08,2,.08,0x575e64);
  panel(g,x,1.92,.08,2.6,1.1,marker(name));
 }
 const distances=[150,100,50].map(d=>marker(String(d)));
 let last=0;
 for(let s=200;s<LENGTH;s+=10){
  const p=sample(s);
  if(abs(p.curvature)<.013||s-last<320)continue;
  last=s;
  distances.forEach((map,i)=>{
   const at=s-150+50*i;
   const g=station(at),x=Math.sign(p.curvature)*(sample(at).width/2+VERGE-.32);
   box(g,x,1,0,.1,1.4,.1,0x515763);panel(g,x,1.52,.08,1.25,.74,map);
  });
 }
}

export function createCircuit(scene){
 const mat=materials(),chunks=new Map();
 landmarks(scene);
 // Sliding cache bounds GPU memory for the 20.8 km course. Always wrap at T13.
 return s=>{
  const near=new Set(),base=floor(wrap(s)/168)*168;
  for(let j=-2;j<=5;j++){
   const start=wrap(base+j*168);near.add(start);
   if(chunks.has(start))continue;
   const group=chunk(start,mat);scene.add(group);chunks.set(start,group);
  }
  for(const [key,group] of chunks)if(!near.has(key)){
   scene.remove(group);group.children.forEach(m=>m.geometry.dispose());chunks.delete(key);
  }
 };
}
