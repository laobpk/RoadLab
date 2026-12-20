// RoadLab rain presets. Speeds are scenario parameters in km/h, not
// measurements, legal limits, or a conversion from rain rate to grip.
import {coastDecel} from './drive_dynamics.js';
const filmKey='roadlab.03.mc6.film';
let selected=35;
try{if(globalThis.window?.localStorage?.getItem(filmKey)==='30')selected=30}catch{}
export const filmPercent=()=>selected;
export function setFilmPercent(percent){
 if(percent!==30&&percent!==35)throw new RangeError('MC6 film must be 30 or 35');
 selected=percent;
 try{globalThis.window?.localStorage?.setItem(filmKey,String(percent))}catch{}
}

const levels={
 damp:    {label:'雨后湿路',kmh:120,headway:2.0,accel:2.1,corner:1,rain:0},
 rain:    {label:'持续降雨',kmh:110,headway:2.3,accel:1.8,corner:.97,rain:.78},
 wetnight:{label:'雨夜',kmh:100,headway:2.6,accel:1.6,corner:.92,rain:.85},
 storm:   {label:'大雨',kmh:100,headway:2.7,accel:1.4,corner:.90,rain:1.1,hold:true},
 water:   {label:'路面积水',kmh:80,headway:3.2,accel:1.1,corner:.81,rain:1.3,hold:true}
};
export const isWetWeather=name=>Object.hasOwn(levels,name);
export const weatherKmh=name=>levels[name]?.kmh??120;

// Distance along the S7 centreline. Only the next transition inside the
// simulated observation range is exposed to the controller. The car does
// not see a future improvement as permission to accelerate early.
export const rainStart=2150;
export const rainDistance=1700;
export const rainZones=[
 {at:0,name:'damp'},{at:285,name:'rain'},{at:560,name:'storm'},
 {at:890,name:'water'},{at:1180,name:'rain'},{at:1460,name:'damp'}
];
export function selectWeather(trip,name){
 trip.rainCourse=name==='squall';
 trip.weatherEnabled=true;
 trip.weather=trip.rainCourse?rainZones[0].name:name;
 trip.wet=isWetWeather(trip.weather);
}

const {min,max,sqrt}=Math;
function course(trip){
 const c=trip.car;
 if(!trip.rainCourse||c.roadS==null)return null;
 const x=c.roadS-trip.net.express.entry-rainStart;
 let index=0;
 while(index+1<rainZones.length&&x>=rainZones[index+1].at)index++;
 const next=rainZones[index+(c.dir<0?-1:1)];
 const distance=next?Math.abs((c.dir<0?rainZones[index]:next).at-x):Infinity;
 trip.weather=rainZones[index].name;
 return {index,x,next:next?.name,distance};
}

// Free-drive weather is opt-in. Scripted trials use their original wet
// flag and fixed low-grip control for repeatability.
export function weatherProfile(trip,dt,base,limit){
 if(!trip.weatherEnabled)return base;
 const route=course(trip),name=trip.weather,old=trip.conditions;
 trip.wet=isWetWeather(name);
 if(!trip.wet){
  trip.conditions=null;
  return base;
 }
 const level=levels[name],v=max(0,trip.car.v);
 const observed=route?.distance<=190?levels[route.next]:null;
 const worse=observed&&observed.kmh<level.kmh;
 // Keep speed and follow-distance policies separate from the tyre model.
 // The same wet asphalt can see very different levels of visibility.
 const ceiling=limit*level.kmh/120;
 let goal=ceiling,release=false,assist=0,liftAt=null;
 if(worse){
  const next=limit*observed.kmh/120,room=max(0,route.distance-v*.55-6);
  // Keep the original deadline as a hard ceiling. Start lifting earlier
  // when drag alone can reach the next target inside the visible corridor.
  goal=min(goal,sqrt(next**2+2*1.05*room));
  const drag=coastDecel(trip.car,(v+next)*.5);
  const needed=(v*v-next*next)/(2*max(8,route.distance-.35*v-5));
  const continuing=old?.route?.index===route.index&&old.liftAt!=null;
  if(continuing||needed>0&&needed>=.94*drag){
   liftAt=continuing?old.liftAt:trip.time;
   release=v>next+.035;
   goal=min(goal,max(next,v));
   if(v<=next+.035)goal=next;
   // Give the drivetrain a short head start. On a short approach or a
   // descent, supplement it by the remaining deceleration, never by a
   // fixed brake percentage. Other controls can always demand more.
   if(release&&needed>drag+.025){
    const blend=min(1,max(0,(trip.time-liftAt-.35)/.65));
    assist=max(0,drag+(needed-drag)*blend);
   }
  }
 }
 // Bound only the weather request. A new posted limit, turn, cut-in or
 // emergency stop is still considered immediately by the normal planner.
 // Preview already applied the new sign with the current weather ratio.
 // Carry that ratio across the sign, not the previous absolute speed.
 const prior=old?old.pace*limit/old.limit:min(limit,v);
 let holdUntil=old?.holdUntil??0;
 if(old&&level.kmh>old.kmh)holdUntil=trip.time+2;
 if(goal<prior)holdUntil=0;
 const pace=goal<prior?max(goal,prior-1.45*dt):
  !old?goal:min(goal,prior+(trip.time<holdUntil?0:.85*dt));
 const gapTarget=max(base.headway,worse?observed.headway:level.headway);
 const headway=old?max(base.headway,min(old.headway+.10*dt,max(old.headway-.12*dt,gapTarget))):
  route||v<1?gapTarget:min(gapTarget,base.headway+.1*dt);
 const hold=!!(level.hold||worse&&observed.hold);
 const film=trip.car.modelId==='2025'&&name!=='water'?filmPercent():0;
 const cruise=min(base.cruise,1,pace/limit);
 const preview=!!worse&&(goal<ceiling||release);
 const reason=preview?'前方'+observed.label:pace<goal-.05?'雨势减弱':level.label;
 trip.conditions={name,label:level.label,kmh:level.kmh,levelRain:level.rain,limit,ceiling,pace,goal,
  cruise:limit*cruise,headway,holdUntil,hold,reason,film,route,preview,upcoming:observed?.label,
  release,assist,liftAt};
 if(name!==old?.name)trip.log('路况 · '+level.label);
 return {...base,cruise,headway,accel:min(base.accel,level.accel),corner:min(base.corner,level.corner)};
}
