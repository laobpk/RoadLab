import * as T from './three.js';
import {createVehicle} from './drive_vehicle.js';

// The proving ground has its own local X/Z frame, with no lane snapping or
// invisible road boundary. Markings, cones and tyre traces are visual guides.
export function createFacility(canvas){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,1,.08,980);
 scene.fog=new T.FogExp2(0x91adbc,.004);
 const sky=new T.Mesh(new T.SphereGeometry(790,48,24),new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,
  vertexShader:`varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 v;
  void main(){
   vec3 p=normalize(v);
   float d=length(p-normalize(vec3(.42,.115,-1.)));
   float h=max(p.y,0.);
   vec3 c=mix(vec3(.86,.58,.48),vec3(.17,.39,.64),smoothstep(0.,.26,h));
   c=mix(c,vec3(.023,.087,.21),smoothstep(.13,.65,h));
   c+=vec3(.67,.39,.12)*exp(-7.*d)+vec3(1.,.84,.44)*(1.-smoothstep(.039,.041,d));
   gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
  }`
 }));
 scene.add(sky);
 scene.add(new T.HemisphereLight(0xd8ebff,0x8898ad,1.94));
 for(const [x,y,z,tint,w] of [[4,6,-8,0xffdcac,3.45],[-5,3,4,0xa1d9ff,2.3]]){
  const l=new T.DirectionalLight(tint,w);l.position.set(x,y,z);scene.add(l);
 }
 const surface=new T.MeshStandardMaterial({color:0x344553,metalness:.14,roughness:.48});
 const pad=new T.Mesh(new T.PlaneGeometry(620,820),surface);
 pad.rotation.x=-Math.PI/2;pad.position.z=-120;scene.add(pad);
 const batches=new Map(),dummy=new T.Object3D();
 const cube=new T.BoxGeometry(1,1,1),cone=new T.CylinderGeometry(.14,.5,1,9),peak=new T.ConeGeometry(.5,1,7);
 function add(g,color,x,y,z,w,h,d,lit=false,rot=0){
  const key=g.id+'-'+lit;
  if(!batches.has(key))batches.set(key,{lit,g,list:[]});
  batches.get(key).list.push([color,x,y,z,w,h,d,rot]);
 }
 const box=(...p)=>add(cube,...p);
 let seed=812;
 const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
 for(let i=0;i<120;i++){
  const a=i*2.4,r=300+random()*160,h=12+random()*67;
  add(peak,0x335267,Math.sin(a)*r,h*.42-4,-100+Math.cos(a)*r,65+random()*135,h,135,false,a);
 }
 for(let i=-16;i<=16;i++){
  const x=i*7;
  box(0x60757b,x,.003,-100,.026,.001,510);
  box(0x50636c,0,.004,-i*14-112,230,.001,.026);
 }
 for(const side of [-1,1]){
  const a=side*11;
  box(0x9aafad,a,.006,-117,.16,.005,350);
  box(0x1b8390,a+side*1,.005,-117,1.6,.004,350);
  box(0xf9f3de,a+side*1.93,.007,-117,.07,.004,350);
  for(let j=0;j<80;j++){
   const z=45-j*4.4;
   box(j%2?0xd1dee5:0x147b92,a+side*.48,.014,z,.75,.013,4.38);
   if(j%2===0)box(0x95aba8,side*1.8,.012,z,.075,.004,4.1);
   if(j%4===2){
    const x=side*9.45;
    box(0x263440,x,.035,z,.43,.07,.43);
    add(cone,0xff652f,x,.315,z,.35,.57,.35);
    add(cone,0xfff3d5,x,.38,z,.205,.095,.205,true);
   }
  }
  for(let j=0;j<13;j++){
   const x=side*23,z=25-j*27;
   box(0x364c60,x,5,z,.15,10,.15);
   box(0x182737,x,9.9,z,2.6,1,.17);
   for(let k=0;k<4;k++)box(0xffffdf,x-.93+k*.62,9.9,z+.1,.51,.66,.058,true);
   box(0xffae68,side*11.1,.05,z,.26,.095,.21,true);
   for(let k=0;k<3;k++){
    const u=x*2.8+side*random()*26,h=2+random()*4;
    box(0x384c60,u,h/2,z-k*8,5,h,7);
    box(0x8fb4c5,u-side*2.53,h*.78,z-k*8,.09,.28,6,true);
   }
   box(0xc3d4da,x+side*8,.45,z,.19,.55,26.9);
  }
 }
 for(let n=-2;n<20;n++){
  const z=-n*15;
  for(const side of [-1,1]){
   box(0xe0ece7,side*5.5,.009,z,2,.005,.09);
   for(let j=0;j<4;j++)box(0x889a9f,side*6.34,.009,z-1.4-j*1.4,.32,.005,.055);
  }
 }
 for(const {lit,g,list} of batches.values()){
  const b=new T.InstancedMesh(g,lit?new T.MeshBasicMaterial():new T.MeshStandardMaterial({roughness:.78}),list.length);
  list.forEach(([color,x,y,z,w,h,d,rot],i)=>{
   dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.y=rot;dummy.updateMatrix();
   b.setMatrixAt(i,dummy.matrix);b.setColorAt(i,new T.Color(color));
  });
  scene.add(b);
 }
 const vehicle=createVehicle(scene);
 // Soft contact patch under the physical car. The comparison car stays translucent.
 const shadow=new T.Mesh(new T.PlaneGeometry(3.3,6.1),new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'varying vec2 v;void main(){vec2 a=abs(v*2.-1.);gl_FragColor=vec4(.015,.026,.044,.66*(1.-smoothstep(.4,1.,max(a.x,a.y))));}'
 }));
 scene.add(shadow);shadow.rotation.order='YXZ';shadow.rotation.x=-Math.PI/2;
 const lines=[0x57f2cd,0xffbb64].map((color,k)=>{
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(1024*6),3));
  const idx=[];
  for(let i=0;i<1023;i++){const j=i*2;idx.push(j,j+1,j+2,j+1,j+3,j+2)}
  geometry.setIndex(idx);geometry.setDrawRange(0,0);
  const line=new T.Mesh(geometry,new T.MeshBasicMaterial({color,side:T.DoubleSide,transparent:true,opacity:.84,depthWrite:false}));
  line.frustumCulled=false;scene.add(line);
  return (frames,i,show)=>{
   line.visible=show;
   if(!show)return;
   const attr=geometry.attributes.position;
   const count=Math.min(frames.length,1024,i+1);
   for(let j=0;j<count;j++){
    const c=frames[j];
    for(let b=0;b<2;b++){
     const u=b?.102:-.102;
     attr.setXYZ(2*j+b,c.x+u*Math.cos(c.yaw),.035+.007*k,c.z+u*Math.sin(c.yaw));
    }
   }
   attr.needsUpdate=true;geometry.setDrawRange(0,Math.max(0,count-1)*6);
  };
 });
 return function draw(runs,selected,i,air,live){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(1.6,devicePixelRatio);
  if(canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio))renderer.setSize(w*ratio,h*ratio,false);
  const c=runs[selected].frames[i],ghost=live?null:runs[1-selected].frames[i];
  const separation=ghost?Math.hypot(ghost.x-c.x,ghost.z-c.z):0;
  const midX=ghost?(c.x+ghost.x)*.5:c.x,midZ=ghost?(c.z+ghost.z)*.5:c.z;
  const span=Math.min(42,separation),angle=live?c.yaw*.75:0;
  const distance=air?9:9.3+span*.65,up=air?23+span:3.3+span*.38;
  camera.aspect=w/h;camera.updateProjectionMatrix();
  camera.position.set(midX-Math.sin(angle)*distance+(air?0:1.72),up,midZ+Math.cos(angle)*distance);
  camera.lookAt(midX+Math.sin(angle)*6,.24,midZ-Math.cos(angle)*(air?2:4.4));
  sky.position.copy(camera.position);
  surface.roughness=runs[selected].wet?.36:.87;surface.color.set(runs[selected].wet?0x314657:0x56606a);
  shadow.position.set(c.x,.026,c.z);shadow.rotation.y=-c.yaw;
  lines.forEach((line,k)=>line(runs[k].frames,i,!live||k===selected));
  vehicle.draw({car:c,ghost,time:c.time,weather:runs[selected].wet?'rain':'sunset'},0,camera,false);
  renderer.render(scene,camera);
 };
}

