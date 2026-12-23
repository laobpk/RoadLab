import * as T from '../three.js';
import {createVehicle,driverEye} from '../drive_vehicle.js';
import {createCockpit} from '../drive_cockpit.js';
import {sample,LENGTH} from './track.js';
import {createCircuit} from './circuit.js';
import {sky} from './materials.js';

const {min,max,sin,cos}=Math;
function world(car){
 const p=sample(car.s,car.offset),yaw=p.yaw+car.angle;
 return {...car.dynamics,modelId:'2025',x:p.x,y:p.y+.018,z:p.z,yaw,
  v:car.speed,grade:p.grade*cos(car.angle),steer:car.steer*.62,
  gear:1,driveGear:car.gear,braking:car.brake};
}
const parked={s:150,offset:1,speed:0,steer:0,angle:.54,brake:0,gear:1};
const cockpitTarget={places:[{node:1,name:'北环 · T13'}]};

export function createRaceView(canvas){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
 const camera=new T.PerspectiveCamera(60,1,.075,1500),scene=new T.Scene();
 scene.fog=new T.FogExp2(0xc2d1d7,.0033);
 const dome=sky(scene),setup=createCircuit(scene),vehicle=createVehicle(scene,'2025');
 const sun=new T.DirectionalLight(0xffedd6,2.18),rim=new T.DirectionalLight(0xd7eeff,1.07);
 sun.position.set(-3,6,-4);rim.position.set(1,2,4);
 scene.add(sun,rim,new T.HemisphereLight(0xe0edff,0xa69d98,1.84));
 let yaw=null,cockpit,width=0,height=0,scale=0;
 const eye=new T.Vector3();
 function resize(quality){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(width===w&&height===h&&quality===scale)return;
  width=w;height=h;scale=quality;
  renderer.setPixelRatio(min(1.5,devicePixelRatio)*quality);
  renderer.setSize(w,h,false);camera.aspect=w/h;
 }
 function render({mode='menu',quality=1,paint=6,car=parked,ghost=null,time=0,dt=0}={}){
  const menu=mode==='menu',first=mode==='cockpit';
  if(menu)car=parked;
  resize(quality);
  setup(car.s);
  const c=world(car);
  const trip={modelId:'2025',car:c,paint,time,weather:'day',s:car.s,goal:1,
   remaining:LENGTH-sample(car.s).s,action:sample(car.s).name,net:cockpitTarget,
   ghost:ghost?world(ghost):null};
  camera.clearViewOffset();
  if(menu){
   const vertical=width<740&&height>width;
   const radius=vertical?max(6,4/camera.aspect):max(5.8,min(14,14.6/camera.aspect));
   camera.fov=vertical?60:29;
   const f=radius*.784,r=-radius*.621;
   camera.position.set(c.x+f*sin(c.yaw)+r*cos(c.yaw),c.y+1.23+f*c.grade,
                       c.z-f*cos(c.yaw)+r*sin(c.yaw));
   camera.lookAt(c.x,c.y+.76,c.z);
   camera.setViewOffset(width,height,-width*(vertical?.052:.185),-height*(vertical?.084:.035),width,height);
   yaw=null;
  }else{
   const behind=mode==='chase',dist=behind?7.25:mode==='hood'?-.61:0;
   camera.fov=behind?53+min(6,car.speed/10):66;
   if(yaw===null||!behind||!dt)yaw=c.yaw;
   const delta=c.yaw-yaw;
   yaw+=Math.atan2(sin(delta),cos(delta))*(1-Math.exp(-dt*12));
   const dx=sin(yaw),dz=-cos(yaw);
   if(first)driverEye(c,eye);
   else eye.set(c.x-dist*dx,c.y+(behind?2.97:1.23)-c.grade*dist,c.z-dist*dz);
   // Avoid tracking the steep slope of a single bump with the camera.
   const ahead=sample(car.s+11);
   camera.position.copy(eye);
   camera.lookAt(eye.x+dx*15,eye.y+(ahead.y-c.y)*1.36-(behind?3.52:1.05),eye.z+dz*15);
  }
  camera.updateProjectionMatrix();dome.position.copy(camera.position);
  vehicle.draw(trip,dt,camera,first||mode==='hood');renderer.render(scene,camera);
  if(first){cockpit??=createCockpit(renderer);cockpit.draw(trip)}
 }
 return {render,reset(){yaw=null}};
}
