import * as T from './three.js';
import {junctionHalf} from './drive_net.js';
import {buildHighlands} from './drive_highlands.js';
import {tyreSpray} from './drive_spray.js';

// A locally generated coastal district. Metres, X east, Z south.
const PI=Math.PI, tau=PI*2, sin=Math.sin, cos=Math.cos, clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const ramps={
 day:   [0xc8e6fb,0xdef2ff,0xab9a8b,2,0xfff2dd,2.05,.15],
 sunset:[0xffd7af,0xfff0e5,0x9892aa,1.82,0xffcf99,2.14,.54],
 night: [0x172b48,0x86b2ff,0x465577,.73,0x7ab6ff,.32,1],
 rain:  [0xafbfd0,0xc9ddef,0xa2b0c1,1.62,0xd9e7fc,.54,.54]
};
// Rainfall, cloud cover and the wet surface need not change together.
// These are display values, independent of the driving model.
const showers={
 damp:    {cloud:.34,gloss:.72,pools:0,  fog:.0038,drops:0,   light:1.85,sun:1.24,haze:0xc3d9ea},
 rain:    {cloud:1,  gloss:1,  pools:0,  fog:.0065,drops:520, light:1.62,sun:.54, haze:0xafbfd0},
 storm:   {cloud:1,  gloss:1,  pools:.4, fog:.0092,drops:1240,light:1.38,sun:.37, haze:0x99aebf},
 water:   {cloud:1,  gloss:1,  pools:1,  fog:.0125,drops:1850,light:1.20,sun:.26, haze:0x849aaf},
 wetnight:{cloud:1,  gloss:1,  pools:0,  fog:.0056,drops:520, light:.73, sun:.32, haze:0x172b48}
};
const blendFields=['cloud','gloss','pools','fog','drops','light','sun'];
const skyFragment=`
varying vec3 dir;
uniform float sunset,night,rain,time,pools;
uniform vec3 lowCloud;
float hash(vec2 v){vec3 p=fract(v.xyx*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float noise(vec2 p){vec2 f=fract(p);f=f*f*(3.-2.*f);vec2 i=floor(p);
return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
void main(){
 vec3 d=normalize(dir);float h=max(0.,d.y);
 vec3 sun=normalize(vec3(.37,mix(.56,.169,sunset),-1.));
 float l=length(sun-d);
 vec3 top=mix(vec3(.105,.415,.70),vec3(.09,.24,.50),sunset);
 vec3 mid=mix(vec3(.48,.75,.92),vec3(.54,.56,.76),sunset);
 vec3 base=mix(vec3(.84,.916,.973),vec3(1.,.731,.52),sunset);
 vec3 col=mix(mix(base,mid,smoothstep(0.,.25,h)),top,smoothstep(.12,.72,h));
 col=mix(col,mix(vec3(.105,.20,.35),vec3(.012,.036,.099),smoothstep(0.,.45,h)),night);
 col=mix(col,mix(vec3(.69,.75,.82),vec3(.266,.353,.45),h)*(1.-night*.84),rain);
 vec2 uv=d.xz/(h+.11)*vec2(1.12,1.69)+time*.0018;
 float n=noise(uv)*.53+noise(uv*2.3)*.26+noise(uv*5.1)*.14+noise(uv*11.8)*.07;
 float cloud=smoothstep(.48-rain*.23,.71,n)*smoothstep(.022,.16,h);
 col=mix(col,mix(vec3(.71,.7,.73),mix(vec3(1.),vec3(1.,.82,.66),sunset),smoothstep(.53,.75,n))*(1.-night*.83)*(1.-rain*.31),cloud*.84);
 col+=vec3(1.,.64,.26)*(.72*exp(-l*5.)+.8*exp(-l*19.))*(1.-rain)*(1.-night);
 col+=vec3(1.,.96,.78)*(1.-smoothstep(.026,.028,l))*(1.-rain);
 col+=night*(1.-rain)*smoothstep(.9978,.9998,hash(floor(d.xy*780.)))*smoothstep(.03,.39,h);
 col*=1.-pools*mix(.24,.47,h);
 col=mix(col,lowCloud,rain*(1.-smoothstep(.04,.36,h)));
 gl_FragColor=vec4(col,1.);
}`;

