import * as T from './three.js';

// Rural roads and scenery use the very same arc length as steering and navigation.
// r points right, world +Z is south, heights are absolute metres.
const {abs,cos,sin,floor,max,min,PI,sqrt,hypot}=Math;
const clip=t=>min(1,max(0,t)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clip((x-a)/(b-a));return t*t*(3-2*t)};
function geometry(xyz,triangles,colors){
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
 if(colors)g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 g.setIndex(triangles);g.computeVertexNormals();g.computeBoundingSphere();
 return g;
}
function border(indices,count){
 const p=count-2;indices.push(p-2,p-1,p,p,p-1,p+1);
}
function roadLook(asphalt,uniforms,beam,{portals,deck,joints},wetSurface){
 const material=new T.MeshLambertMaterial({map:asphalt,side:T.DoubleSide});
 material.onBeforeCompile=s=>{
  Object.assign(s.uniforms,{beam,wet:uniforms.gloss,dark:uniforms.night,evening:uniforms.sunset,
   pools:uniforms.pools,roadTime:uniforms.time,
   galleries:{value:new T.Vector4(...portals[0],...portals[1])},
   crossing:{value:new T.Vector3(deck[0],deck[1],joints[1]-joints[0])}});
  s.vertexShader=`
   attribute vec3 lanes;
   varying vec3 design;
   varying vec2 road;
   varying vec2 site;
   `+s.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
    road=uv;site=position.xz;design=lanes;
    vMapUv=road*vec2(.108,.116);`);
  s.fragmentShader=wetSurface+`
   varying vec3 design;
   varying vec2 road;
   varying vec2 site;
   uniform float wet,dark,evening;
   uniform vec4 beam;
   uniform vec4 galleries;
   uniform vec3 crossing;
   float edge(float d,float w,float blur){
    return max(0.,1.-smoothstep(w-blur,w+blur,abs(d)))*min(1.,w*1.45/blur);
   }
   `+s.fragmentShader.replace('#include <opaque_fragment>',`
    float a=abs(road.x),t=road.y,u=design.x,ax=design.y,shoulder=design.z;
    float fade=clamp(length(vec2(dFdx(a),dFdy(a)))*.6,.018,.65);
    float lineEnd=shoulder-mix(1.,.20,smoothstep(4.7,7.45,shoulder)*(1.-u));
    float inLane=mix(1.85,2.45,u);
    float lateral=mod(a-inLane+1.825,3.65)-1.825;
    float tyre=exp(-pow(abs(abs(lateral)-.82)*2.54,2.));
    float crown=edge(a-mix(.126,.72,u),.078,fade);
    float side=edge(a-lineEnd,.088,fade);
    float stripe=edge(a-mix(3.6,4.275,u),.079,fade)*smoothstep(5.9,7.3,shoulder);
    float skip=1.-smoothstep(4.6,4.79,mod(t,11.5));
    float lane=stripe*skip;
    float slip=edge(a-7.925,.142,fade)*smoothstep(.2,.8,ax)*(1.-smoothstep(1.7,1.9,mod(t,4.)));
    float white=max(side,max(lane,slip));
    vec2 eye=site-beam.xy;
    float ahead=dot(eye,beam.zw),across=dot(eye,vec2(-beam.w,beam.z));
    float portal=max(min(t-galleries.x,galleries.y-t),min(t-galleries.z,galleries.w-t));
    float inside=smoothstep(-1.8,7.,portal);
    float headlight=max(dark,.79*inside)*smoothstep(.9,4.,ahead)*(1.-smoothstep(16.,48.,ahead))*
      (1.-smoothstep(.65,2.9,abs(across)/(1.+max(ahead,0.)*.10)));
    float verge=exp(-max(shoulder-a-.12,0.)*1.36);
    float oil=.987-.17*tyre-.26*smoothstep(lineEnd+.12,shoulder,a)-.34*verge;
    float stone=sin(t*.119+a*1.72)*sin(t*.33-a*1.8);
    float streak=pow(abs(sin(.762*a+sin(t*3.11)*.035)),8.);
    float bridgeDist=min(t-crossing.x,crossing.y-t);
    float deck=smoothstep(-.12,.12,bridgeDist);
    float longitudinal=max(fwidth(t)*.58,.006);
    float seam=edge(mod(t+12.,24.)-12.,.055,longitudinal)*u*(1.-deck);
    float shade=sin(t*.134+road.x*.18+sin(.47*t+.5*road.x)*.62)+.49*sin(t*.59+road.x*.35);
    float tree=smoothstep(.69,1.33,shade)*(1.-u)*smoothstep(-.41,1.,sin(t*.0083+.9));
    outgoingLight*=oil*(1.-.43*seam+.05*stone-.22*tree*(1.-max(dark,wet)))*(1.-.84*inside);
    // Light aggregate on the concrete deck. Filter the tining at a distance.
    float tine=cos(road.x*174.)*(1.-smoothstep(.01,.04,fade));
    outgoingLight*=mix(vec3(1.),vec3(1.79,1.56,1.33)*(.97+.028*tine-.05*streak),deck);
    float n=abs(mod(t+21.,42.)-21.);
    float lamp=exp(-.024*n*n-.032*pow(abs(a-5.9),2.))*u;
    float wetShine=wet*(.43+.31*streak+.48*tyre)*smoothstep(1.,16.,length(eye));
    outgoingLight*=1.-wet*.24*(1.-inside);
    outgoingLight+=headlight*vec3(.14,.155,.166)+lamp*vec3(.19,.126,.055)*(dark+wet*.2+evening*.2)*(1.-inside);
    outgoingLight+=wetShine*vec3(.16,.19,.22)*(1.-dark*.64)*(1.-inside);
    outgoingLight=mix(outgoingLight,wetSurface(outgoingLight,road,tyre,length(eye)),1.-inside);
    float local=t-(t<galleries.z-2.?galleries.x:galleries.z);
    float pool=.55-.45*cos(local*1.570796);
    float lateralLamp=exp(-.22*pow(abs(abs(a-6.1)-3.68),2.));
    outgoingLight+=inside*(vec3(.012,.017,.025)+vec3(.063,.071,.078)*pool*lateralLamp);
    vec3 enamel=mix(vec3(.93,.93,.84),vec3(1.,.58,.032),crown);
    float visibility=mix(.87-.62*dark,.38+.15*pool,inside)+headlight*.65;
    outgoingLight=mix(outgoingLight,enamel*visibility,max(white,crown));
    // Each transverse joint is one steel frame with a recessed elastomer
    // centre. Use the same 53.5 m stations as the vehicle response.
    if(bridgeDist>-.3){
     float pitch=crossing.z,j=abs(mod(t-crossing.x+.5*pitch,pitch)-.5*pitch);
     float groove=edge(j,.155,longitudinal);
     float lip=edge(j-.093,.028,longitudinal);
     float glint=(1.-.68*dark+headlight*.4)*lip;
     outgoingLight=mix(outgoingLight,vec3(.016,.023,.029),groove)+vec3(.29,.34,.35)*glint;
    }
    #include <opaque_fragment>`);
 };
 return material;
}
export function buildHighlands(ctx){
 const {group,net,cube,spire,foliage,plain,emissive,halo,rect,asphalt,uniforms,beam,canvas}=ctx;
 const road=net.express;
 if(!road)return null;
 const {entry,exit,crest,length,portals:tunnels,deck}=road;
 const start=8,end=length-8;
 let seed=20261217;
 const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const pick=list=>list[floor(rnd()*list.length)];
 const asphaltMat=roadLook(asphalt,uniforms,beam,road,ctx.wetSurface);
 const groundMat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
 const deckMat=new T.MeshLambertMaterial({color:0x687882,side:T.DoubleSide});
 const chunked=[];
 function submit(geo,material,visibleAt){
  const obj=new T.Mesh(geo,material);
  group.add(obj);
  chunked.push([obj,geo.boundingSphere,visibleAt]);
 }
 const chunks=new Map(),color=new T.Color(),tmp=new T.Object3D();
 const add=(geom,m,c,x,y,z,w,h,d,ry=0,rx=0,rz=0,range=670)=>{
  range=range<=275?275:range<=550?510:range<=750?730:1180;
  const id=[floor(x/180),floor(z/180),geom.id,m.id,range].join('/');
  if(!chunks.has(id))chunks.set(id,{geom,m,range,items:[]});
  chunks.get(id).items.push([x,y,z,w,h,d,ry,rx,rz,c]);
 };
 function finish(){
  for(const {geom,m,range,items} of chunks.values()){
   const set=new T.InstancedMesh(geom,m,items.length);
   items.forEach(([x,y,z,w,h,d,ry,rx,rz,c],i)=>{
    tmp.position.set(x,y,z);tmp.scale.set(w,h,d);tmp.rotation.set(rx,ry,rz,'YXZ');tmp.updateMatrix();
    set.setMatrixAt(i,tmp.matrix);set.setColorAt(i,color.setHex(c));
   });
   set.computeBoundingSphere();
   chunked.push([set,set.boundingSphere,range]);group.add(set);
  }
  chunks.clear();
 }
 const offset=(p,r,h=0)=>[p.x+r*cos(p.yaw),p.y+h,p.z+r*sin(p.yaw)];
 function post(p,r,h,w,b,d,c,mat=plain,range=380){
  add(cube,mat,c,...offset(p,r,h),w,b,d,-p.yaw,0,0,range);
 }
 function link(a,b,w,h,c,m=plain,range=480){
  const [x,y,z]=a,dx=b[0]-x,dy=b[1]-y,dz=b[2]-z;
  add(cube,m,c,x+.5*dx,y+.5*dy,z+.5*dz,w,h,hypot(dx,dy,dz)+.025,Math.atan2(dx,dz),-Math.atan2(dy,hypot(dx,dz)),0,range);
 }
 const galleryEnds=tunnels.map(([a,b])=>[road.at(a),road.at(b)]);
 const inPortal=(s,extra=0)=>tunnels.some(([a,b])=>s>=a-extra&&s<=b+extra);
 // Chunks limit fill and vertex work to the visible portion of the loop.
 for(let base=start;base<end;base+=144){
  const xyz=[],faces=[],uv=[],lanes=[],fascia=[],edges=[];
  const finish=min(base+144,end),div=Math.ceil((finish-base)/1.8);
  for(let j=0;j<=div;j++){
   const s=mix(base,finish,j/div),p=road.at(s);
   for(const d of [-1,1]){
    xyz.push(...offset(p,p.width*d));
    uv.push(d*p.width,s);lanes.push(p.dual,p.aux,p.width);
    fascia.push(...offset(p,p.width*d,-.015),...offset(p,p.width*d,-.55-.9*p.dual));
   }
   if(j){
    border(faces,xyz.length/3);
    const v=j*4;
    for(const h of [0,1,2])edges.push(v+h-4,v+h-3,v+h,v+h,v+h-3,v+h+1);
   }
  }
  const g=geometry(xyz,faces);
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('lanes',new T.Float32BufferAttribute(lanes,3));
  submit(g,asphaltMat,1150);
  submit(geometry(fascia,edges),deckMat,1150);
 }

 // A height field tied to the alignment. Locate the nearest road sample in a
 // narrow band, then blend the cut slope into the unconstrained hills.
 const step=11,nx=385,nz=385,originX=-3080,originZ=-502;
 const points=[],height=new Float32Array(nx*nz),nearest=new Int32Array(nx*nz).fill(-1);
 const distance=new Float32Array(nx*nz).fill(Infinity);
 for(let s=0;s<=length;s+=6){
  const p=road.at(s),k=points.push(p)-1;
  const ix=floor((p.x-originX)/step),iz=floor((originZ-p.z)/step);
  for(let j=max(0,iz-23);j<=min(nz-1,iz+23);j++){
   const dz=originZ-step*j-p.z;
   for(let i=max(0,ix-23);i<=min(nx-1,ix+23);i++){
    const dx=originX+step*i-p.x,dz2=dx*dx+dz*dz,id=j*nx+i;
    if(dz2<distance[id]){distance[id]=dz2;nearest[id]=k}
   }
  }
 }
 const water=s=>smooth(6330,6810,s)*(1-smooth(9850,9990,s));
 const upland=(s,side)=>max(0,side*road.rockSide(s));
 const slope=(p,r)=>p.y-4.9+max(0,abs(r)-18)*(-.29+.96*upland(p.s,Math.sign(r)));
 const fields=new T.Color(0x768d50),rock=new T.Color(0x897e71),shale=new T.Color(0x60685d);
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
  const id=j*nx+i,x=originX+i*step,z=originZ-j*step;
  const hill=.47+.23*sin(x*.009+z*.003)+.18*sin(z*.018-x*.003)+.09*cos(z*.041-x*.029)+.03*sin(z*.11+x*.126);
  const coast=560+65*sin(z*.009)+220*smooth(-510,-1600,z)-110*smooth(-2700,-3370,z);
  const inland=smooth(-50,175,coast-x);
  const elev=46+135*smooth(-370,-1670,x)+126*smooth(-2980,-3730,z)+102*smooth(-1350,-2220,z);
  let y=mix(-17,hill*elev+7,inland);
  if(nearest[id]>=0){
   const p=points[nearest[id]],d=sqrt(distance[id]),dx=x-p.x,dz=z-p.z;
   const r=dx*cos(p.yaw)+dz*sin(p.yaw),along=dx*sin(p.yaw)-dz*cos(p.yaw);
   const near=mix(slope(p,r)+along*p.grade,p.y-20,p.dual);
   const floorY=mix(max(near,-.74),-11,water(p.s));
   y=mix(floorY,y,smooth(24,245,d));
  }
  const margin=smooth(-502,-710,z);
  height[id]=mix(x>640?-3:-.28,y,margin);
 }
 // Camera-facing skyline and nearby vegetation are separate; tree silhouettes
 // stay upright and their bases are placed exactly on the mesh vertices.
 const pineColors=[0x244d41,0x376244,0x456b47,0x355341,0x527448];
 function fir(x,y,z,h,near){
  const w=h*(.175+rnd()*.092),tint=pick(pineColors),r=rnd()*6.28;
  if(near){
   add(cube,plain,0x674d38,x,y+.16*h,z,.29,h*.48,.29,r,0,0,260);
   add(spire,plain,0x2f5139,x,y+h*.47,z,w*1.22,h*.61,w*1.22,r,0,0,480);
  }
  add(spire,plain,tint,x,y+h*.58,z,w,h*(near?.94:1.23),w,r,0,0,620);
 }
 for(let J=0;J<nz-1;J+=24)for(let I=0;I<nx-1;I+=24){
  const xyz=[],indices=[],colors=[];
  let highest=-Infinity;
  for(let j=J;j<=J+24;j++)for(let i=I;i<=I+24;i++){
   const id=j*nx+i,x=originX+i*step,z=originZ-j*step,y=height[id];
   highest=max(y,highest);xyz.push(x,y,z);
   const steep=abs((height[id+1]??y)-y)+abs((height[id+nx]??y)-y);
   color.copy(fields).lerp(rock,smooth(3.5,11,steep)).lerp(shale,smooth(135,210,y)*.85);
   color.multiplyScalar(.73+.2*sin(x*.042+z*.017)+.25*rnd());colors.push(color.r,color.g,color.b);
   if(i>I&&j>J){
    const v=xyz.length/3-1;indices.push(v-26,v-25,v-1,v-1,v-25,v);
   }
   if(i===I||j===J||y<-.6||distance[id]<650||distance[id]>230*230||steep>14)continue;
   if(rnd()<.39+.24*sin(x*.055+z*.029)){
    const h=6+rnd()*13;
    fir(x,y-1.2,z,h,distance[id]<9000);
   }
  }
  if(highest> -1.5)submit(geometry(xyz,indices,colors),groundMat,1380);
 }
 // Precise shoulder attached to the asphalt. The field underneath dips away
 // to keep the carriageway clear across tight hairpins and grade changes.
 for(let base=start;base<end;base+=156)for(const d of [-1,1]){
  const xyz=[],faces=[],colors=[];
  const last=min(base+156,end),div=Math.ceil((last-base)/3);
  if(base>entry&&last<exit)continue;
  for(let j=0;j<=div;j++){
   const s=mix(base,last,j/div),p=road.at(s),cliff=upland(s,d),wet=water(s);
   const ditch=smooth(.01,.68,p.dual),rise=max(0,cliff-.27)*17;
   for(const [k,delta,h,tint] of [[0,-.02,-.045,0x726f61],[1,1,-.12,0xbaa379],[2,3,-.38,0x928948],[3,7,-.82+rise*.41,0x788846],[4,14,-1.77+rise,0x637443],[5,23,-6.8+rise*1.33,0x686f4e]]){
    const shift=max(0,delta)*(1-.98*ditch);
    xyz.push(...offset(p,d*(p.width+shift),h*(1-ditch)-ditch*4*k));
    color.setHex(tint).lerp(rock,cliff*.68).multiplyScalar(.81+rnd()*.25);colors.push(color.r,color.g,color.b);
    if(k&&j){const v=xyz.length/3-1;
     if(d===1)faces.push(v-7,v-6,v-1,v-1,v-6,v);
     else faces.push(v-7,v-1,v-6,v-1,v,v-6);
    }
   }
   if(s<34||s>length-34||p.dual>.05||wet>.1||inPortal(s,50)||d>0&&abs(s-crest)<27)continue;
   const autumn=sin(s*.0098+.31)+.52*sin(s*.042);
   if(cliff>.48&&rnd()<.66){
    const radius=3.3+rnd()*3.1;
    add(foliage,plain,pick([0x8a7d6b,0x6e6a62,0x9b9074]),...offset(p,d*(p.width+9+rnd()*4),1),radius,4+rise*.84,radius*1.4,rnd()*6,.14,0,530);
   }else if(rnd()<.38){
    const [x,y,z]=offset(p,d*(p.width+6+rnd()*6),-1.8+rise*.43),h=6+rnd()*8;
    if(autumn<.36)fir(x,y,z,h,true);
    else{
     add(cube,plain,0x614b39,x,y+h*.29,z,.3,h*.58,.29,0,0,0,260);
     add(foliage,plain,pick([0xd88b39,0xc46432,0xabb43e,0xe9b444,0x7b9e46]),x,y+h*.67,z,h*.32,h*.39,h*.33,rnd()*6,0,0,480);
    }
   }
   if(rnd()<.62){
    const h=.32+rnd()*1.2;
    add(foliage,plain,pick([0x68802d,0x7c8b3e,0x978c3b,0x63804b]),...offset(p,d*(p.width+2+rnd()*2),-.23),h,h,h*1.4,rnd()*6,0,0,175);
   }
  }
  submit(geometry(xyz,faces,colors),groundMat,900);
 }

 // The summit observatory is a visual reference from both approaches.
 const peak=road.at(crest),ivory=0xe6dabd,cedar=0xbc5939,glass=0x315463;
 post(peak,17,-1.9,20,5,27,0x8b826b);
 post(peak,17,.59,20.2,.37,27.2,ivory);
 for(const d of [-1,1]){
  for(const k of [-1,1]){
   const to=offset(peak,17+d*2.82,12.21),from=offset(peak,17+d*4.4,.76);
   for(const v of [to,from]){v[0]-=sin(peak.yaw)*k*3;v[2]+=cos(peak.yaw)*k*3}
   link(from,to,.66,.7,cedar);
  }
  post(peak,17+d*5.11,12.96,.13,1.2,10.2,cedar);
 }
 post(peak,17,12.25,10.62,.5,10.62,ivory);
 // Switchback stair, landings and the rail around the lookout.
 for(let k=0;k<4;k++){
  const d=k%2?-1:1,h=.8+k*2.84,x=17+d*.79;
  for(let j=0;j<14;j++){
   const [a,b,c]=offset(peak,x,h+j*2.84/14),v=d*(j/14-.5)*5.4;
   add(cube,plain,0x8f7d67,a+v*sin(peak.yaw),b,c-v*cos(peak.yaw),1.55,.18,.43,-peak.yaw,0,0,270);
  }
  const [a,b,c]=offset(peak,17,h+2.84),v=d*3.2;
  add(cube,plain,ivory,a+v*sin(peak.yaw),b,c-v*cos(peak.yaw),3.16,.21,1.2,-peak.yaw,0,0,270);
 }
 for(let k=-12;k<=12;k+=2){
  const [a,b,c]=offset(peak,7.22,1.28);
  add(cube,plain,glass,a+k*sin(peak.yaw),b,c-k*cos(peak.yaw),.105,1.04,.105,-peak.yaw,0,0,270);
 }
 post(peak,7.22,1.77,.15,.14,24.2,glass);
 post(peak,7.22,1.51,.07,.07,24,0xffb761,emissive);
 post(peak,17,.803,8.1,.038,8.1,0x74604f);
 post(peak,17,14.01,8.18,3.02,8.18,glass);
 post(peak,17,14.96,8.3,.119,8.3,0xffd28e,emissive);
 post(peak,17,15.68,10.39,.45,10.39,ivory);
 add(spire,plain,cedar,...offset(peak,17,17.52),7.3,3.49,7.3,-peak.yaw);
 for(let i=0;i<8;i++)post(peak,17,18.82+i*1.39,.34,1.39,.33,i%2?ivory:cedar);
 post(peak,17,29.47,.59,.64,.59,0xff4934,emissive);
 // Turbines use one coloured rotor mesh each. Their bases snap to the
 // terrain vertices and the blades rotate around the local hub, in seconds.
 const rotors=[];
 const bladePositions=[],bladeColors=[],bladeIndices=[];
 for(let j=0;j<3;j++)for(const [lo,hi,w1,w2,c] of [
  [.03,.22,.019,.064,0xfffcf0],[.22,.89,.064,.018,0xfffcf0],[.89,1,.018,.013,0xef603d]
 ]){
  const angle=j*2*PI/3,k=bladePositions.length/3;
  for(const [r,w] of [[lo,-w1],[lo,w1],[hi,w2],[hi,-w2]]){
   bladePositions.push(r*sin(angle)+w*cos(angle),r*cos(angle)-w*sin(angle),0);
   color.setHex(c);bladeColors.push(color.r,color.g,color.b);
  }
  bladeIndices.push(k,k+1,k+2,k,k+2,k+3);
 }
 const blades=geometry(bladePositions,bladeIndices,bladeColors);
 const pole=new T.CylinderGeometry(.43,1,1,8);
 for(const [s,r,h] of [[3480,-114,61],[3592,-99,70],[3720,-124,65],[5830,-171,82],[6012,-126,69],[6248,-155,75],[6340,-204,71]]){
  const p=road.at(s,r),i=Math.round((p.x-originX)/step),j=Math.round((originZ-p.z)/step);
  const x=originX+i*step,z=originZ-j*step,y=height[j*nx+i],ry=-1.1;
  add(pole,plain,0xfdf7ee,x,y+h*.5-2,z,1.93,h+4,1.93,0,0,0,990);
  add(cube,plain,0xecefe4,x,y+h,z,2.6,2.5,6.2,ry,0,0,990);
  add(cube,emissive,0xff4432,x,y+h+1.5,z,.47,.52,.47,ry,0,0,990);
  const rotor=new T.Mesh(blades,groundMat);
  rotor.position.set(x+3.24*sin(ry),y+h,z+3.24*cos(ry));rotor.scale.setScalar(h*.435);
  rotor.rotation.order='YXZ';rotor.rotation.y=ry;
  group.add(rotor);rotors.push(rotor);
 }
 // Retroreflective chevrons, bridge parapets and steel barriers.
 for(const d of [-1,1]){
  const u=dist=>d===1?dist:length-dist;
  const p=road.at(u(11));
  for(let j=0;j<10;j++)post(p,-d*(.43+.727*j),.016,.37,.012,3.5,0xf7f5dc);
  post(road.at(u(14)),-d*3.7,.016,7.18,.012,.42,0xf7f5dc);
 }
 const chevrons=[-1,1].map(d=>new T.MeshBasicMaterial({map:canvas(128,160,(c,w,h)=>{
  c.fillStyle='#17222a';c.fillRect(0,0,w,h);c.fillStyle='#ffe25b';
  c.translate(w/2,h/2);c.scale(d,1);c.beginPath();c.moveTo(-55,-78);c.lineTo(-5,-78);c.lineTo(56,0);
  c.lineTo(-5,78);c.lineTo(-55,78);c.lineTo(4,0);c.fill();
 })}));
 for(let s=22;s<length-22;s+=5){
  const p=road.at(s),q=road.at(s+5),freeway=p.dual>.94;
  for(const d of [-1,1]){
   const a=d*(p.width-.12),b=d*(q.width-.12);
   link(offset(p,a,.715),offset(q,b,.715),.15,.245,0xc5cbca,plain,410);
   if(freeway){
    link(offset(p,a,.21),offset(q,b,.21),.33,.45,0xb5b1a5);
    if(s>=deck[0]&&s<=deck[1])link(offset(p,a,.96),offset(q,b,.96),.12,.09,0xffc47a,emissive,710);
   }
   post(p,a,.346,.135,.78,.16,0x4f5b60);
   if((s-22)%10===0){
    post(p,a,.895,.105,.16,.09,0x4a4f52);
    post(p,a,.934,.092,.089,.104,d>0?0xfffcbd:0xff994e,emissive);
   }
   if((s-22)%15===0&&p.k*d<-.0045&&!inPortal(s,5)){
    const r=a+.32*d;
    post(p,r,1,.095,2,.09,0x525659);
    for(const facing of [-1,1]){
     const view=road.at(s-facing*.076);
     add(rect,chevrons[d*facing<0?1:0],0xffffff,...offset(view,r,1.87),.85,1.06,1,-p.yaw+(facing<0?PI:0),0,0,275);
    }
   }
  }
  if(p.dual>.23&&q.dual>.23){
   const h=.87*p.dual;
   link(offset(p,0,h*.46),offset(q,0,h*.46),.87*p.dual,h,0xaaa9a4,plain,740);
   link(offset(p,0,h),offset(q,0,h),.71*p.dual,.065,0xebe0c7);
   if((s-22)%10===0)post(p,0,h+.078,.4,.16,.1,0xffb75b,emissive);
  }
 }
 // Elevated expressway viaduct and regularly spaced dual-arm lamps.
 for(let s=entry-177;s<exit+204;s+=36){
  const p=road.at(s);if(abs(s-road.bridge)<184)continue;
  post(p,0,-2.22,p.width*1.78,1.86,3.1,0xa19e97,plain,960);
  for(const side of [-1,1])post(p,side*4.7,-p.y*.5-3.1,2.3,p.y+2,2.7,0x9d9995,plain,960);
 }
 for(let s=0;s<length;s+=42){
  const p=road.at(s);
  if(p.dual<.9||inPortal(s,10))continue;
  post(p,0,5.47,.2,10.94,.19,0x51606c,plain,650);
  for(const d of [-1,1]){
   link(offset(p,0,10.8),offset(p,d*3.18,11.76),.125,.15,0x364756);
   post(p,d*3.16,11.69,1.33,.25,.54,0x49515e);
   post(p,d*3.16,11.54,1.25,.114,.5,0xffe5ae,emissive);
   add(rect,halo,0xffffff,...offset(p,d*3.16,11.4),4.3,4.1,1,-p.yaw+(d<0?PI:0),0,0,260);
  }
 }
 // Long-span cable-stayed crossing. Inclined towers sit beyond the shoulder;
 // each stay anchors to its own position on the curved deck.
 for(const tower of [road.bridge-124,road.bridge+124]){
  const p=road.at(tower);
  for(const d of [-1,1]){
   // Keep the pier footing clear of the outer white line, including at its cap.
   post(p,d*10.85,-22,3.7,48,5.45,0x898e8d,plain,1100);
   post(p,d*10.85,2.08,3.71,.19,5.54,0xd1d5c9,plain,750);
   post(p,d*10.85,1.24,3.76,.15,5.58,0xffad58,emissive,750);
   const a=offset(p,d*10.5,-2),b=offset(p,d*.96,78);
   link(a,b,2.55,3.8,0xf36d3f,plain,1280);
   link(offset(p,d*10.5,-1),offset(p,d*.96,78),2.61,.56,0xffbf69,emissive,1140);
   post(p,d*.96,78.68,1.07,.76,1.12,0xff4b34,emissive,1150);
   for(const direction of [-1,1])for(let i=0;i<12;i++){
    const h=43+i*2.72,q=road.at(tower+direction*(22+i*8.77));
    const top=offset(p,(10.5-9.54*(h+2)/80)*d,h);
    link(top,offset(q,d*8.99,.33),.145,.145,0xffebca,plain,980);
   }
  }
  post(p,0,22.3,16.1,2.42,3.4,0xd95b3d,plain,1180);
  post(p,0,23.4,15.4,.17,3.51,0xffd698,emissive,1100);
  post(p,0,75,3.2,4,3.73,0xe4552d,plain,1280);
 }
 // Chamfered tunnel liner. Bake the repeating luminaire pools into its
 // vertices so the sun does not shine through the shell. One draw per bore,
 // no spotlights, no screen-space darkening over the daylight at the exit.
 const liner=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true});
 const profile=[
  [.32,.38,0x121923],[.32,1.13,0x253345],[.32,1.19,0x557083],
  [.32,1.22,0xffb752],[.32,1.34,0xffb752],[.32,1.37,0x263344],
  [.32,1.53,0x374757],[.32,3.7,0x6b8090],[.32,4.94,0x4c6377],
  [.63,5.45,0x2c4151],[1.56,6.18,0x3b5160],[1.88,6.28,0x5d7588],
  [2.22,6.28,0x91a9ae],[2.75,6.28,0x364458],[4.5,6.28,0x192130],
  [8.3,6.28,0x192130],[9.95,6.28,0x364458],[10.43,6.28,0x91a9ae],
  [10.96,6.28,0x5d7588],[11.62,6.11,0x3b5160],[12.75,5.29,0x2c4151],
  [13.01,4.82,0x4c6377],[13.01,3.76,0x6b8090],[13.01,1.54,0x374757],
  [13.01,1.38,0x263344],[13.01,1.35,0xffb752],[13.01,1.22,0xffb752],
  [13.01,1.19,0x557083],[13.01,1.13,0x253345],[13.01,.25,0x121923],
  [12.62,.25,0x64747c],[12.62,-.045,0x1e242d],[10,-.045,0x1e242d]
 ];
 function lining(first,last){
  const xyz=[],faces=[],rgb=[],n=profile.length;
  const rows=Math.round((last-first)*2);
  for(const d of [-1,1])for(let j=0;j<=rows;j++){
   const p=road.at(mix(first,last,j/rows));
   const daylight=1-smooth(0,10,min(p.s-first,last-p.s));
   const pool=.71-.36*cos(j*PI/4),rib=j%8===0?.69:1;
   profile.forEach(([r,y,c],k)=>{
    xyz.push(...offset(p,d*r,y));
    color.setHex(c).multiplyScalar((pool+daylight*.85)*rib);
    rgb.push(color.r,color.g,color.b);
    if(k&&j){
     const v=xyz.length/3-1;
     faces.push(v-n-1,v-1,v,v-n-1,v,v-n);
    }
   });
  }
  submit(geometry(xyz,faces,rgb),liner,660);
 }
 // Recessed service lamps and paired amber / white delineators.
 for(const [first,last] of tunnels){
  lining(first,last);
  for(let j=0;j<15;j++){
   const s=first+j*4,p=road.at(s),q=road.at(s+4),mid=road.at(s+2);
   link(offset(p,0,7.48),offset(q,0,7.48),29,1.96,0x49565a);
   for(const d of [-1,1]){
    link(offset(p,d*13.94,2.88),offset(q,d*13.94,2.88),1.32,7.6,0x9a998a);
    for(const r of [2.22,10.43]){
     for(const [length,width,height,shade] of [[1.78,.42,6.20,0x212932],[1.54,.23,6.10,0xfff4d9]]){
      const a=road.at(s+2-length),b=road.at(s+2+length);
      link(offset(a,d*r,height),offset(b,d*r,height),width,.106,shade,emissive);
     }
    }
    if(j)post(p,6.65*d,6.21,9.94,.112,.166,0x101822,emissive);
    for(const [r,c] of [[.39,0xffbf58],[12.94,0xe0ffff]]){
     post(mid,r*d,1.67,.119,.49,.23,0x111c25,emissive);
     post(mid,r*d,1.67,.132,.32,.24,c,emissive);
    }
    if(j%3===1)for(const r of [.35,12.98]){
     post(p,d*r,3.12,.075,2.97,.079,0x273947,emissive);
     post(p,d*r,2.88,.083,.14,.83,0x86f2dc,emissive);
    }
    if(first>exit){
     link(offset(p,d*14.6,7.72),offset(q,d*10.5,11.8),.69,.59,0xfb673e);
     post(p,d*14.63,1,1.02,14,1.31,0xd3d6c8);
    post(p,d*13.42,4.65,.21,3.28,.58,0x65777f);
     continue;
    }
    if(s<first+9||s>last-10)continue;
    add(foliage,plain,pick([0x726953,0x7c735f,0x8c8175]),...offset(p,d*23,-6),10,23+rnd()*14,11,rnd()*PI);
   }
   if(first>exit){
    post(p,0,11.84,21.4,.47,.68,0xf36736);
    link(offset(p,0,9.07),offset(q,0,9.07),23,1.39,0x487982);
   }else if(s>first+12&&s<last-13){
    add(foliage,plain,0x697752,...offset(p,0,15.75),20,8.1,10,-p.yaw);
    for(const d of [-1,1])fir(...offset(p,d*(3+rnd()*10),18),7+rnd()*9,true);
   }
  }
  for(const s of [first,last]){
   const p=road.at(s);
   post(p,0,7.82,31,2.65,1.45,0xc5bfab);
   post(p,0,8.85,31,.19,1.65,0xffb448,emissive);
   post(p,0,3.6,.78,5.87,.8,0x7c888d);
   for(let j=0;j<6;j++)post(p,0,1.24+.51*j,.79,.5,.87,j%2?0xffbd50:0x222a34);
   // Green clearance arrows over the two through lanes of the arriving bore.
   const approach=s===first?1:-1;
   const face=road.at(s-approach*.82);
   for(const r of [2.45,6.1]){
    const x=approach*r;
    post(face,x,7.29,1.77,1.26,.13,0x0d1f23,emissive);
    const front=road.at(s-approach*.92);
    post(front,x,7.32,.17,.79,.067,0x5affbc,emissive);
    for(const d of [-1,1])link(offset(front,x,6.91),offset(front,x+d*.46,7.33),.088,.177,0x5affbc,emissive);
   }
   for(const d of [-1,1]){
    post(p,d*14.27,3,2.1,7.8,1.54,0xb7bdaf);
    for(let i=0;i<7;i++)post(p,d*14.27,.3+i*.53,2.12,.526,1.69,i%2?0x283235:0xffc752);
   }
  }
 }

 function sign(s,d,title,subtitle,id,kind='road'){
  const p=road.at(s),gantry=kind==='gantry',portal=kind==='portal',over=gantry||portal;
  const width=over?9.84:5.3,h=width*.294;
  const r=d*(over?(portal?6.73:4.95):p.width+width/2+1.6),y=portal?9.63:gantry?7.48:3.1;
  const map=canvas(680,200,(c,w,h)=>{
   c.fillStyle=kind==='peak'?'#71422a':over?'#066156':'#144774';c.fillRect(0,0,w,h);
   c.strokeStyle='#e9f4d6';c.lineWidth=6;c.strokeRect(7,7,w-14,h-14);
   c.fillStyle=over?'#17473b':'#103452';c.fillRect(30,35,136,129);
   c.fillStyle=over?'#dd7732':'#e5b650';c.fillRect(30,35,136,28);
   c.fillStyle='#fff9e3';c.font='bold 62px sans-serif';c.textAlign='center';c.fillText(id,98,136,120);
   c.font='bold 75px "Microsoft YaHei",sans-serif';c.fillText(title,393,104,379);
   c.font='bold 31px sans-serif';c.fillText(subtitle,391,155,390);
   c.lineWidth=12;c.beginPath();c.moveTo(618,140);c.lineTo(618,54);c.moveTo(587,91);c.lineTo(618,52);c.lineTo(649,91);c.stroke();
  });
  const board=new T.MeshBasicMaterial({map});
  if(gantry){
   post(p,d*p.width,3.8,.32,7.6,.31,0x485659);
   post(p,0,3.8,.31,7.6,.31,0x495359);
   post(p,d*p.width*.5,7.38,p.width,.49,.39,0x485659);
  }else if(!portal){
   for(const side of [-1,1])post(p,r+side*1.58,1.27,.14,3.2,.13,0x515552);
  }
  const q=portal?road.at(s-d):p;
  post(q,r,y,width,h,.19,0x485354);
  const loc=offset(q,r,y);
  loc[0]-=d*.113*sin(q.yaw);loc[2]+=d*.113*cos(q.yaw);
  add(rect,board,0xffffff,...loc,width,h,1,-q.yaw+(d<0?PI:0),0,0,431);
 }
 for(const [s,d,title,sub,id,kind] of [
  [64,1,'松岚山道','SONGLAN PASS','S31'],[480,1,'连续弯道','WINDING ROAD','↝','peak'],
  [1460,-1,'松岚山道','SONGLAN PASS','S31'],[2020,1,'云顶垭口','YUNDING  1.6 km','S31'],
  [crest-80,1,'云顶垭口','YUNDING  ·  148 m','▲','peak'],[crest+80,-1,'云顶垭口','YUNDING  ·  148 m','▲','peak'],
  [entry-430,1,'环湾高速','HUANWAN EXPY','S7'],[entry-80,1,'环湾入口','HUANWAN EXPY','S7','portal'],
  [entry-20,-1,'松岚山道','SONGLAN PASS','S31','portal'],[entry+265,1,'望海大桥','WANGHAI BRIDGE','S7','gantry'],
  [entry+410,-1,'松岚出口','SONGLAN  400 m','S7','gantry'],[6750,-1,'环湾高速','HUANWAN EXPY','S7','gantry'],
  [7060,1,'白帆湾','BAIFAN BAY','S7','gantry'],[road.bridge-563,1,'望海大桥','WANGHAI BRIDGE','S7','gantry'],
  [road.bridge+563,-1,'望海大桥','WANGHAI BRIDGE','S7','gantry'],[exit-400,1,'白帆出口','BAIFAN  400 m','S7','gantry'],
  [exit+20,1,'白帆湾','BAIFAN BAY','01','portal'],[exit+80,-1,'环湾入口','HUANWAN EXPY','S7','portal'],
  [exit+365,-1,'环湾高速','HUANWAN EXPY','S7'],[length-174,1,'星湾城区','CITY CENTRE','01']
 ])sign(s,d,title,sub,id,kind);
 // Merge arrows are laid onto the sloped asphalt using the same station and
 // transverse offsets as lane tracking. Positive and negative sides mirror.
 const markings=new T.MeshLambertMaterial({color:0xf8f5da,side:T.DoubleSide});
 for(const d of [-1,1]){
  const origin=d===1?entry:exit,side=d*9.75;
  const xyz=[],indices=[];
  for(const gap of [12,60,108,156]){
   const s=origin+d*gap,n=xyz.length/3;
   for(const [ds,dr] of [[-3,.54],[-3,.22],[-.19,.22],[1.61,-.44],[1.2,-.87],[3,-.72],[1.87,.64],[1.81,-.08],[.08,.54]]){
    const p=road.at(s+d*ds,side+dr*d);xyz.push(p.x,p.y+.022,p.z);
   }
   for(const i of [0,1,2,0,2,8,2,3,8,3,7,8,3,4,5,3,5,7,7,5,6])indices.push(n+i);
  }
  submit(geometry(xyz,indices),markings,240);
 }
 finish();
 return {update(position){
  const visibility=mix(1450,520,smooth(-820,-340,position.z));
  for(const [mesh,sphere,range] of chunked)mesh.visible=position.distanceToSquared(sphere.center)<(min(range,visibility)+sphere.radius)**2;
  for(const [i,rotor] of rotors.entries()){
   rotor.visible=position.distanceToSquared(rotor.position)<min(1170,visibility)**2;
   if(rotor.visible)rotor.rotation.z=i*1.39+uniforms.time.value*(.51+.12*cos(i));
  }
  return galleryEnds.some(([a,b])=>{
   const x=position.x-a.x,z=position.z-a.z,u=x*sin(a.yaw)-z*cos(a.yaw);
   if(u<0||abs(x*cos(a.yaw)+z*sin(a.yaw))>18)return false;
   if((position.x-b.x)*sin(b.yaw)-(position.z-b.z)*cos(b.yaw)>0)return false;
   const p=road.at(a.s+u);
   return abs((position.x-p.x)*cos(p.yaw)+(position.z-p.z)*sin(p.yaw))<13.3&&position.y<p.y+6.5;
  });
 }};
}

