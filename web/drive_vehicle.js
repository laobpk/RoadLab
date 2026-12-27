import {wide,champion} from './drive_lk03_data.js';
import * as T from './three.js';
import {chassisSpec,vehicleSpecs} from './drive_dynamics.js';

// Local X points right, -Z points forward. Wheel indices are FL, FR, RL, RR.
const {sin,cos,abs,atan,atan2,tan,min,max,sqrt,PI}=Math;
const assets={'2025':champion,'2027':wide};
export const trianglesFor=id=>assets[id].triangles;
const clip=(x,lo,hi)=>max(lo,min(hi,x));
const mix=(a,b,t)=>a+(b-a)*t;
const circle=(r,w,n=28)=>new T.CylinderGeometry(r,r,w,n).rotateZ(PI/2);
function attach(parent,g,m,x=0,y=0,z=0){
 const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}
function texture(w,h,draw){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 draw(canvas.getContext('2d'),w,h);
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
 return map;
}

// Yaw is positive towards +X in simulation, hence the negative Three.js Y
// angle for a nose pointing down -Z. Positive pitch lifts that nose, while
// positive roll lowers the left (-X) side. The eye uses these same frames.
const roadFrame=(angles,c)=>angles.set(atan(c.grade||0),-c.yaw,0,'YXZ');
const bodyFrame=(angles,c)=>angles.set(c.pitch||0,0,c.roll||0,'YXZ');
const orientation=new T.Euler(),translation=new T.Vector3();
export function driverEye(c,out){
 const {cgHeight:pivotY,cgForward}=vehicleSpecs[c.modelId]||chassisSpec;
 return out.set(-.26,1.33-pivotY,cgForward-.6)
  .applyEuler(bodyFrame(orientation,c))
  .add(translation.set(0,pivotY+(c.heave||0),-cgForward))
  .applyEuler(roadFrame(orientation,c))
  .add(translation.set(c.x,c.y||0,c.z));
}

// Only the sprung child heaves, rolls and pitches. Tyres follow the road frame.
function rig(scene,spec){
 const {wheelbase,track,radius,cgHeight:pivotY,cgForward}=spec;
 const halfTrack=track/2,axles=[-wheelbase/2,wheelbase/2];
 const root=new T.Group(),sprung=new T.Group(),body=new T.Group();
 sprung.name='chassis';body.name='body';
 scene.add(root);root.add(sprung);sprung.add(body);
 body.position.set(0,-pivotY,cgForward);
 const wheels=Array.from({length:4},(_,i)=>{
  const upright=new T.Group(),rotor=new T.Group();
  upright.name=['FL','FR','RL','RR'][i];rotor.name='rotor';
  root.add(upright);upright.add(rotor);
  const x=i%2?halfTrack:-halfTrack,z=axles[i>>1];
  upright.position.set(x,radius,z);
  return {upright,rotor,x,z};
 });
 function update(c,dt){
  const pitch=c.pitch||0,roll=c.roll||0,heave=c.heave||0;
  root.position.set(c.x,c.y||0,c.z);
  roadFrame(root.rotation,c);
  sprung.position.set(0,pivotY+heave,-cgForward);
  bodyFrame(sprung.rotation,c);
  const steer=tan(c.steer||0);
  for(let i=0;i<4;i++){
   const {upright,rotor,x,z}=wheels[i];
   const road=c.wheelRoad?.[i],height=c.wheelHeight?.[i];
   const travel=c.wheelTravel?.[i];
   // Old recordings do not contain suspension or individual wheel channels.
   const inferred=Number.isFinite(travel)?heave+roll*x-pitch*(z+cgForward)+travel:0;
   upright.position.y=radius+(Number.isFinite(height)?height:Number.isFinite(road)?road:inferred);
   upright.rotation.y=-(c.wheelSteer?.[i]??(i<2?atan2(steer,1-x*steer/wheelbase):0));
   upright.rotation.z=c.wheelTilt?.[i]??0;
   const spin=c.wheelSpin?.[i];
   rotor.rotation.x=Number.isFinite(spin)?-spin:(rotor.rotation.x-(c.v||0)*dt/radius)%(2*PI);
  }
 }
 return {root,sprung,body,wheels,update,spec};
}