// Road-space depressions keep their shape as the camera moves. Only the
// ripple highlight is animated. Lane paint is applied above the reflection.
const wetSurface=`
 uniform float pools,roadTime;
 vec3 wetSurface(vec3 asphalt,vec2 roadUV,float track,float distanceM){
  if(pools==0.||distanceM>84.)return asphalt;
  float x=roadUV.x,y=roadUV.y;
  float shape=sin(x*2.1+y*.32+sin(y*.6))*.31+cos(y*.69-x*.8)*.26+
    sin(y*.38+x*.52)*.26+sin(x*5.1-y*1.67)*.1+track*.18+
    .06*sin(x*11.+y*4.+sin(x*10.-y*7.))+.033*cos(35.*x+9.*y);
  float fill=smoothstep(.59-.49*pools,.72-.49*pools,shape);
  float ripple=0.;
  if(distanceM<16.){
   vec2 cell=roadUV*2.65;
   float id=fract(sin(dot(floor(cell),vec2(13.412,31.8)))*7634.);
   float age=fract(roadTime*2.+id);
   float radius=length(fract(cell)-.5+vec2(id-.5,fract(id*13.)-.5)*.33);
   float ring=(radius-.33*age)*22.;
   ripple=ring*exp(-ring*ring)*(1.-age)*(1.-smoothstep(6.,16.,distanceM));
  }
  vec3 sky=vec3(.26,.34,.41)*(.51+.49*smoothstep(1.,20.,distanceM)+.42*ripple);
  return mix(asphalt,sky,fill*pools*.74*(1.-smoothstep(50.,84.,distanceM)));
 }`;

