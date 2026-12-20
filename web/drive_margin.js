// Controlled experiment. Only what the planner knows changes. Neither the
// service description nor the driver's confidence changes physical tyre grip.
import {brakeReference,coastDecel} from './drive_dynamics.js';
import {isWetWeather,weatherKmh} from './drive_weather.js';

const {min,max,sqrt}=Math;
const cameraLoss=.37;
const reserve=6;
const dryCredit=min(6.2,.55*(brakeReference.kmh/3.6)**2/(2*brakeReference.distance));
export const marginDefaults=Object.freeze({basis:'unknown',familiar:true,sight:135,demand:120,weather:'day',visual:false});
export const marginLabels={reference:'干地参考',label:'仅知胎型',unknown:'轮胎未知'};
export const rainDemo={...marginDefaults,basis:'reference',weather:'squall',sight:205,visual:true};

// Relative cues can only reduce the available planning budget. They never
// measure range in metres, or qualify a road as dry. Rejected frames have
// the same cost as the worst observation, including when the feed stops.
export function observeFront(trip,frame){
 const {quality,visibility,water}=frame;
 const valid=!!frame.valid&&[quality,visibility,water].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
 const severity=valid?max(1-quality,1-visibility,water):1;
 const prev=trip.eye;
 const dt=trip.time-(prev?.time??trip.time);
 const filtered=prev&&dt>=0&&dt<=.9?
  prev.severity+(severity-prev.severity)*(1-Math.exp(-dt/(severity>prev.severity?.55:2.6))):severity;
 trip.eye={time:trip.time,valid,quality:valid?quality:0,visibility:valid?visibility:0,
  water:valid?water:0,severity:valid?filtered:1};
}

// SI units internally except demand (km/h). The delay, braking allowance and
// reserve are hypotheses, not measurements of the driver or an unknown car.
export function marginPlan(config,weather=config.weather,model='2025',eye=null){
 const basis=model==='2025'&&Object.hasOwn(marginLabels,config.basis)?config.basis:'unknown';
 const wet=isWetWeather(weather);
 const decel=weather==='water'?3.25:wet?4:basis==='reference'?dryCredit:4.6;
 const extra=(basis==='unknown'?.30:0)+(config.familiar?0:.35);
 const severity=eye?.severity??0;
 const delay=1.1+extra+.45*severity;
 const available=config.sight*(1-.32*severity);
 const demand=config.demand/3.6;
 const response=demand*delay,braking=demand*demand/(2*decel);
 const surplus=available-response-braking-reserve;
 const a=decel*delay;
 const sightSpeed=sqrt(a*a+2*decel*max(0,available-reserve))-a;
 const pace=weatherKmh(weather)/3.6;
 const cap=min(demand,pace,sightSpeed,120/3.6*(1-cameraLoss*severity));
 const reason=eye&&!eye.valid?'前视不可用':severity>.25&&cap<min(demand,pace)?
  (eye.water>.55?'疑似积水':'前视受限'):cap===sightSpeed?'视距预算':cap===pace&&wet?'雨天限速':'期望巡航';
 return {basis,decel,delay,extra,response,braking,reserve,available,surplus,cap,reason,
  hold:severity>.6||surplus<0,eye};
}

export function marginProfile(trip,dt,profile,limit){
 const config=trip.evidenceMode;
 if(!config){trip.margin=null;return profile}
 const old=trip.margin,age=trip.time-trip.eye?.time;
 const eye=!config.visual?null:age>=0&&age<=.9?trip.eye:
  {valid:false,quality:0,visibility:0,water:0,severity:1};
 const plan=marginPlan(config,trip.weather,trip.car.modelId,eye);
 // In very strong spray/reflections, avoid chasing each bright patch
 // with the pedals. Hold the most cautious camera cap until recovery.
 const saturated=!!(eye?.valid&&eye.severity>=(old?.saturated ? .82 : .90)&&
  (old?.saturated||eye.water>.55));
 if(saturated){
  plan.cap=min(plan.cap,120/3.6*(1-cameraLoss));
  plan.reason='疑似积水';
 }
 const prior=old?.pace??min(limit,max(0,trip.car.v));
 // Rate limit only this additional request. Existing weather previews,
 // speed signs, following, steering and emergency limits retain priority.
 const v=trip.car.v,difference=v-plan.cap;
 // With no hard deadline, an open-road cruise correction can follow the
 // vehicle's real lift-off trajectory. Don't relax a lost feed, short sight,
 // a large correction, a steep descent or the underlying weather profile.
 const comfortable=config.sight>=110&&(!eye||eye.valid)&&difference>.035&&v>15&&v<=limit+.05;
 const release=comfortable&&difference<=min(eye?1.65:5.6,coastDecel(trip.car)*(eye?4:10));
 const pace=release?min(limit,max(plan.cap,min(prior,v))):
  min(limit,max(prior-1.35*dt,min(plan.cap,prior+.78*dt)));
 const cruise=min(profile.cruise,1,pace/limit);
 const headway=profile.headway+plan.extra+.7*(eye?.severity??0);
 trip.margin={...plan,pace,cruise:limit*cruise,headway,release,saturated};
 return {...profile,cruise,headway};
}
