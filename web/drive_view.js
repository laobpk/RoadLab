import * as T from './three.js';
import {createVehicle,driverEye} from './drive_vehicle.js';
import {makeWorld} from './drive_world.js';
import {makeTraffic} from './drive_traffic.js';
import {createCockpit} from './drive_cockpit.js';
import {shift,wrap} from './drive_net.js';

function guidance(scene){
 const geometry=new T.BufferGeometry(),arr=new Float32Array(6*121),indices=[];
 for(let i=0;i<240;i+=2)indices.push(i,i+1,i+2,i+1,i+3,i+2);
 const position=new T.BufferAttribute(arr,3);
 geometry.setAttribute('position',position);geometry.setIndex(indices);
 const track=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x2be7e6,side:T.DoubleSide,transparent:true,opacity:.36,depthWrite:false}));
 track.frustumCulled=false;scene.add(track);
 const chevron=new T.Shape();
 chevron.moveTo(-.66,0);chevron.lineTo(0,.8);chevron.lineTo(.66,0);chevron.lineTo(.66,-.33);chevron.lineTo(0,.31);chevron.lineTo(-.66,-.33);chevron.closePath();
 const shape=new T.ShapeGeometry(chevron);shape.rotateX(-Math.PI/2);
 const arrows=Array.from({length:12},()=>{const m=new T.Mesh(shape,new T.MeshBasicMaterial({color:0x80fff7,side:T.DoubleSide,depthWrite:false}));scene.add(m);return m});
 return function paint(trip,visible){
  track.visible=visible&&!trip.arrived;
  if(!track.visible){for(const arrow of arrows)arrow.visible=false;return}
  const begin=Math.max(0,trip.s+2.6),end=Math.min(trip.route.total,begin+105);
  if(track.visible){
   let n=0;
   for(;n<=120&&begin+n<=end;n++){
    const p=trip.route.at(begin+n);
    for(let i=0;i<2;i++){const a=shift(p,0,i?.61:-.61);position.setXYZ(n*2+i,a.x,(p.y||0)+.098,a.z)}
   }
   geometry.setDrawRange(0,Math.max(0,n-1)*6);position.needsUpdate=true;
  }
  arrows.forEach((m,i)=>{
   const d=(Math.floor(begin/8)+i+1)*8;
   m.visible=track.visible&&d<end;
   if(m.visible){
    const p=trip.route.at(d),q=trip.route.at(d+1);
    m.position.set(p.x,(p.y||0)+.112,p.z);
    m.rotation.set(Math.atan((q.y||0)-(p.y||0)),-p.yaw,0,'YXZ');
   }
  });
 };
}
export function createView(canvas,net){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
 const scene=new T.Scene(),world=makeWorld(scene,net),traffic=makeTraffic(scene,net);
 const vehicle=createVehicle(scene),ribbon=guidance(scene),cam=new T.PerspectiveCamera(59,1,.14,2600);
 const sensor=new T.PerspectiveCamera(58,16/9,.14,2600);
 const target=new T.WebGLRenderTarget(640,360,{colorSpace:T.SRGBColorSpace,samples:2});
 const cpu=document.createElement('canvas');cpu.width=640;cpu.height=360;
 const ctx=cpu.getContext('2d'),pixels=new Uint8Array(640*360*4),image=ctx.createImageData(640,360);
 let view='chase',yaw=null,quality=1,cockpit;
 function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  renderer.setPixelRatio(Math.min(1.45,devicePixelRatio)*quality);
  renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();
 }
 // Keep the raw perception camera fixed to its original optical calibration.
 // It does not inherit player head motion, adaptive FOV, or chassis rotation.
 function positionSensor(c){
  const y=c.y||0,slope=c.grade||0,from=shift(c,.6,-.26),focus=shift(c,36,0);
  sensor.position.set(from.x,y+1.33+.6*slope,from.z);
  sensor.lookAt(focus.x,y+.65+36*slope,focus.z);
 }
 function position(c,front){
  const road=net.express,roll=c.roll||0,pitch=c.pitch||0,heave=c.heave||0;
  const tunnel=road&&c.roadS!=null&&Math.min(Math.abs(c.roadS-road.entry+50),Math.abs(c.roadS-road.exit-50))<68;
  const top=view==='air'&&!tunnel,fast=Math.min(1,Math.max(0,(Math.abs(c.v)-10)/25));
  const y=c.y||0,slope=c.grade||0;
  const fov=front||top?59:55+fast*6;
  if(cam.fov!==fov){cam.fov=fov;cam.updateProjectionMatrix()}
  if(front){
   const response=c.wheelHeight||c.wheelRoad;
   const bump=response?((response[0]||0)+(response[1]||0))*.047:0;
   driverEye(c,cam.position);
   cam.position.y+=bump;
   const focus=shift(c,36,Math.max(-.42,Math.min(.42,(c.yawRate||0)*.51)));
   // The driver partially stabilises their gaze relative to the road horizon.
   cam.lookAt(focus.x,cam.position.y-.68+35.4*slope+pitch*14,focus.z);
   cam.rotateZ(roll*.57);
   return;
  }
  const distance=top?15:7.12+.63*fast;
  const ahead=top?7:8.4;
  const from=shift({...c,yaw},-distance,top?0:-1.08-(c.lateral||0)*.058);
  const focus=shift({...c,yaw},ahead,top?0:(c.yawRate||0)*.68);
  cam.position.set(from.x,y+(top?23:2.56+fast*.19-distance*slope+heave*.26),from.z);
  cam.lookAt(focus.x,y+(top?0:.058+ahead*slope+pitch*.44),focus.z);
  if(!top)cam.rotateZ(roll*.12);
 }
 function draw(trip,dt,capture=false,showRoute=true){
  const c=trip.car;
  yaw=yaw==null||dt===0?c.yaw:yaw+wrap(c.yaw-yaw)*Math.min(1,8*dt);
  traffic.render(trip.time);
  let frame;
  if(capture){
   vehicle.hide();ribbon(trip,false);positionSensor(c);
   world.update(0,trip.time,c,sensor,traffic.actors);renderer.setRenderTarget(target);
   renderer.render(scene,sensor);renderer.readRenderTargetPixels(target,0,0,640,360,pixels);
   for(let j=0;j<360;j++)image.data.set(pixels.subarray(j*2560,(j+1)*2560),2560*(359-j));
   ctx.putImageData(image,0,0);renderer.setRenderTarget(null);
   frame=cpu;
  }
  const front=view==='driver'||view==='cabin';
  position(c,front);
  const transition=world.update(dt,trip.time,c,cam,traffic.actors);
  vehicle.draw(trip,dt,cam,front,transition);ribbon(trip,showRoute);renderer.render(scene,cam);
  if(view==='cabin'){cockpit??=createCockpit(renderer);cockpit.draw(trip,transition)}
  return frame;
 }
 resize();
 // The lab replays snapshots through the same city, materials and vehicle.
 // Reuse the WebGL context. A paused main trip owns neither a second world
 // nor an extra copy of the live traffic simulation.
 const reviewCam=new T.PerspectiveCamera(46,1,.12,1800);
 function blindPreview(canvas2d,{trip,actors},angle){
  const c=trip.car,truck=actors[0],camera=reviewCam;
  const w=canvas2d.clientWidth,h=canvas2d.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(1.5,devicePixelRatio),W=Math.round(w*dpr),H=Math.round(h*dpr);
  if(canvas2d.width!==W||canvas2d.height!==H){canvas2d.width=W;canvas2d.height=H}
  camera.aspect=w/h;
  const street=angle==='street',eye=angle==='eye';
  camera.fov=eye?58:street?42:47;
  if(eye){
   const p=shift(c,.6,-.26),at=shift(c,36);
   camera.position.set(p.x,1.33,p.z);camera.lookAt(at.x,.65,at.z);
  }else{
   const from=street?shift(c,-6.75,-4.9):shift(truck,1.8,-10.6);
   const at=street?shift(c,6.6,.65):shift(truck,.15,-1.2);
   camera.position.set(from.x,street?3.35:13,from.z);
   camera.lookAt(at.x,street?.93:0,at.z);
  }
  camera.updateProjectionMatrix();
  traffic.setEncounter(()=>actors,actors,c);
  try{
   traffic.render(trip.time);ribbon(trip,false);vehicle.draw(trip,0,camera,eye);
   world.setMood(trip.weather);world.update(0,trip.time,c,camera,actors);renderer.render(scene,camera);
   canvas2d.getContext('2d').drawImage(canvas,0,0,W,H);
  }finally{traffic.setEncounter(null)}
 }
 return {draw,blindPreview,traffic,resize,weather:world.setMood,camera:name=>{view=name;yaw=null},
  quality:q=>{quality=q;resize()}};
}