export function makeWorld(scene,net){
 let seed=273942;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const pick=a=>a[Math.floor(rand()*a.length)];
 const nodes=new Map(net.nodes.map(n=>[n.id,n]));
 const group=new T.Group();scene.add(group);
 const hemi=new T.HemisphereLight(),sun=new T.DirectionalLight();
 sun.position.set(65,94,-48);scene.add(hemi,sun);
 const fog=new T.FogExp2(0xffd7af,.00335);scene.fog=fog;
 const uniforms={sunset:{value:1},night:{value:0},rain:{value:0},time:{value:0},gloss:{value:0},pools:{value:0},
  lowCloud:{value:new T.Color()}};
 const sky=new T.Mesh(new T.SphereGeometry(1,36,22),new T.ShaderMaterial({
  uniforms,side:T.BackSide,depthWrite:false,depthTest:false,
  vertexShader:'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:skyFragment
 }));
 sky.frustumCulled=false;sky.renderOrder=-1000;scene.add(sky);
 function canvas(w,h,draw){
  const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;
 }
 const asphalt=canvas(512,512,(ctx,w,h)=>{
  const img=ctx.createImageData(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const a=68+rand()*22+sin(y*.051+x*.008)*1.8+sin(x*PI/32)*1.4;
   img.data.set([a-4,a+1,a+10,255],4*(y*w+x));
  }ctx.putImageData(img,0,0);
 });
 asphalt.wrapS=asphalt.wrapT=T.RepeatWrapping;
 const soft=canvas(64,64,ctx=>{
  const g=ctx.createRadialGradient(32,32,1,32,32,32);g.addColorStop(0,'#0b1624b5');g.addColorStop(.5,'#0c152579');g.addColorStop(1,'#00000000');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64)
 });
 const faces=canvas(512,512,(ctx,w,h)=>{
  ctx.fillStyle='#7290a1';ctx.fillRect(0,0,w,h);
  for(let i=0;i<8;i++)for(let j=0;j<12;j++){
   const x=j*w/12,y=i*64;
   ctx.fillStyle='#384b62';ctx.fillRect(x,y,42,64);
   const g=ctx.createLinearGradient(0,y,0,y+48);g.addColorStop(0,pick(['#5a7487','#7594a0','#475f72','#8c9ea3']));g.addColorStop(1,'#2d455d');
   ctx.fillStyle=g;ctx.fillRect(x+2,y+3,39,46);
   ctx.fillStyle='#b6c6c7';ctx.fillRect(x,y+53,44,11);
   if(rand()<.14){ctx.fillStyle='#dbbe95';ctx.fillRect(x+3,y+4,17,44)}
  }
 });
 const plain=new T.MeshLambertMaterial({flatShading:true});
 const facades=new T.MeshLambertMaterial({map:faces});
 const pavement=new T.MeshLambertMaterial({map:asphalt});
 const paint=new T.MeshLambertMaterial();
 const shadow=new T.MeshBasicMaterial({transparent:true,map:soft,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,opacity:.68});
 const emissive=new T.MeshBasicMaterial();
 const cube=new T.BoxGeometry(),flat=new T.PlaneGeometry(1,1).rotateX(-PI/2);
 const foliage=new T.IcosahedronGeometry(1,0),spire=new T.ConeGeometry(1,1,7);
 const disc=new T.CylinderGeometry(1,1,1,20),orb=new T.SphereGeometry(1,10,7);
 const chunks=new Map(),object=new T.Object3D(),color=new T.Color();
 function add(g,m,c,x,y,z,w,h,d,ry=0,rx=0,rz=0){
  const id=Math.floor(x/192)+','+Math.floor(z/192)+':'+g.id+':'+m.id;
  if(!chunks.has(id))chunks.set(id,{g,m,a:[],x,z});
  chunks.get(id).a.push([x,y,z,w,h,d,ry,rx,rz,c]);
 }
 const box=(c,x,y,z,w,h,d,r=0,m=plain)=>add(cube,m,c,x,y,z,w,h,d,r);
 const shade=(x,z,w,d,y=.055,r=0)=>add(flat,shadow,0xffffff,x,y,z,w,1,d,r);
 const roadTile=new T.PlaneGeometry(1,1).rotateX(-PI/2);
 const beam={value:new T.Vector4()};
 // Shade tyre paths, warm pools under each streetlamp and the headlight footprint.
 // All patterns are attached to the actual road mesh so turning the camera cannot slide them.
 const litRoad=(s,asphalt)=>{
  Object.assign(s.uniforms,{beam,night:uniforms.night,rain:uniforms.gloss,sunsetLight:uniforms.sunset,
   pools:uniforms.pools,roadTime:uniforms.time});
  s.vertexShader='varying vec2 worldRoad; varying vec3 localRoad;\n'+s.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
   worldRoad=(instanceMatrix*vec4(position,1.)).xz;
   float roadLength=length(instanceMatrix[2].xyz);
   localRoad=vec3(position.x*length(instanceMatrix[0].xyz),position.z*roadLength,roadLength);
   ${asphalt?'vMapUv=worldRoad*.09;':''}`);
  s.fragmentShader=(asphalt?wetSurface:'')+'\nuniform vec4 beam; uniform float night,rain,sunsetLight; varying vec2 worldRoad; varying vec3 localRoad;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
   vec2 q=worldRoad-beam.xy;
   float f=dot(q,beam.zw),lat=dot(q,vec2(-beam.w,beam.z));
   float lamps=smoothstep(1.4,4.,f)*(1.-smoothstep(13.,34.,f))*(1.-smoothstep(1.1,3.2,abs(lat)/(1.+.095*max(f,0.))));
   float light=night+.14*rain;
   ${asphalt?`
    float d=localRoad.x;
    float stripe=abs(mod(d,3.6)-1.8);
    float grooves=exp(-pow(abs(stripe-.79)*2.55,2.));
    if(localRoad.z>20.){
     float longitudinal=localRoad.z*.5+5.5-sign(d)*localRoad.y;
     float streetDist=mod(longitudinal-25.+15.55,31.1)-15.55;
     float pool=exp(-.029*pow(abs(abs(d)-6.37),2.)-.031*streetDist*streetDist);
     float tree=mod(longitudinal-20.+7.775,15.55)-7.775;
     float shade=exp(-.12*pow(abs(abs(d)-7.),2.)-.19*tree*tree);
     outgoingLight*=1.-.24*grooves-.32*shade*(1.-max(rain,night))-.085*abs(d)/7.8;
     outgoingLight+=pool*vec3(.104,.082,.051)*(night+rain*.35+sunsetLight*.12);
     float spec=pow(max(0.,1.-abs(abs(d)-6.37+.07*sin(longitudinal*20.))*.83),3.);
     outgoingLight+=rain*spec*vec3(.33,.31,.25)*(.65+.24*sin(longitudinal*41.))*smoothstep(7.,34.,length(q));
    }
    float fresnel=smoothstep(1.,16.,length(q));
    outgoingLight+=rain*vec3(.14,.18,.23)*fresnel*(.6+.38*grooves);
    outgoingLight=wetSurface(outgoingLight,localRoad.xy,grooves,length(q));
    outgoingLight+=lamps*light*vec3(.155,.169,.181);
   `:`
    outgoingLight+=diffuseColor.rgb*(lamps*light*1.15+.12*night);
   `}
   #include <opaque_fragment>`);
 };
 pavement.onBeforeCompile=s=>litRoad(s,true);
 paint.onBeforeCompile=s=>litRoad(s,false);
 facades.onBeforeCompile=s=>{
  s.uniforms.night=uniforms.night;
  s.fragmentShader='uniform float night;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
   vec2 cell=vMapUv*vec2(12.,8.);
   vec2 uvWindow=fract(cell);
   float lit=fract(sin(dot(floor(cell),vec2(14.183,81.473)))*4258.54);
   float pane=step(.072,uvWindow.x)*step(uvWindow.x,.925)*step(.246,uvWindow.y)*step(uvWindow.y,.92);
   outgoingLight+=pane*night*(step(.73,lit)*vec3(.84,.44,.15)+step(lit,.086)*vec3(.22,.37,.51));
   #include <opaque_fragment>`);
 };
 function road(x,z,w,d,r=0,y=0){add(roadTile,pavement,0xffffff,x,y,z,w,1,d,r)}
 // A ring of jagged ridges beyond the seafront.
 const hills=[],mountains=new T.Group();group.add(mountains);
 for(let layer=0;layer<3;layer++){
  const vertices=[],indices=[];
  for(let i=0;i<=440;i++){
   const a=tau*i/440,u=cos(a),v=sin(a),rad=1060+layer*330;
   const h=36+layer*47+Math.pow(.5+.5*sin(9*a+layer),2)*78+sin(32*a+layer)*15+rand()*14;
   const offshore=clamp((u-.45)/.37,0,1);
   vertices.push(u*rad,-170,v*rad,u*rad,h*(1-.65*offshore),v*rad);
   const j=i*2;if(i)indices.push(j-2,j-1,j,j-1,j+1,j);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();
  const haze=new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide,fog:false});
  mountains.add(new T.Mesh(g,haze));hills.push(haze);
 }
 box(0x798a53,-460,-1.19,net.express?425:0,2200,2,net.express?1900:2750);
 const sea=new T.Mesh(new T.PlaneGeometry(net.express?14000:1850,net.express?13000:3600).rotateX(-PI/2),new T.ShaderMaterial({
  uniforms,vertexShader:'varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
  fragmentShader:`varying vec3 p;uniform float night,time,sunset,rain;
   void main(){vec3 d=normalize(p-cameraPosition);
   float footprint=length(fwidth(p.xz));
   float a=sin(p.x*2.7+p.z*2.1+sin(p.z*.5+time)*5.+time)*(1.-smoothstep(.29,1.8,footprint));
   float b=sin(p.z*1.37+p.x*.21-time*1.4)*(1.-smoothstep(.7,3.4,footprint));
   float swell=sin(p.z*.33+p.x*.16+sin(p.x*.26+time*.3)+time*.63)*sin(p.x*.062+p.z*.24+time*.42);
   float gloss=pow(max(0.,dot(d,normalize(vec3(.76,-.1,-.68)))),14.);
   vec3 col=mix(vec3(.105,.41,.53),mix(vec3(.71,.77,.79),vec3(1.,.78,.59),sunset),smoothstep(51.,955.,distance(p,cameraPosition)));
   col+=vec3(.8,.53,.3)*gloss*(.36+.64*smoothstep(.72,.85,a*b))+a*.04+b*.022+swell*.06*(1.-smoothstep(1.,8.,footprint));
   gl_FragColor=vec4(col*(1.-night*.77-rain*.21),1.);}`
 }));
 sea.position.set(1563,-1.55,0);group.add(sea);
 // Seawall, promenade and a cable-stayed viaduct over the bay.
 for(let i=net.express?-514:-720;i<720;i+=16){
  box(0xa5a9a5,636.5,-.93,i,7,2,16);
  for(const y of [.44,.93])box(0xf6e6cb,639.5,y,i,.13,.095,16);
  for(let j=-8;j<8;j+=4)box(0x305262,639.5,.54,i+j,.12,1.03,.12);
 }
 if(!net.express)for(let j=0;j<2;j++){
  const x=729+j*200,z=-558;
  for(const side of [-1,1]){
   add(cube,plain,0xe78450,x,41,z+side*8,3.1,84,3,0,-side*.13);
   box(0x556677,x,1,z+side*8,8,8,7);
   for(let i=1;i<=9;i++){
    const dx=i*10.8*side,dy=48+i*1.8;
    add(cube,plain,0xfcdcb4,x+dx*.5,18+dy*.5,z+side*3,.3,Math.hypot(dx,dy),.3,0,0,Math.atan2(dx,dy));
   }
  }
  box(0xff5747,x,82,z,1.1,1.25,1.15,0,emissive);
 }
 if(!net.express)for(let i=204;i<1060;i+=50){
  box(0x7a7576,i,16.7,-558,50,2.25,16);
  box(0xb2afa6,i,17.91,-551,50,.83,.36);
  box(0xffc999,i,18.23,-550.64,49.9,.12,.1,0,emissive);
  if(i<675||i>1010)box(0xb4aea8,i+25,6,-558,3.5,20,11);
 }
 for(let i=0;i<155;i++){
  const x=-740-rand()*295,z=rand()*1770-885,h=16+rand()*91;
  if(net.express&&z< -388)continue;
  add(foliage,plain,pick([0x79915b,0x637f60,0x598267]),x,-7,z,98,h,130,rand()*PI)
 }
 const trees=[0x497654,0x65944e,0x879844,0x3a7151,0x799a50];
 function tree(x,z,h,pine=false){
  box(0x684c3b,x,h*.29,z,.29,h*.56,.29);
  if(pine){
   add(spire,plain,0x285944,x,h*.53,z,h*.29,h*.8,h*.29);
   add(spire,plain,0x487557,x,h*.78,z,h*.215,h*.68,h*.215)
  }else{
   add(foliage,plain,pick(trees),x,h*.64,z,h*.347,h*.39,h*.34,rand()*6);
   add(foliage,plain,pick(trees),x+.86,h*.8,z+.48,h*.29,h*.33,h*.24,rand()*6);
  }
  shade(x-1.45,z+.58,h*1.62,h*.89,.155);
 }
 const signals=[],signs=new Map(),rect=new T.PlaneGeometry(1,1);
 const banners=canvas(96,256,(ctx,w,h)=>{
  ctx.fillStyle='#196265';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#f7ca7d';ctx.beginPath();ctx.arc(48,52,26,0,tau);ctx.fill();
  ctx.fillStyle='#c8eadd';ctx.font='bold 51px "Microsoft YaHei"';ctx.textAlign='center';
  ctx.fillText('星',48,147);ctx.fillText('湾',48,211);
 });
 const flag=new T.MeshLambertMaterial({map:banners});
 const glow=canvas(64,64,ctx=>{
  const g=ctx.createRadialGradient(32,32,.25,32,32,32);
  g.addColorStop(0,'#fff9df');g.addColorStop(.15,'#ffd79080');g.addColorStop(.42,'#ffae6330');g.addColorStop(1,'#ffac5300');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
 });
 const halo=new T.MeshBasicMaterial({map:glow,depthWrite:false,transparent:true,blending:T.AdditiveBlending});
 function sign(name,x,y,z,w,h,r,bg='#086464'){
  const key=bg+name;
  if(!signs.has(key)){
   const map=canvas(512,128,(ctx,w,h)=>{
    ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);ctx.strokeStyle='#fffadb';ctx.lineWidth=4;ctx.strokeRect(6,6,w-12,h-12);
    ctx.fillStyle='#fffadb';ctx.font='bold 69px "Microsoft YaHei"';ctx.textAlign='center';ctx.fillText(name,w/2,88,w-40);
   });
   signs.set(key,new T.MeshBasicMaterial({map}));
  }
  add(rect,signs.get(key),0xffffff,x,y,z,w,h,1,r)
 }
 const shopNames=['日 光 书 店','潮 汐 旅 馆','S O L A R','云 朵 咖 啡','湾 区 商 行','星 海 超 市','远 山 餐 厅'];
 const nearPOI=(x,z,limit)=>net.places.some(p=>Math.hypot(x-p.x,z-p.z)<limit);
 for(const n of net.nodes){
  road(n.x,n.z,2*junctionHalf,2*junctionHalf,0,-.008);
  for(const to of n.links){
   const dest=nodes.get(to),dx=dest.x-n.x,dz=dest.z-n.z,L=Math.hypot(dx,dz);
   const r=Math.atan2(-dx,-dz),cx=-dz/L,cz=dx/L;
   const at=(d,l)=>[n.x+d*cx+cz*l,n.z+d*cz-cx*l];
   function item(c,d,l,y,w,h,b,m=plain,offset=0){
    const [x,z]=at(d,l);box(c,x,y,z,w,h,b,r+offset,m)
   }
   function line(c,d,l,w,b,offset=0){item(c,d,l,.013,w,.012,b,paint,offset)}
   const white=0xefeeda,dark=0x344552;
   if(n.id<to){
    const [x,z]=at(0,L/2);road(x,z,15.63,L-11,r);
   }
   const len=L-2*junctionHalf;
   line(0xffbd42,.125,L/2,.126,L-28);
   line(white,7.49,L/2,.128,len);
   line(white,3.8,L-14,7.27,.42);
   for(let i=0;i<10;i++)line(white,.43+i*.753,L-11,.38,3.52);
   for(let i=18;i<L-28;i+=7.1)line(white,3.6,i,.14,3.05);
   line(white,3.6,L-20.9,.14,13);
   for(const d of [1.8,5.4]){
    line(white,d,L-21,.23,4.25);
    for(const s of [-1,1])line(white,d+s*.32,L-19.6,.22,1.55,s*.5);
   }
   item(0xc0bcb0,10.6,L/2,-.051,5.6,.38,len);
   item(0xe6d8b8,7.91,L/2,.025,.21,.25,len);
   for(let i=junctionHalf+2;i<L-junctionHalf;i+=4.3)item(0xa8a391,10.67,i,.139,5.24,.002,.04);
   if(net.signal(dest.id)){
    item(dark,8.14,L-12.9,3.35,.18,6.7,.18);
    item(dark,4.36,L-12.9,6.63,7.66,.15,.16);
    item(0x26313b,3.6,L-12.8,5.97,2.4,.92,.35);
    const lights=[];
    for(const d of [2.88,3.6,4.32]){
     const [x,z]=at(d,L-13.06);const lamp=new T.Mesh(orb,new T.MeshBasicMaterial());
     lamp.position.set(x,5.98,z);lamp.scale.set(.28,.28,.12);lamp.rotation.y=r;
     group.add(lamp);lights.push(lamp);
    }
    signals.push({lights,id:dest.id,from:n.id});
    const turn=dest.links.find(i=>(nodes.get(i).row===dest.row)!==(n.row===dest.row));
    const [x,z]=at(6.5,L-12.94);sign(net.name(dest.id,turn??n.id),x,5.99,z,2.98,.87,r,'#15598b');
   }
   for(let i=20;i<L-15;i+=15.55){
    const [x,z]=at(9.34,i);tree(x,z,4.1+rand()*2.65,x< -300||z< -340);
    item(0x768267,9.36,i,.29,1.72,.3,2.81);
    item(0x99ad66,9.36,i,.51,1.55,.21,2.66);
    if(Math.round((i-20)/15.55)%2===0){
     item(dark,8.51,i+5,3.57,.112,7.14,.11);
     item(dark,7.42,i+5,7.12,2.34,.118,.133);
     item(0xffebbc,6.37,i+5,7.009,.92,.12,.47,emissive);
     item(pick([0x0f8884,0xf08745,0x8467a0]),8.94,i+5,4.79,.73,1.96,.061);
     const [fx,fz]=at(8.94,i+4.962),[lx,lz]=at(6.37,i+4.68);
     add(rect,flag,0xffffff,fx,4.79,fz,.71,1.94,1,r);
     add(rect,halo,0xffffff,lx,6.95,lz,3.8,3.3,1,r);
    }
   }
   for(let i=32;i<L-22;i+=24){
    const [x,z]=at(24,i);
    if(x>627||(n.col===5&&dest.col===5&&cx>0)||nearPOI(x,z,40))continue;
    const country=x< -245||z< -300;
    if(country&&rand()<.68){tree(x,z,7+rand()*9,true);continue}
    const h=country?6+rand()*7:11+rand()*26;
    const w=17+rand()*4.3;
    const col=pick([0xf3daba,0xc7bdb0,0xa4b1bc,0xe8a478,0xeee7d2,0xb5bdc8]);
    item(col,24,i,h/2,18,h,w);
    item(0xf2e7d0,24,i,h+.21,18.54,.54,w+.54);
    item(0x58616e,25,i,h+1.2,7,1.8,5);
    item(pick([0xf2d2bb,0xc5e6ea,0xabc2db]),23.96,i,h*.5+1.75,18.12,h-4.3,w+.14,facades);
    item(glassColor(),15,i,1.61,.36,3.2,w-.85);
    item(0x72828b,14.8,i,.46,.14,.85,w-.85);
    item(0xb4a492,14.79,i,2.9,.14,.095,w-.85);
    for(let j=-3;j<=3;j++)item(0x2e4653,14.77,i+j*w*.143,1.95,.14,2.2,.078);
    item(pick([0xac5246,0x38685e,0xc88a52,0x32818e]),14.65,i,3.43,1.18,.41,w+.16);
    for(let j=-2;j<=2;j++)item(col,14.79,i+j*w*.225,h*.5,.49,h,.49);
    if(rand()<.45){
     const [a,b]=at(14.05,i);sign(pick(shopNames),a,3.44,b,6,1.26,r-PI/2,'#244155');
    }
    const [a,b]=at(15,i);shade(a,b,13,25,.16,r);
   }
  }
 }
 function glassColor(){return pick([0x294854,0x354757,0x315961])}
 // A band of roadside vegetation conceals the base of the western hills.
 for(let i=0;i<375;i++){
  const x=-649-rand()*68,z=rand()*1460-730;
  if(net.express&&z< -510)continue;
  tree(x,z,5+rand()*13,true);
 }
 for(let i=0;i<425;i++){
  const z=-529-rand()*85,x=rand()*1330-720;
  if(net.express)continue;
  tree(x,z,6+rand()*17,true);
 }
 // Distinct silhouettes for the navigation landmarks.
 for(const p of net.places){
  const {kind,x,z,name}=p;
  if(net.express&&z< -510)continue;
  const cyan=0x178d9e,cream=0xf1e2c9,marine=0x2c4c67;
  if(kind==='port'||kind==='harbor'){
   for(const d of [-1,1]){
    for(const t of [-1,1])box(0xf29034,x+9*t,10,z+13*d,1.1,20,1.12);
    box(0xff9130,x+6,21,z+13*d,38,1.6,1.3);
    box(cream,x+13,19.4,z+13*d,2.8,2,2.5);
    box(0x1e303c,x+16,14,z+13*d,.13,13,.13);
   }
   for(let i=-2;i<=2;i++)for(let j=0;j<1+Math.round(rand()*2);j++)
    box(pick([0xcb4d34,0x255176,0xf3bc48,0x40939a]),x+i*4,1.65+j*3.3,z,3.98,3.21,14);
  }else if(kind==='hill'||kind==='tower'){
   for(const d of [-1,1])add(cube,plain,cream,x+d*4,22,z,3,45,4,0,0,d*.138);
   add(disc,plain,marine,x,46,z,10,5,10);
   add(disc,plain,cream,x,49.2,z,12,1.4,12);
   add(disc,emissive,0xff964b,x,43,z,10.5,1,10.5);
   add(spire,plain,0xe9d4b3,x,69,z,2.5,41,2.5);
   add(orb,emissive,0xff5341,x,89.6,z,.7,.7,.7);
  }else if(kind==='stadium'){
   for(let i=0;i<30;i++){
    const r=tau*i/30;
    box(i%2?cream:cyan,x+17*sin(r),8,z+17*cos(r),3.77,16,1.7,r);
   }
   add(disc,plain,marine,x,12,z,18,4,18);
   add(disc,plain,cream,x,16,z,19,1.51,19);
  }else if(kind==='park'){
   for(let i=0;i<24;i++)tree(x+sin(i*tau/24)*21,z+cos(i*tau/24)*20,6+rand()*8);
   add(disc,plain,0x407e99,x,.13,z,14,.28,14);
   add(disc,plain,cream,x,1.45,z,1.72,3,1.72);
   add(disc,plain,cream,x,3.25,z,4.62,.59,4.62);
  }else{
   const h=kind==='hotel'?57:14;
   box(cream,x,h*.5,z,28,h,20);
   box(marine,x,h*.5+2,z,28.35,h-5,20.2,0,facades);
   box(marine,x,5,z+12,34,1.3,8);
   for(let i=-3;i<=3;i++)box(cream,x+5*i,2.25,z+14,.7,4.5,.7);
   box(cream,x,h+.5,z,30,1,22);
  }
  for(const side of [-1,1]){
   box(marine,x,4.1,z+side*16,15,3,.28);
   sign(name,x,4.1,z+side*16.15,15,3,side===1?0:PI);
  }
 }
 const sail=new T.BufferGeometry();
 sail.setAttribute('position',new T.Float32BufferAttribute([0,0,0,0,1,0,0,0,1,0,0,1,0,1,0,0,0,0],3));sail.computeVertexNormals();
 for(let i=0;i<80;i++){
  const a=sin(i*71),scale=1.25+cos(i*15)*.44;
  const x=660+rand()*96,z=rand()*1330-665;
  box(0xf5efe1,x,-1.22,z,2.8*scale,.86,6.53*scale,a);
  box(0xc2eefa,x,3.6*scale-.79,z,.12,7.2*scale,.12);
  add(sail,plain,i%5===0?0xff724e:0xfff4dc,x,-.6,z,1,7*scale,2.81*scale,a);
  add(sail,plain,0xfff2d9,x,-.6,z,1,4.9*scale,2.57*scale,a+PI);
 }
 for(let i=0;i<280;i++){
  const x=rand()*1200-600,z=rand()*930-465;
  if(nearPOI(x,z,40)||net.edges.some(e=>{
   const a=nodes.get(e.a),b=nodes.get(e.b),dx=b.x-a.x,dz=b.z-a.z;
   const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
   return Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<52;
  }))continue;
  if(x<-290||z<-340)tree(x,z,8+rand()*15,true);
  else{
   const h=rand()*60+14;
   box(0xcaddf0,x,h*.5,z,19,h,19,0,facades);box(0x686774,x,h+.6,z,18,1.3,18);
  }
 }
 const highlands=buildHighlands({group,net,cube,spire,foliage,plain,emissive,halo,rect,asphalt,uniforms,beam,canvas,wetSurface});
 const batches=[];
 for(const {g,m,a} of chunks.values()){
  const set=new T.InstancedMesh(g,m,a.length);
  let i=0;
  for(const [x,y,z,w,h,d,ry,rx,rz,c] of a){
   object.position.set(x,y,z);object.scale.set(w,h,d);object.rotation.set(rx,ry,rz,'YXZ');object.updateMatrix();
   set.setMatrixAt(i,object.matrix);set.setColorAt(i,color.setHex(c));i++;
  }
  set.computeBoundingSphere();group.add(set);batches.push(set);
 }
 chunks.clear();
 // One static buffer for all intensities. Drops wrap in world space so the
 // front camera and the chase view see the same rain at a given instant.
 const drops=Math.max(...Object.values(showers).map(show=>show.drops));
 const streaks=new Float32Array(drops*6),tips=new Float32Array(drops*4);
 for(let i=0;i<drops;i++){
  const x=rand()*40,y=rand()*18,z=rand()*40,speed=rand();
  streaks.set([x,y,z,x,y,z],i*6);tips.set([0,speed,1,speed],i*4);
 }
 const rainGeo=new T.BufferGeometry(),motion=new T.Vector3(),door=new T.Vector3();
 rainGeo.setAttribute('position',new T.BufferAttribute(streaks,3));
 rainGeo.setAttribute('uv',new T.BufferAttribute(tips,2));
 const rain=new T.LineSegments(rainGeo,new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  uniforms:{time:uniforms.time,pools:uniforms.pools,motion:{value:motion},door:{value:door}},
  vertexShader:`
   uniform float time,pools;
   uniform vec3 motion,door;
   varying float fade;
   void main(){
    // A fixed velocity keeps the cloud continuous when its density changes.
    vec3 wind=vec3(2.35,-10.-uv.y*5.,.85);
    vec3 extent=vec3(40.,18.,40.);
    vec3 p=mod(position+wind*time-cameraPosition,extent)-extent*.5;
    float r=length(p);
    fade=smoothstep(1.6,4.,r)*(1.-smoothstep(15.,20.,r))*(.31+.21*uv.y)*(.48+.52*uv.x);
    p+=(wind-motion)*(.032+.008*pools)*uv.x;
    fade*=smoothstep(0.,1.,dot(vec3(p.xz,1.),door));
    gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*p,1.);
   }`,
  fragmentShader:`varying float fade;
   void main(){gl_FragColor=vec4(.79,.89,.96,fade);}`
 }));
 rain.frustumCulled=false;rain.renderOrder=3;scene.add(rain);
 const spray=tyreSpray(scene,net.express,uniforms);
 const doors=(net.express?.portals||[]).flatMap(pair=>pair.map((s,i)=>{
  const p=net.express.at(s),dir=i?1:-1;
  return {x:p.x,z:p.z,nx:dir*sin(p.yaw),nz:-dir*cos(p.yaw)};
 }));
 let shower,baseFog,mood,transition;
 function applyMood(name,settings){
  shower=settings;
  const weather=name==='wetnight'?'night':shower?'rain':ramps[name]?name:'sunset';
  const [f,a,b,i,c,j]=ramps[weather];
  baseFog=shower?.fog??(weather==='night'?.0045:.0031);
  fog.color.setHex(shower?.haze??f);fog.density=baseFog;
  uniforms.lowCloud.value.copy(fog.color).convertLinearToSRGB();
  hemi.color.setHex(a);hemi.groundColor.setHex(b);hemi.intensity=shower?.light??i;sun.color.setHex(c);sun.intensity=shower?.sun??j;
  const base={night:0x0d142d,rain:0x8496ac,day:0x6c91a9,sunset:0x927d8d}[weather];
  hills.forEach((m,i)=>m.color.setHex(base).lerp(fog.color,(weather==='rain'?.68:0)+i*(weather==='rain'?.12:.24)));
  for(const key of ['sunset','night'])uniforms[key].value=Number(key===weather);
  uniforms.rain.value=shower?.cloud??0;
  uniforms.gloss.value=shower?.gloss??0;
  uniforms.pools.value=shower?.pools??0;
  rain.visible=!!shower?.drops;rainGeo.setDrawRange(0,(shower?.drops??0)*2);
  shadow.opacity=weather==='night'?.3:.69;
  halo.opacity=weather==='night'?.91:shower ? .44*shower.cloud : weather==='sunset'?.21:0;
  halo.visible=halo.opacity>0;
  facades.emissive.setHex(weather==='night'?0x112133:0x000000);
 }
 function setMood(name,blend=false){
  const next=showers[name];
  // Only the travelling daytime squall requests a crossfade. Preview
  // cameras, manual selections and trip resets always paint immediately.
  if(blend&&shower&&next&&mood!=='wetnight'&&name!=='wetnight'){
   if(mood===name)return;
   transition={from:mood,start:uniforms.time.value,amount:0,source:shower,target:next,current:{},
    haze:fog.color.clone(),endHaze:new T.Color(next.haze),color:new T.Color()};
  }else{
   transition=null;
   applyMood(name,next);
  }
  mood=name;
 }
 setMood('sunset');
 function update(dt,time,ego,camera,actors=[]){
  // Use the simulation clock. A sensor pass and a display pass at the
  // same instant must not advance the blend twice, even in fast-forward.
  if(transition){
   const t=transition,u=(time-t.start)/1.5;
   if(u<0||u>=1){
    applyMood(mood,t.target);transition=null;
   }else{
    t.amount=u*u*(3-2*u);
    for(const key of blendFields)t.current[key]=t.source[key]+(t.target[key]-t.source[key])*t.amount;
    t.current.drops=Math.round(t.current.drops);
    t.current.haze=t.color.lerpColors(t.haze,t.endHaze,t.amount).getHex();
    applyMood(mood,t.current);
   }
  }
  uniforms.time.value=time;
  spray(actors,ego,shower);
  beam.value.set(ego.x,ego.z,Math.sin(ego.yaw),-Math.cos(ego.yaw));
  const p=camera.position;sky.position.copy(p);sky.scale.setScalar(camera.far*.86);
  if(highlands){
   const covered=highlands.update(p);
   rain.visible=!!shower?.drops&&!covered;
   mountains.position.set(p.x,p.y*.70-4,p.z);
   const open=clamp((-p.z-525)/310,0,1);
   const thinning=shower ? .55-.31*Math.min(1,shower.drops/showers.rain.drops)-.24*shower.pools : .55;
   fog.density=baseFog*(1-open*thinning);
  }
  for(const m of batches){
   const s=m.boundingSphere;
   const range=(m.material===shadow?115:m.geometry===foliage||m.geometry===spire?270:400)+s.radius;
   m.visible=p.distanceToSquared(s.center)<range*range;
  }
  for(const signal of signals){
   const state=net.green(signal.id,signal.from,time);
   for(let i=0;i<3;i++)signal.lights[i].material.color.setHex((state?2:0)===i?(state?0x28ff98:0xff2710):0x0b1b23);
  }
  if(rain.visible){
   motion.set(sin(ego.yaw),ego.grade||0,-cos(ego.yaw)).multiplyScalar(ego.v||0);
   // Clip the portion of the rain volume behind the approaching portal,
   // even before the camera itself reaches the covered section.
   door.set(0,0,1);
   for(const {x,z,nx,nz} of doors){
    const dx=p.x-x,dz=p.z-z;
    if(dx*dx+dz*dz<32*32){
     door.set(nx,nz,dx*nx+dz*nz);break;
    }
   }
  }
  return transition;
 }
 return {update,setMood};
}

