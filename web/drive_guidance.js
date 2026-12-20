// Directions are relative to travel, while roadS always grows from North Hill to White Sail.
import {clamp,wrap} from './drive_net.js';
import {rainStart} from './drive_weather.js';
import {coastDecel} from './drive_dynamics.js';

export const expeditions={
 mountain:{title:'松岚山道',start:60,goal:31,dir:1,detail:'连续回头弯 · 登顶云顶垭口'},
 highway:{title:'S7 环湾高速',start:'entry',goal:34,dir:1,detail:'匝道汇入 · 途经望海大桥'},
 squall:{title:'高速阵雨',start:'rain',goal:34,dir:1,detail:'雨后湿路 · 大雨 · 积水 · 雨势减弱'},
 loop:{title:'山海全程',start:60,goal:5,dir:1,detail:'山路上行 · 高速回城'},
 bridge:{title:'望海大桥',start:'bridge',goal:34,dir:1,detail:'跨海大桥 · 驶出高速'},
 reverse:{title:'反向穿越',start:'end',goal:0,dir:-1,detail:'沿海出发 · 盘山下行'},
 sight:{title:'星港斑马线',goal:15,detail:'货车遮挡 · 路口视野'},
 turn:{title:'白帆湾左转',goal:33,detail:'北屿路 · 滨海连接线'},
 city:{title:'湾岸市区',goal:23,detail:'信号路口 · 东港码头'}
};
export function departure(net,key){
 const road=net.express,mode=expeditions[key];
 if(key==='sight')return net.on(13,14,30,1.8);
 if(key==='turn')return net.on(4,5,net.length(4,5)-55,1.8);
 if(!mode?.dir)return null;
 if(key==='squall'){
  const roadS=road.entry+rainStart,roadR=6.1,{x,y,z,yaw,grade}=road.at(roadS,roadR);
  return {x,y,z,yaw,grade,roadS,roadR,dir:1,v:120/3.6};
 }
 const s=mode.start==='entry'?road.entry-380:mode.start==='end'?road.length-60:
  mode.start==='bridge'?road.bridge-690:mode.start;
 const dir=mode.dir,r=offset(road,s,dir,lanePlan(road,dir))*dir,p=road.at(s,r);
 return {x:p.x,y:p.y,z:p.z,yaw:wrap(p.yaw+(dir<0?Math.PI:0)),grade:p.grade*dir,roadS:s,roadR:r,dir};
}
const blend=(a,b,s,start,end)=>{
 const t=clamp((s-start)/(end-start),0,1);
 return a+(b-a)*t*t*t*(10+t*(-15+6*t));
};
export function lanePlan(road,dir){
 const e=dir>0?road.entry:-road.exit,f=dir>0?road.exit:-road.entry;
 return [
  {start:e+40,end:e+150,from:9.75,to:6.1,kind:'匝道汇入'},
  {start:e+430,end:e+565,from:6.1,to:2.45,kind:'进入内道'},
  {start:f-620,end:f-485,from:2.45,to:6.1,kind:'准备驶出'},
  {start:f-150,end:f-40,from:6.1,to:9.75,kind:'驶入匝道'}
 ];
}
export function offset(road,u,dir,changes){
 const s=u*dir,e=dir>0?road.entry:-road.exit,f=dir>0?road.exit:-road.entry;
 if(s<e)return blend(1.85,6.1,s,e-240,e-90)+blend(0,3.65,s,e-150,e-40);
 if(s>f)return blend(9.75,6.1,s,f+40,f+150)+blend(0,-4.25,s,f+90,f+240);
 for(const ch of changes)if(s<ch.end)return blend(ch.from,ch.to,s,ch.start,ch.end);
 return 9.75;
}
export function roadLimit(road,u){
 const d=Math.min(u-road.entry,road.exit-u);
 return d< -225?60/3.6:d<100?75/3.6:d<235?95/3.6:120/3.6;
}
// Pre-compute local curvature from the actual driven line, including lane transitions.
export function annotate(route,road){
 const ps=route.points;
 for(let i=0;i<ps.length;i++){
  const p=ps[i];
  if(p.roadS==null)continue;
  const a=ps[Math.max(0,i-5)],b=ps[Math.min(ps.length-1,i+5)];
  p.curve=wrap(b.yaw-a.yaw)/Math.max(1,b.s-a.s);
  p.limit=roadLimit(road,p.roadS);
 }
}
export function preview(trip,nav,v,profile,slow){
 const route=trip.route,p=nav.point;
 const lateral=2.36*profile.corner**2*(trip.wet?.73:1);
 const brake=Math.min(profile.brake*.64,trip.wet?1.65:2.55);
 // A short stretch between a motorway curve and a lower speed sign
 // doesn't warrant another burst of acceleration. Do not interfere with
 // the dedicated passing planner, city turns or low-speed manoeuvres.
 const approach=(trip.conditions||trip.evidenceMode)&&p.limit>=90/3.6&&trip.passing?.phase==='idle';
 const coast=approach&&v>22&&!trip.laneMove;
 const drag=coast?Math.max(.05,coastDecel(trip.car)):0;
 let lift=false;
 // Anticipate the tightest curve and posted limit inside the braking horizon.
 const end=Math.min(route.points.length,nav.index+Math.max(120,Math.ceil(v*v/(2*brake)+65)));
 for(let j=nav.index;j<end;j+=5){
  const q=route.points[j];
  if(q.roadS==null)break;
  // A lane transfer adds brief lateral acceleration to the bend. Keep
  // the normal limit on the bend itself, plus a separate combined limit.
  const curvature=Math.abs(q.curve);
  let curve=Math.sqrt(lateral/Math.max(.00001,q.passCurve??curvature));
  if(q.passCurve!=null){
   const combined=(trip.wet?2.7:3.2)*profile.corner**2;
   curve=Math.min(curve,Math.sqrt(combined/Math.max(.00001,curvature)));
  }
  const ceiling=Math.min(curve,q.limit*Math.min(1,profile.cruise));
  const d=Math.max(0,q.s-nav.s-v*.57-3);
  // A small speed adjustment before a real motorway bend can be made
  // by easing the accelerator earlier. Keep the full braking envelope
  // for larger corrections, posted limits, off-ramps and urgent traffic.
  const ease=trip.passing?.proactive&&['passing','signalRight','right'].includes(trip.passing.phase)&&
   curve<q.limit&&q.limit-curve<1.25&&v-curve<1.25;
  const reason=curve<q.limit?(d>1?'弯前减速':'弯道控速'):'提前降速';
  const upcoming=approach&&(q.limit<p.limit||curve<q.limit);
  // The sampled route advances in strides. Keep a short release margin
  // to prevent a limit just at the horizon toggling the pedal each step.
  if(coast&&upcoming&&d<=v*(trip.roadLift?5.4:5)&&d>1&&ceiling<p.limit*profile.cruise-.1){
   slow(Math.max(ceiling,v),reason);
   if(v>ceiling+.15&&v*v-ceiling*ceiling>(trip.roadLift?1.5:1.8)*drag*d)lift=true;
  }
  const safe=Math.sqrt(ceiling**2+2*Math.min(brake,ease?.36:upcoming?1.1:brake)*d);
  slow(safe,reason);
 }
 if(p.limit)slow(p.limit,'道路限速');
 return lift;
}

