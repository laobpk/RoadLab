import * as T from './three.js';
import {vehicleModel} from './scene.js';

// Road coordinates (right, forward) map to (x, -z). The camera never drives simulation.
export function district(canvas){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
 renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(46,2,.12,420);
 scene.background=new T.Color(0xffe5c7);
 scene.fog=new T.FogExp2(0xfedcb8,.008);
 const dome=new T.Mesh(new T.SphereGeometry(350,36,20),new T.ShaderMaterial({
   side:T.BackSide,
   vertexShader:'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:'varying vec3 v; void main(){vec3 d=normalize(v); float h=smoothstep(-.02,.45,d.y);float a=length(d-normalize(vec3(.32,.23,-1.)));gl_FragColor=vec4(mix(vec3(1.,.84,.68),vec3(.28,.57,.79),h)+vec3(.5,.42,.27)*exp(-a*6.)+vec3(1.-smoothstep(.04,.042,a)),1.);}'
 }));
 scene.add(dome,new T.HemisphereLight(0xfff5e3,0x97b4d6,1.7));
 const sun=new T.DirectionalLight(0xffedcc,2.2);sun.position.set(-8,14,-5);scene.add(sun);
 const cube=new T.BoxGeometry(),ball=new T.SphereGeometry(1,12,8),mats=new Map();
 const basic=c=>new T.MeshBasicMaterial({color:c});
 function mat(c){
  if(c.isMaterial)return c;
  if(!mats.has(c))mats.set(c,new T.MeshStandardMaterial({color:c,roughness:.75}));
  return mats.get(c);
 }
 function mesh(p,geo,c,x,y,z){
  const m=new T.Mesh(geo,mat(c));p.add(m);m.position.set(x,y,z);return m;
 }
 function box(p,c,x,y,z,w,h,d){const m=mesh(p,cube,c,x,y,z);m.scale.set(w,h,d);return m}
 function group(p,x=0,y=0,z=0){const m=new T.Group();p.add(m);m.position.set(x,y,z);return m}
 const ego=vehicleModel(scene,box,mesh,basic,0x55d9cd);
 const other=vehicleModel(scene,box,mesh,basic,0xec7031);
 const glass=0x19344b,white=0xece6d5,orange=0xf66b29;
 const door=group(other,-.93,.5,-.89);
 box(door,0xed7433,0,.11,.57,.09,.65,1.14);
 box(door,glass,0,.61,.58,.055,.39,1.09);
 box(door,0xed7433,0,.8,.57,.06,.04,1.14);
 const walker=group(scene);
 function sphere(p,c,x,y,z,w,h,d){const o=mesh(p,ball,c,x,y,z);o.scale.set(w,h,d);return o}
 const torso=group(walker,0,.88,0),legs=[],arms=[];
 sphere(torso,0xff582a,0,.3,0,.24,.39,.18);
 box(torso,0x293a57,0,.28,.17,.33,.45,.19);
 sphere(torso,0xe39667,0,.78,0,.145,.18,.15);
 sphere(torso,0x28314a,0,.86,.012,.158,.13,.16);
 for(const d of [-1,1]){
  const leg=group(walker,.112*d,.9,0),shin=group(leg,0,-.42);
  box(leg,glass,0,-.21,0,.145,.45,.157);
  box(shin,0x354d70,0,-.2,0,.12,.42,.13);
  box(shin,white,0,-.41,-.04,.15,.105,.255);legs.push({leg,shin,d});
  const arm=group(torso,.234*d,.5,0),lower=group(arm,0,-.31);
  box(arm,orange,0,-.15,0,.11,.34,.13);
  box(lower,orange,0,-.12,0,.11,.26,.11);
  sphere(lower,0xedac78,0,-.27,0,.064,.088,.07);arms.push({arm,lower,d});
 }
 const bike=group(walker),helmet=sphere(torso,0xffc42b,0,.9,0,.19,.15,.2);
 const rim=new T.TorusGeometry(.261,.043,8,24);
 for(const d of [-1,1]){
  const wheel=mesh(bike,rim,0x141f2c,0,.306,d*.61);wheel.rotation.y=Math.PI/2;
  const hub=mesh(bike,new T.CylinderGeometry(.144,.144,.1,14),0x90a6b3,0,.306,d*.61);hub.rotation.z=Math.PI/2;
  box(bike,0x1b2733,0,.41,d*.45,.11,.08,.46).rotation.x=d*.44;
 }
 box(bike,0xe4aa18,0,.46,0,.34,.16,1.07);
 box(bike,glass,0,.71,.1,.31,.1,.43);
 box(bike,0xf3ba3e,0,.61,.17,.3,.22,.46);
 box(bike,glass,0,.83,-.55,.065,.95,.085).rotation.x=.22;
 box(bike,glass,0,1.27,-.45,.62,.062,.06);
 sphere(bike,basic(0xffe6b5),0,1.18,-.61,.107,.11,.107);
 const shadow=sphere(walker,0x263140,0,.013,0,.35,.01,.44);
 function person(b,t,ride){
  walker.position.set(b[0],0,-b[1]);walker.rotation.y=-b[6];
  bike.visible=helmet.visible=ride;torso.rotation.x=ride?-.23:-.06;
  const phase=b[2]?Math.sin(t*8):0;
  for(const {leg,shin,d} of legs){leg.rotation.x=ride?1.08:phase*d*.57;shin.rotation.x=ride?-1.32:-.08-.44*Math.max(0,-d*phase)}
  for(const {arm,lower,d} of arms){arm.rotation.x=ride?.86:-phase*d*.52;lower.rotation.x=ride?.88:.32}
  shadow.scale.z=ride?.95:.45;
 }
 const outline=new T.EdgesGeometry(cube);
 function frame(color){const l=new T.LineSegments(outline,new T.LineBasicMaterial({color,depthTest:false,transparent:true,opacity:.92}));l.renderOrder=2;scene.add(l);return l}
 const seen=frame(0x64ffda),actual=frame(0xff9c54);
 const signal=group(scene),bulbs={};
 for(const [i,name] of ['red','yellow','green'].entries()){
  const c=basic(0x323639);
  sphere(signal,c,0,5.24-.42*i,.21,.16,.16,.08);bulbs[name]=c;
 }
 box(signal,0x112434,0,4.82,0,.61,1.48,.32);
 box(signal,0x3b4c56,3.15,5.7,0,6.5,.115,.14);
 box(signal,0x3b4c56,6.32,2.87,0,.16,5.74,.16);
 let layout=null,config;
 function build(c){
  if(layout){
   layout.traverse(o=>{if(o.isInstancedMesh)o.dispose()});
   scene.remove(layout);
  }
  config=c;layout=group(scene);
  const k=c.kind,S=c.station,intersection=['red','bike','ped'].includes(k),cross=k==='red'?S+3.6:S;
  const batch=[],bushes=[];
  const block=(col,x,h,s,w,y,d,rot=0)=>batch.push([col,x,h,-s,w,y,d,rot]);
  let seed=3703;
  const rnd=()=>{seed=seed*16807%2147483647;return seed/2147483647};
  block(0x809485,0,-.32,66,280,.35,360);
  block(0x404d5b,0,-.09,70,12,.18,290);
  if(intersection)block(0x404d5b,0,-.082,cross+9,200,.17,12);
  for(const side of [-1,1]){
   for(let s=-42;s<215;s+=2){
    if(intersection&&Math.abs(s-cross-9)<6)continue;
    if(k==='merge'&&side===1&&s<S+15)continue;
    block(0xb2aba3,side*8.9,-.039,s,5.8,.3,1.99);
    block(0xdee0d6,side*6.07,.086,s,.2,.155,1.96);
    block(0xe4e6d5,side*5.55,.018,s,.12,.018,2);
   }
   for(let s=-46;s<205;s+=6){
    if(intersection&&s>cross-3&&s<cross+17)continue;
    block(0xf2f2e9,side*1.8,.017,s,.13,.02,3.15);
   }
   for(let s=-44;s<200;s+=14){
    if(intersection&&Math.abs(s-cross-9)<14)continue;
    const width=10+rnd()*3,h=9+Math.floor(rnd()*8)*3,front=11.4+rnd()*2;
    block([0xbdad97,0x929da7,0xd6c2a5,0xa1acb5,0xc7bdb3][Math.floor(rnd()*5)],side*(front+5),h/2,s,10,h,width);
    block(0x576777,side*(front+5),h+.32,s,10.5,.5,width+.42);
    block(0x627689,side*(front+4),h+1.15,s,4,1.6,4);
    for(let j=0;j<h-2;j+=3){
     block(j===0?0x213548:0x456076,side*(front-.03),j+1.64,s,.12,1.79,width-.62);
     block(0x4d667c,side*(front+5),j+1.64,s-width*.5-.032,8.9,1.76,.12);
    }
    for(let n=-2;n<=2;n++){
     block(0x9cacaf,side*(front-.12),h/2,s+n*2.03,.25,h,.16);
     block(0x919ea0,side*(front+5+n*1.65),h/2,s-width*.5-.127,.13,h,.28);
    }
    block([0xd58455,0x407b7a,0x3e5264][Math.floor(rnd()*3)],side*(front-.54),3.1,s,1.37,.45,width-.6);
    if(k==='merge'&&side===1&&s<S+15)continue;
    const x=side*7.4;
    block(0x58616c,x,3.04,s-4,.09,6.1,.09);
    block(0x566577,x-side*.72,6.14,s-4,1.56,.09,.13);
    block(0xffedc0,x-side*1.5,6.04,s-4,.82,.14,.35);
    block(0x795441,x,1.45,s+1,.31,2.9,.29);
    bushes.push([0x497757,x,3.26,-s-1,1.65,2.13,1.7,0],[0x73965a,x+.6,4.12,-s-1,1.22,1.74,1.35,0]);
    block(0x83928f,x,.27,s+1,1.5,.44,2.4);
    block(0x587359,x,.54,s+1,1.36,.36,2.2);
   }
  }
  if(intersection){
   // Side streets recede beyond the four corners.
   for(const d of [-1,1])for(const face of [-1,1]){
    block(0xbfb4a3,49*d,.02,cross+9+7.65*face,77,.14,3.15);
    for(let i=0;i<7;i++){
     const x=(18+13*i)*d,level=9+3*((i+3*d+4*face+15)%6),z=cross+9+face*15;
     block(0xaea69b,x,level/2,z,11,level,10);
     block(0x526170,x,level+.3,z,11.2,.63,10.2);
     for(let h=1;h<level;h+=3){
      block(0x43627e,x,h+.45,z-5.03*face,10,1.45,.18);
      block(0x536a7e,x-5.51*d,h+.45,z,.14,1.45,9);
     }
     for(let v=-2;v<=2;v++)block(0xb3aea5,x+v*2,level/2,z-5.16*face,.22,level,.15);
     block(0x795441,x,1.3,z-7*face,.24,2.6,.24);
     bushes.push([0x5b8057,x,3.1,-z+7*face,1.42,1.94,1.44,0]);
    }
   }
   for(const s of [cross,cross+18])for(let i=-7;i<=7;i++)block(white,i*.76,.021,s,.42,.024,3.45);
   block(white,0,.018,cross-3.6,11.1,.024,.37);
   for(const i of [-1,1])for(let j=9;j<64;j+=6)block(white,i*j,.015,cross+9,3.4,.01,.16);
   for(let d of [-3.6,0,3.6]){
    block(white,d,.02,cross-10,.23,.02,4);
    for(let dir of [-1,1])block(white,d+.31*dir,.02,cross-8.52,.24,.02,1.47,dir*.49);
   }
  }
  if(k==='merge'){
   block(0x404d5b,6.9,-.1,S-42,5,.2,90);
   block(0x404d5b,5.9,-.098,S+3,4,.15,20,.43);
   block(white,9.38,.01,S-41,.12,.02,88);
   block(white,7.35,.018,S+6,.14,.02,9,.48);
   for(let i=0;i<5;i++)block(white,6.97-i*.3,.015,S+2+i,1.3,.023,.25,.45);
  }
  if(k==='work'){
   for(let s=0;s<=12;s+=2){
    for(const d of [-1,1]){
     block(0xe48a33,d*1.54,.32,S+s,.25,.65,.28);
     block(white,d*1.54,.45,S+s,.26,.1,.29);
    }
   }
   for(const z of [S+.25,S+11.75]){
    block(orange,0,.75,z,3.4,.82,.27);
    for(let j=-3;j<=3;j++)block(white,j*.46,.75,z-.16,.22,.73,.05);
    for(let x of [-1,1])block(0x374553,x,.26,z,.15,.5,.4);
   }
   block(0x333d47,0,1.9,S+.5,2.2,1.12,.2);
   for(let i=-2;i<=2;i++)block(0xffb433,-.45+Math.abs(i)*.23,1.9+i*.18,S+.36,.26,.13,.13);
  }
  signal.visible=k==='red';signal.position.set(0,0,-S-4);
  function instances(geo,items){
   const m=new T.InstancedMesh(geo,mat(0xffffff),items.length),obj=new T.Object3D();
   items.forEach(([c,x,y,z,w,h,d,ry],i)=>{
    obj.position.set(x,y,z);obj.rotation.y=ry;obj.scale.set(w,h,d);obj.updateMatrix();
    m.setMatrixAt(i,obj.matrix);m.setColorAt(i,new T.Color(c));
   });
   layout.add(m);
  }
  instances(cube,batch);instances(ball,bushes);
 }
 function render(c,f,view,show){
  if(c!==config)build(c);
  const [x,s,v,yaw]=f.ego,k=c.kind,b=f.body;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();
  ego.position.set(x,0,-s);ego.rotation.y=-yaw;
  ego.userData.lamp.color.setHex(f.ego[5]<-.5?0xff3529:0xb22625);
  walker.visible=k==='ped'||k==='bike';
  if(walker.visible)person(b,f.i*.02,k==='bike');
  other.visible=['merge','cut','door'].includes(k);
  if(other.visible){
   other.position.set(k==='door'?2.57:b[0],0,-b[1]);other.rotation.y=-b[6];
   door.visible=k==='door';
   door.rotation.y=-Math.asin(Math.min(1,Math.max(0,(b[4]-1.86)/1.14)));
  }
  for(const [name,mat] of Object.entries(bulbs))mat.color.setHex(name===f.light?({red:0xff210b,green:0x16ff95,yellow:0xffac00})[name]:0x26303b);
  for(const [frame,q] of [[actual,b],[seen,f.seen]]){
   frame.visible=!!show&&!!q;
   if(frame.visible){
    const h=walker.visible?1.92:k==='work'?1.15:1.55;
    frame.position.set(q[0],h*.5,-q[1]);frame.rotation.y=-q[6];frame.scale.set(q[4],h,q[5]);
   }
  }
  if(view==='top'){
   cam.position.set(x,34,-s+9);cam.lookAt(x,0,-s-9);
  }else if(view==='driver'){
   cam.position.set(x-.36,1.36,-s-.74);cam.lookAt(x+Math.sin(yaw)*22,.7,-s-22);
  }else{
   const z=cam.aspect<1.4?1.32:1;
   cam.position.set(x-3.1*z,4.55*z,-s+8.62*z);cam.lookAt(x+.4,.76,-s-5.25);
  }
  dome.position.copy(cam.position);
  renderer.render(scene,cam);
 }
 return render;
}