// The offline modeller writes independent indexed streams per material.
// Keep a single copy of each geometry for driving, the lab and the garage.
const geometry=new Map();
function decode(id){
 if(geometry.has(id))return geometry.get(id);
 const meshes=assets[id].parts.map(([group,name,n,data])=>{
  const bytes=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0));
  const g=new T.BufferGeometry(),p=new Int16Array(bytes.buffer,0,n*3);
  const normals=new Int8Array(bytes.buffer,n*6,n*3);
  g.setAttribute('position',new T.BufferAttribute(Float32Array.from(p,x=>x/13000),3));
  g.setAttribute('normal',new T.BufferAttribute(normals,3,true));
  g.setIndex(new T.BufferAttribute(new Uint16Array(bytes.slice(n*9).buffer),1));
  return {group,name,g};
 });
 geometry.set(id,meshes);
 return meshes;
}
export const paints=[['赛道红',0xcf1325],['赛道黄',0xffb709],['极光银',0xa5b2bd],['钛影灰',0x565960],['曜石黑',0x202126],['云杉青',0x008589],['冠军橙',0xff690d]];
const colors={'2027':0,'2025':6};
const paintKey=id=>id==='2027'?'roadlab.03.paint':'roadlab.03.paint.'+id;
for(const id in colors)try{
 const saved=localStorage.getItem(paintKey(id));
 if(saved!==null&&paints[+saved])colors[id]=+saved;
}catch{}
export function paintIndex(id=chassisSpec.id){return colors[id]}
export function applyPaint(index,id=chassisSpec.id){
 if(!paints[index])return;
 colors[id]=index;
 try{localStorage.setItem(paintKey(id),index)}catch{}
}
// Analytic environment. Bright ribbon lights and horizon falloff depend on
// the actual camera reflection vector; the environment stays fixed in world space.
const reflection=`
 vec3 eye=normalize(vViewPosition);
 vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
 float f=pow(1.-clamp(dot(eye,normal),0.,1.),3.2);
 float up=ray.y,phi=atan(ray.x,ray.z);
 float horizon=.045+.024*sin(12.*phi)+.014*sin(33.*phi);
 float strip=smoothstep(.13,.19,up)*(1.-smoothstep(.23,.39,up));
 float sky=smoothstep(horizon-.035,horizon+.04,up);
 float edge1=1.-smoothstep(.005,.065,abs(up-.76-.16*cos(4.*phi)));
 float edge2=1.-smoothstep(.008,.04,abs(up-.43+.15*cos(2.*phi)));
 float panel=smoothstep(.36,.47,sin(3.*phi+.8));
 vec3 light=skyTint*(sky*(.42+.5*strip)+edge1*(.6+1.1*panel)+edge2*.56*panel);
 light+=vec3(1.,.82,.64)*smoothstep(.93,.999,cos(4.*phi+.2))*(1.-smoothstep(.02,.36,abs(up-.28)))*.84;
 light+=vec3(.13,.18,.21)*(1.-sky)*smoothstep(-.8,-.25,up);
 if(isPaint){
   float rim=smoothstep(.39,.75,up)*(1.-smoothstep(.75,.86,up));
   vec3 flake=diffuseColor.rgb*(.11+.22*rim+.12*strip)*skyTint;
   float softbox=1.-smoothstep(.012,.064,abs(up-.27-.06*sin(2.*phi)));
   outgoingLight=(outgoingLight*(.47+.26*sky)+flake)*(1.-.31*f)
     +light*(.026+.39*f)+skyTint*(.113*softbox+.09*edge2*panel);
 }else{
   outgoingLight=outgoingLight*(.63+.22*sky)+light*(coat.x+coat.y*f);
 }
 #include <opaque_fragment>`;
