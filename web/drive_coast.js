import {lanePlan,offset} from './drive_guidance.js';
import {resetDynamics} from './drive_dynamics.js';

// These are starting poses on existing routes. From the moment of launch
// the planner, live traffic, pedal takeover and vehicle dynamics are unchanged.
export const coastRoutes=[
 {id:'cove',journey:'highway',name:'雨穿隧道',chapter:'雨中穿越 · 隧道混响',
  weather:'rain',view:'cabin',speed:17,at:r=>r.portals[0][0]-57,
  label:'雨天  /  座舱',hint:'听雨点敲打车顶。驶入隧道，雨声退去，两侧的回声靠近。'},
 {id:'span',journey:'bridge',name:'落日跨海',chapter:'望海大桥 · 开窗听风',
  weather:'sunset',view:'cabin',speed:28,at:r=>r.bridge-393,
  label:'落日  /  座舱',hint:'前后轮先后压过伸缩缝。按 G 降下车窗，听桥上的风。'},
 {id:'ridge',journey:'loop',name:'松岚山道',chapter:'松岚山道 · 岩壁反射',
  weather:'sunset',view:'chase',speed:13,at:()=>3440,
  label:'落日  /  跟随',hint:'沿左侧山壁驶向垭口。越过山脊，反射声逐渐移到右边。'}
];
export function cueDrive(trip,route){
 const road=trip.net.express,s=route.at(road),r=offset(road,s,1,lanePlan(road,1));
 const p=road.at(s,r),c=trip.car;
 Object.assign(c,{x:p.x,y:p.y,z:p.z,yaw:p.yaw,grade:p.grade,roadS:s,roadR:r,dir:1,v:route.speed});
 resetDynamics(c);
 trip.weather=route.weather;trip.wet=route.weather==='rain';
 trip.navigate(trip.goal);
 trip.events.length=0;trip.log('山海声场 · '+route.name);
 return trip;
}

// Static chapter thumbnails from 28 RMS bins of the corresponding demo cut.
const covers=[
 [6,5.7,5.6,5.8,5.8,6.1,7,8.1,8,7.9,10.5,11.3,11.1,10.9,10.7,11,11.5,11.7,10.8,10.7,8.3,8.1,8.2,7.8,8,7.9,7.9,7],
 [7.5,10.6,10.2,8.8,9.4,9.7,8.1,10.5,7.2,7.3,7.5,7.4,9.9,9.3,10.5,13.8,13.5,14.3,13.7,13.1,12.7,13.7,15.8,15.5,15.1,14.2,13.3,11.7],
 [4.4,6.6,7.4,7.4,7.2,7.5,7.8,7.8,9.2,10.1,9.5,9.6,9.7,9.7,10.3,10.1,9.6,9.6,9.5,9.5,9.6,10.3,9.7,10.2,9.4,9.4,9.8,8.8]
];
export function listeningRoom(start){
 const $=id=>document.getElementById(id),dialog=$('coast');
 const photos=[],buttons=[];
 let choice=0;
 function select(i){
  choice=i;
  const route=coastRoutes[i];
  $('csTag').textContent='0'+(i+1)+'　/　'+route.label+'　·　'+Math.round(route.speed*3.6)+' km/h';
  $('coastTitle').textContent=route.name;
  $('csHint').textContent=route.hint;
  photos.forEach((el,j)=>el.classList.toggle('isOn',i===j));
  buttons.forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)));
 }
 function build(){
  coastRoutes.forEach(({id,name,label},i)=>{
   const photo=new Image(),btn=document.createElement('button');
   photo.alt='';photo.src=window.roadLabCovers?.[id]||'/trips/'+id+'.jpg';
   photos.push(photo);$('csPhotos').append(photo);
   btn.dataset.stop=id;btn.className='csStop';btn.onclick=()=>select(i);
   const path=covers[i].map((v,n)=>'M'+(n*4+2)+' '+(18-v)+'v'+(v*2)).join(' ');
   btn.innerHTML='<span><i>0'+(i+1)+'</i><b>'+name+'</b></span><small>'+label+
    '</small><svg aria-hidden="true" viewBox="0 0 112 36"><path stroke="currentColor" stroke-width="2" d="'+path+'"/></svg>';
   buttons.push(btn);$('csList').append(btn);
  });
 }
 const open=()=>{
  if(dialog.open)return;
  if(!photos.length)build();
  select(choice);
  $('csVolume').value=$('soundVolume').value;
  $('csLevel').textContent=$('csVolume').value+'%';
  $('csProblem').hidden=true;
  dialog.showModal();
 };
 $('csVolume').oninput=()=>{
  $('csLevel').textContent=$('csVolume').value+'%';
  $('soundVolume').value=$('csVolume').value;$('soundVolume').oninput();
 };
 $('closeCoast').onclick=()=>dialog.close();
 $('playCoast').onclick=async()=>{
  $('playCoast').disabled=true;
  try{
   await start(coastRoutes[choice]);
  }catch{
   $('csProblem').hidden=false;$('csProblem').textContent='声音启动失败，请重新点击出发。';
  }finally{$('playCoast').disabled=false}
 };
 $('roadStudio').onclick=()=>{$('options').close();open()};
 $('audition').onclick=()=>{$('journeys').close();open()};
 $('acousticHud').onclick=open;
 return open;
}