function buildBody(car){
 const {id,radius}=car.spec,{palette}=assets[id];
 const {body,root}=car,skyTint={value:new T.Color()};
 const mats={};
 for(const [name,[color,metal,rough]] of Object.entries(palette)){
  const luminous=['DRL','Beam','Tail','Reverse','Stop','Left','Right'].includes(name);
  const mat=mats[name]=luminous?new T.MeshBasicMaterial({color:'#'+color}):
   new T.MeshPhongMaterial({color:'#'+color,shininess:Math.round(15+85*(1-rough)),specular:0x282e32});
  mat.side=T.DoubleSide;
  if(metal>=.4||name==='Lens'){
   const coat=new T.Vector2(...(name==='Glass'?[.043,.26]:name==='Glacier'?[.098,.51]:name==='Alloy'?[.27,.32]:[.04,.14]));
   mat.customProgramCacheKey=()=> '03-reflect';
   mat.onBeforeCompile=s=>{
    s.uniforms.skyTint=skyTint;s.uniforms.coat={value:coat};s.uniforms.isPaint={value:name==='Glacier'};
    s.fragmentShader='uniform vec3 skyTint;uniform vec2 coat;uniform bool isPaint;\n'+s.fragmentShader.replace('#include <opaque_fragment>',reflection);
   };
  }
 }
 const lamps={};
 for(const {group,name,g} of decode(id)){
  if(group==='Body'){
   const mesh=attach(body,g,mats[name]);mesh.name=name==='Stop'?'brake':name;
   lamps[name]=mesh;
  }else for(const w of car.wheels){
   const mesh=attach(group==='Rim'?w.rotor:w.upright,g,mats[name]);
   mesh.scale.x=Math.sign(w.x);mesh.name=name;
  }
 }
 const foot=texture(192,320,(c,w,h)=>{
  c.translate(w/2,h/2);c.scale(w/2,h/2);
  const gradient=c.createRadialGradient(0,0,.18,0,0,1);
  gradient.addColorStop(0,'#02070af7');gradient.addColorStop(.69,'#040712da');gradient.addColorStop(1,'#10162200');
  c.fillStyle=gradient;c.fillRect(-1,-1,2,2);
 });
 const shade=new T.MeshBasicMaterial({map:foot,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
 attach(root,new T.PlaneGeometry(3.17,6.05).rotateX(-PI/2),shade,.015,.026,.08);
 for(const {upright,x,z} of car.wheels){
  upright.userData.contact=attach(root,new T.PlaneGeometry(.62,.96).rotateX(-PI/2),shade,x,.031,z);
 }
 const tints={sunset:0xf2c79e,night:0x40517c,wetnight:0x3e5671,damp:0xb8d4eb,rain:0x9fb3cc,
  storm:0x8ca2b8,water:0x748da4,studio:0xf3faff},priorTint=new T.Color();
 return function updateLights(c,indicator,weather,paint,transition){
  mats.Glacier.color.setHex(paints[paint??paintIndex(id)][1]);
  skyTint.value.setHex(tints[weather]||0xbfdafa);
  if(transition)skyTint.value.lerp(priorTint.setHex(tints[transition.from]),1-transition.amount);
  const braking=Number.isFinite(c.braking)?c.braking>.01:(c.accel||0)*(c.gear||1)<-.5;
  mats.Tail.color.setHex(braking?0xff4438:0xde1124);
  lamps.Stop.visible=braking;lamps.Reverse.visible=c.gear<0;
  lamps.Left.visible=indicator==='left';lamps.Right.visible=indicator==='right';
  car.wheels.forEach(({upright},i)=>{
   const contact=upright.userData.contact;
   contact.rotation.y=upright.rotation.y;
   contact.position.y=.031+(c.wheelRoad?.[i]||0);
   contact.visible=upright.position.y-radius-contact.position.y<.024;
  });
 };
}

// Colour only the first surface of the ghost. A transparent depth prepass
// runs after the road ribbon and helps avoid double tint through the glazing.
function ghostBody(car){
 const {id,radius}=car.spec;
 // Both passes receive identical depth bias so that nearly coincident paint
 // on the reference car and live car does not resolve to a dotted pattern.
 const bias={polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-3};
 const depth=new T.MeshBasicMaterial({...bias,colorWrite:false,depthWrite:true,transparent:true});
 const material=(color,opacity)=>{
  const m=new T.MeshBasicMaterial({...bias,color,transparent:true,opacity,depthFunc:T.EqualDepth,depthWrite:false});
  m.userData.strength=opacity;return m;
 };
 const amber=material(0xffa932,.48),glass=material(0xffde74,.32),mark=material(0xffe192,.84);
 const tyre=material(0x875728,.59);
 function add(parent,g,m,x=0,y=0,z=0,w=1,h=1,d=1){
  for(const paint of [depth,m]){
   const obj=attach(parent,g,paint,x,y,z);
   obj.renderOrder=paint===depth?40:41;obj.scale.set(w,h,d);
  }
 }
 for(const {group,name,g} of decode(id))if(group==='Body'&&['Glacier','Glass','Obsidian','Tail','Carbon'].includes(name))
  add(car.body,g,name==='Glass'?glass:name==='Tail'?mark:amber);
 const wheel=circle(radius,.236);
 for(const {upright} of car.wheels)add(upright,wheel,tyre);
 return opacity=>{for(const m of [amber,glass,mark,tyre])m.opacity=m.userData.strength*opacity};
}

function pair(scene,spec){
 const car=rig(scene,spec),lights=buildBody(car);
 const ghost=rig(scene,spec),fade=ghostBody(ghost);
 car.root.name='ego';ghost.root.name='ghost';
 ghost.root.visible=false;
 function hide(){
  car.root.visible=false;ghost.root.visible=false;
 }
 function draw(trip,dt,camera,firstPerson,transition){
  const c=trip.car,g=trip.ghost;
  const signal=trip.laneMove||(trip.next&&trip.next.s-trip.s<43&&trip.next.action);
  car.update(c,dt);car.root.visible=!firstPerson;
  lights(c,trip.time%1<.5?signal:null,trip.weather,trip.paint,transition);
  ghost.root.visible=false;
  if(!g||!Number.isFinite(g.x)||!Number.isFinite(g.yaw)||!Number.isFinite(g.z))return;
  ghost.update(g,dt);
  const distance=ghost.root.position.distanceTo(camera.position);
  const spacing=ghost.root.position.distanceTo(car.root.position);
  const alpha=clip((distance-2.35)/1.7,0,1)*clip((spacing-.07)/.77,0,1);
  if(alpha<.015)return;
  fade(alpha);ghost.root.visible=true;
 }
 return {hide,draw,base:car.root,ghost:ghost.root};
}

// Keep only the active pair in the scene. A garage preview has its own
// model id, independent of the current trip and suspension integrator.
export function createVehicle(scene,initial=chassisSpec.id){
 const cache=new Map();
 let current,id;
 function select(next){
  if(next===id)return;
  if(current)scene.remove(current.base,current.ghost);
  id=next;current=cache.get(id);
  if(!current){current=pair(scene,vehicleSpecs[id]);cache.set(id,current)}
  else scene.add(current.base,current.ghost);
 }
 select(initial);
 return {hide:()=>current.hide(),get base(){return current.base},
  draw(trip,dt,camera,firstPerson,transition){
   select(trip.modelId??trip.car.modelId??chassisSpec.id);
   current.draw(trip,dt,camera,firstPerson,transition);
  }};
}

