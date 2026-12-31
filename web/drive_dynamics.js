// RoadLab 1.14. SI units, vehicle axes +forward / +right / +up.
// Loads and displacements are measured about static equilibrium. The vertical
// integrator runs at 240 Hz, the planning and input boundary remains at 60 Hz.
const {abs,atan,atan2,cos,hypot,max,min,sign,sin,sqrt,tan,PI}=Math;
const clip=(x,lo,hi)=>max(lo,min(x,hi));
const ramp=x=>{const u=clip(x,0,1);return u*u*(3-2*u)};
const mix=(a,b,x)=>a+(b-a)*x;
const g=9.81,muWheel=41,tireK=205000,Iz=2480,Ir=620,Ip=2210,maxWheel=.62;
// The two output shafts have different final drives. Index zero is reverse.
export const dctRatios=Object.freeze([2.905,3.529,2.810,1.395,1.043,1.105,.851,.725]);
export const finalDrives=Object.freeze([4.647,4.647,3.435,4.647,4.647,3.435,3.435,3.435]);
const ratios=dctRatios.map((n,i)=>n*finalDrives[i]);
const idle=820,efficiency=.91,topSpeed=215/3.6;
// Navigation stays at mid-wheelbase. Body centre and centre of gravity are
// independent offsets. The CG is a simulation assumption for both models.
function spec(data){
 const {mass,wheelbase,frontOverhang,rearOverhang}=data;
 const cgHeight=.515,cgForward=.16,centerForward=+((frontOverhang-rearOverhang)/2).toFixed(6);
 const front=wheelbase/2-cgForward,rear=wheelbase/2+cgForward;
 const staticLoad=Object.freeze([rear,rear,front,front].map(d=>mass*g*d/(2*wheelbase)));
 return Object.freeze({...data,cgHeight,cgForward,centerForward,staticLoad});
}
export const vehicleSpecs=Object.freeze({
 '2025':spec({id:'2025',length:4.684,width:1.843,height:1.460,mass:1560,wheelbase:2.730,
  track:1.597,radius:.32705,frontOverhang:.891,rearOverhang:1.063,
  tire:'245/35 R19',tireModel:'MC6',serviceDescription:'93Y',grossMassKg:1980,ratedAxleLoadsKg:Object.freeze([1030,950]),
  approachDeg:14,departureDeg:18,combinedFuelL100km:6.8,
  drive:'FWD',displacementCc:1969,cylinders:4,maxPowerKw:187,powerRpm:5500,
  maxTorqueNm:350,torqueRpm:Object.freeze([1800,4800]),designKmh:215}),
 '2027':spec({id:'2027',length:4.70,width:1.901,height:1.456,mass:1540,wheelbase:2.730,
  track:1.612,radius:.335,frontOverhang:.985,rearOverhang:.985})
});
export let chassisSpec;
let m,wb,radius,cgForward,arm,staticLoad,x,y;
export function selectChassis(id){
 chassisSpec=Object.hasOwn(vehicleSpecs,id)?vehicleSpecs[id]:vehicleSpecs['2027'];
 ({mass:m,wheelbase:wb,radius,cgForward,cgHeight:arm,staticLoad}=chassisSpec);
 const front=wb/2-cgForward,rear=wb/2+cgForward,half=chassisSpec.track/2;
 x=[front,front,-rear,-rear];y=[-half,half,-half,half];
 return chassisSpec;
}
function savedModel(){
 try{return globalThis.window?.localStorage?.getItem('roadlab.03.model')}catch{return null}
}
selectChassis(savedModel());

export function applyChassis(c){
 const previous=Object.hasOwn(vehicleSpecs,c.modelId)?vehicleSpecs[c.modelId]:null;
 const {id:modelId,length,width,height,centerForward}=chassisSpec;
 Object.assign(c,{modelId,length,width,height,centerForward});
 // Preserve suspension motion, spin, distance and current tyre utilisation
 // through the switch. The next integration step recomputes actual forces.
 if(c.wheelLoad&&previous&&previous!==chassisSpec){
  for(let i=0;i<4;i++){
   const scale=staticLoad[i]/previous.staticLoad[i];
   c.wheelLoad[i]*=scale;
   if(c.wheelFx)c.wheelFx[i]*=scale;
   if(c.wheelLongGrip)c.wheelLongGrip[i]*=scale;
   if(c.wheelGrip)c.wheelGrip[i]*=scale;
   if(c.wheelFy)c.wheelFy[i]*=scale;
   if(c.wheelTravel)c.wheelTravel[i]=c.wheelHeight[i]-(c.heave+x[i]*c.pitch+y[i]*c.roll);
  }
 }
 if(previous!==chassisSpec)resetTransmission(c);
 return c;
}
export const setups={
 tour:{name:'舒适',spring:[20400,17600],damper:[1560,1410],bar:[5100,3500]},
 road:{name:'标准',spring:[25100,21600],damper:[2130,1880],bar:[7700,5250]},
 sport:{name:'运动',spring:[34500,30100],damper:[2990,2590],bar:[11200,8400]}
};
const four=()=>[0,0,0,0];
export function resetDynamics(c){
 applyChassis(c);
 Object.assign(c,{pitch:0,roll:0,heave:0,heaveRate:0,pitchRate:0,rollRate:0,
   wheelLoad:staticLoad.slice(),wheelHeight:four(),wheelRate:four(),wheelRoad:four(),
   wheelTravel:four(),wheelSpin:four(),wheelSlip:four(),slipAngle:four(),wheelFx:four(),wheelFy:four(),
   wheelGrip:four(),wheelLongGrip:four(),wheelDemand:four(),escBrake:four(),escMoment:0,escCut:0,
   escEnabled:c.escEnabled!==false,escActive:false,directSteer:c.directSteer===true,
   yawTarget:0,understeer:0,oversteer:0,stability:'normal',
   alignTorque:0,sideSpeed:0,vertical:0,lateral:0,yawRate:0,traction:0,
   throttle:0,braking:0,bodyDistance:0,slipRatio:0,friction:0,actuator:0});
 resetTransmission(c);
 return c;
}

// Engine ratings constrain the plateau and the peak power point. Idle,
// off-plateau torque, clutch capacity, shift schedule and losses are estimates.
const ratedTorque=187000*30/(PI*5500);
export function engineTorqueAt(rpm){
 if(rpm<1800)return mix(140,350,clip((rpm-idle)/(1800-idle),0,1));
 if(rpm<=4800)return 350;
 if(rpm<5500)return mix(350,ratedTorque,(rpm-4800)/700);
 if(rpm<6300)return mix(ratedTorque,255,(rpm-5500)/800);
 return 255*clip((6600-rpm)/300,0,1);
}
const wheelRpm=v=>abs(v)*30/(PI*radius);
function resetTransmission(c){
 const dct=chassisSpec.id==='2025',wheel=wheelRpm(c.v||0);
 let gear=c.gear<0?-1:1;
 if(dct&&gear>0)while(gear<7&&wheel*ratios[gear]>2250)gear++;
 const ratio=dct?ratios[max(0,gear)]:0,sync=wheel*ratio;
 Object.assign(c,{driveGear:gear,totalRatio:ratio,rpm:dct?max(idle,sync):0,
  shiftPhase:0,shiftFrom:gear,shiftDelay:0,clutch:dct&&sync>=idle?1:0,
  launchRpm:idle,clutchSlipRpm:dct?max(0,idle-sync):0,
  transferRatio:ratio,engineTorque:0,wheelTorque:0,liftHold:0,
  aeroN:0,rollingN:0,gradeN:0,overrunN:0,brakeAssist:0});
}
function upAt(gear,load){
 // At light throttle, keep the engine near its low-speed torque plateau.
 return mix(2200,gear===6?4950:5900,load*load);
}
// Third-party 03 chart, assumed stock. A handful of rounded wheel-HP
// samples read against the red curve's own axis. The second (Stage 1)
// screenshot supplies no samples. No extrapolation beyond the chart.
export const dynoReference=Object.freeze({
 rpmPerKmh:39, peakHp:235.9,peakRpm:5052,peakNm:347,torqueRpm:3767,
 kwPerHp:.7456999,
 curve:Object.freeze([[2000,30],[2220,57],[2440,80],[2660,102],[2880,120],
  [3100,137],[3320,152],[3540,165],[3767,181.7],[3980,194],[4200,203],
  [4420,211],[4640,221],[4860,231],[5052,235.9],[5300,232],[5520,226],
  [5740,221],[5960,217],[6070,212],[6180,201]].map(row=>Object.freeze(row)))
});
export function dynoHp(rpm){
 const a=dynoReference.curve;
 if(!Number.isFinite(rpm)||rpm<a[0][0]||rpm>a.at(-1)[0])return null;
 const i=a.findIndex(([r])=>r>=rpm);
 if(!i)return a[0][1];
 const [x,y]=a[i-1],[u,v]=a[i];
 return mix(y,v,(rpm-x)/(u-x));
}
const shiftDelivery=c=>1-.16*sin(PI*c.shiftPhase);
// Relative load of the calibrated full-throttle envelope. Beyond its
// saturation point extra pedal travel must not change the air demand.
export const relativeEngineLoad=(v,pedal)=>clip(pedal/outputFraction(v),0,1);
function gearbox(c,dt,load,manual){
 const wheel=wheelRpm(c.v);
 if(c.driveGear*c.gear<0||c.gear>0&&c.driveGear>1&&c.v<.4)resetTransmission(c);
 c.shiftDelay=max(0,c.shiftDelay-dt);
 // Briefly retain the high-load upshift map as the driver's foot comes off.
 // Do not freeze an ongoing shift, protection upshift or low-speed downshift.
 const highLoad=load>=.85&&c.rpm>3000;
 c.liftHold=!manual||c.gear<0?0:highLoad?1.1:max(0,c.liftHold-dt);
 if(c.gear>0&&!c.shiftPhase&&!c.shiftDelay){
  const n=c.driveGear,sync=wheel*ratios[n];
  let target=n;
  if(n<7&&sync>upAt(n,c.liftHold>0&&!highLoad?1:load))target++;
  else if(n>1&&sync<1250+load*load*2350&&wheel*ratios[n-1]<upAt(n-1,load)-350)target--;
  if(target!==n){
   c.shiftFrom=n;c.driveGear=target;c.totalRatio=ratios[target];
   c.shiftPhase=Number.EPSILON;
  }
 }
 // The outgoing and incoming clutch paths overlap, with a short torque dip.
 // totalRatio is always the selected mechanical ratio. transferRatio is the
 // instantaneous blend used for speed matching and torque transfer.
 if(c.shiftPhase){
  c.shiftPhase+=dt/(c.driveGear>c.shiftFrom?.26:.32);
  if(c.shiftPhase>=1){c.shiftPhase=0;c.shiftFrom=c.driveGear;c.shiftDelay=.34}
 }
 c.transferRatio=mix(ratios[max(0,c.shiftFrom)],c.totalRatio,ramp(c.shiftPhase));
 // Use the driven axle for clutch speed, retaining ground speed for the
 // shift schedule so wheelspin alone does not run through the gears.
 const sync=(c.wheels?wheelRpm(c.wheels.drivenSpeed):wheel)*c.transferRatio;
 // Pressure builds while launching. Let the engine run above input speed
 // until the clutch can lock. At a standstill with no demand it stays open.
 const launch=idle+1050*load;
 c.launchRpm+=clip(launch-c.launchRpm,-dt*3400,dt*4900);
 c.rpm=max(sync,c.launchRpm);
 const pressure=sync>=c.launchRpm?1:load>0?.12+.40*load+.48*ramp(sync/c.launchRpm):0;
 c.clutch+=clip(pressure-c.clutch,-dt*7,dt*(sync<c.launchRpm?1.25:3.4));
 // The dyno experiment retains the shared launch (through 1→2). From
 // second gear the input is already at the wheels. Only the transient
 // torque dip and the tyre force limits still apply.
 if(c.dynoBench){
  const hp=c.shiftFrom>=2?dynoHp(c.rpm):null;
  c.onDyno=hp!=null;
  if(c.onDyno){
   // Evaluate the power curve at the predicted end of this short step.
   // This avoids a one-frame power overshoot as wheel speed increases.
   const factor=dynoReference.kwPerHp*1000*shiftDelivery(c)/m;
   let thrust=hp*factor/c.v;
   for(let j=0;j<2;j++){
    const next=c.v+dt*(thrust-roadLoad(c.v,c));
    thrust=(dynoHp(wheelRpm(next)*c.transferRatio)??hp)*factor/next;
   }
   return thrust;
  }
 }
 // A single timed pull constrains total available thrust, not measured
 // gearbox efficiency. Fit only the full-load envelope, preserve partial
 // loads, the low-speed torque plateau and the actual shaft ratios.
 // Racing's optional charge model scales the engine envelope. The clutch,
 // shift overlap, road losses and governor retain their own physical limits.
 const scale=c.raceHandling===true&&c.raceEngine?c.raceEngine.powerFactor:1;
 const available=min(engineTorqueAt(c.rpm)*scale*min(manual?load:1,outputFraction(c.v)),420*c.clutch);
 const transfer=c.transferRatio*efficiency*shiftDelivery(c);
 const torqueLimit=available*transfer/(radius*m);
 // Bound power all the way to the end of the frame, including the brief
 // interval in which an upshift traverses the engine power peak.
 const peak=chassisSpec.maxPowerKw*1000*scale*efficiency*shiftDelivery(c);
 return min(torqueLimit,peak/(m*max(1,abs(c.v)+dt*torqueLimit,abs(c.wheels?.drivenSpeed??0))));
}
// Estimated closed-throttle crankshaft loss, not a measured 03 map.
// Fade out near idle, then blend toward positive drive with pedal travel.
// Back-driving the transmission requires overcoming its losses at the wheels.
export function overrunTorqueAt(rpm){
 const k=clip(rpm,0,6600)/1000;
 return ramp((rpm-1000)/500)*(15+2.5*k+.55*k*k);
}
function engineRetardation(c,v=c.v){
 if(c.gear<0||v<=0||c.clutch<=0)return 0;
 const torque=overrunTorqueAt(wheelRpm(v)*c.transferRatio);
 const connected=c.clutch*shiftDelivery(c);
 return torque*connected*c.transferRatio/(radius*efficiency);
}
// Repeatable spatial profiles. Both axles encounter the same disturbance at
// the same location. Nothing depends on frame time or a random generator.
export function roadProfile(s,r,kind='normal'){
 if(kind==='flat')return 0;
 if(kind==='pulse'||kind==='left'){
  if(kind==='left'&&r>0)return 0;
  const t=(s-35)/2.4;
  return t>0&&t<1?.034*sin(PI*t)**2:0;
 }
 const base=.00165*sin(.48*s+.17*r)+.00084*sin(1.61*s+.45*r)
   +.00039*sin(4.02*s+.74*r)+.0002*sin(9.36*s+.95*r);
 if(kind!=='broken')return base;
 const phase=Math.abs(((s%64+96)%64)-32);
 const seam=phase<.6?.011*(cos(phase*PI/.6)+1)*.5:0;
 const patch=ramp((sin(s*.059)+.3)*1.6);
 return base*2.7+seam+patch*(.0054*sin(1.26*s+1.6*r)+.0027*sin(2.7*s-1.2*r));
}
// Parallel-to-Ackermann interpolation, then add each wheel's toe angle.
function wheelHeading(i,steer,curve,contact,suspension){
 let angle=i<2?atan(tan(steer)/(1-curve*y[i])):0;
 if(!contact)return angle;
 if(i<2)angle+=(steer-angle)*(1-contact.ackermann);
 return angle+(suspension?(i%2?-1:1)*suspension.toe[i]:contact.toe[i]);
}
// Sample all four corners before either axle advances. Use the same pose
// for geometry, relative velocities and bars, including at the frame end.
function wheelTravel(c,suspension){
 for(let i=0;i<4;i++){
  c.wheelTravel[i]=c.wheelHeight[i]-(c.heave+x[i]*c.pitch+y[i]*c.roll);
 }
 if(!suspension)return;
 for(let i=0;i<4;i++){
  const vel=c.wheelRate[i]-c.heaveRate-x[i]*c.pitchRate-y[i]*c.rollRate;
  suspension.locate(i,c.wheelTravel[i],c.roll);
  suspension.forces(i,vel,c.wheelTravel[i]-c.wheelTravel[i^1]);
  // Positive Z rotation in Three.js leans left. Wheel uprights are
  // children of the road frame, not of the already rolled body.
  c.wheelTilt[i]=(i%2?-1:1)*suspension.camber[i];
 }
}
function vertical(c,dt,cfg,pitchForce,rollForce,normal,suspension){
 let z=0,p=0,r=0;
 const unsprung=cfg.unsprung??muWheel;
 // Under hard braking pass part of the pitch moment directly to the
 // axles (assumed anti-dive geometry). Equal and opposite axle forces
 // preserve the total load transfer without exciting a rear wheel hop.
 const anti=chassisSpec.id==='2025'&&c.gear>0?.5*ramp((-pitchForce/m-6)/5):0;
 const couple=pitchForce*arm*anti/(2*wb);
 for(let i=0;i<4;i++){
  const a=i>>1,d=c.wheelTravel[i];
  const elastic=cfg.spring[a]*d+185000*sign(d)*max(0,abs(d)-.072);
  let spring;
  if(suspension)spring=elastic+(suspension.damperForce[i]+suspension.barForce[i]);
  else{
   const vel=c.wheelRate[i]-c.heaveRate-x[i]*c.pitchRate-y[i]*c.rollRate;
   const impact=cfg.contact?3000*ramp((abs(vel)-.4)/.4):0;
   const damping=cfg.damper[a]*vel*(vel<0?1.12:.9)+impact*vel;
   spring=elastic+damping+cfg.bar[a]*(d-c.wheelTravel[i^1]);
  }
  const tire=c.wheelLoad[i]-staticLoad[i]*normal+(i<2?couple:-couple);
  c.wheelRate[i]+=dt*(tire-spring)/unsprung;
  c.wheelHeight[i]+=dt*c.wheelRate[i];
  z+=spring;p+=spring*x[i];r+=spring*y[i];
 }
 c.vertical=z/(m-4*unsprung);
 c.heaveRate+=dt*c.vertical;
 c.pitchRate+=dt*(p+arm*pitchForce*(1-anti))/Ip;
 c.rollRate+=dt*(r+arm*rollForce)/Ir;
 c.heave+=dt*c.heaveRate;c.pitch+=dt*c.pitchRate;c.roll+=dt*c.rollRate;
}
// Lateral brush force with the friction remaining after longitudinal demand.
// The force saturates continuously as tan(alpha) approaches 3 Fmax / C.
function brush(tangent,stiffness,limit){
 if(limit<=.01)return 0;
 const q=min(1,abs(tangent)*stiffness/(3*limit));
 return sign(tangent)*limit*q*(3-3*q+q*q);
}
// Simulation controller. The yaw reference is a lagged, friction-limited
// single-track response. It knows nothing about the road, route or lane.
// Brake pressure and torque reduction are the only actuator requests.
function stability(c,dt,grip,normal,drive,frontStiffness,rearStiffness,tyres){
 const u=c.v,r=c.yawRate,beta=c.slipRatio,fast=ramp((u-6)/5);
 const race=c.raceHandling===true;
 const K=m/wb*(-x[2]/(2*frontStiffness)-x[0]/(2*rearStiffness));
 const limit=.92*grip*(tyres?.meanGrip??1)*normal*g/max(4,u);
 // With a very hot rear axle K can become negative. Beyond critical
 // speed the steady-state solution has the wrong sign. Bound only the
 // controller's reference to neutral steer, never the actual yaw rate.
 const referenceK=tyres?max(0,K):K;
 // Fade the intervention at low speed, not the expected yaw of a normal turn.
 const goal=clip(u*tan(c.steer)/(wb+referenceK*u*u),-limit,limit)*(race?1:fast);
 c.yawTarget+=min(1,dt/.115)*(goal-c.yawTarget);
 const err=c.yawTarget-r;
 // Axle slip and yaw error must agree. This avoids treating the first
 // few frames of a normal steering reversal as a loss of rear grip.
 const front=.5*(abs(c.slipAngle[0])+abs(c.slipAngle[1]));
 const rear=.5*(abs(c.slipAngle[2])+abs(c.slipAngle[3]));
 const spin=abs(beta)>.055?-sign(beta):sign(r);
 const excess=-err*spin;
 // Body sideslip alone can be normal in a steady corner. For the racing
 // setup require the corresponding axle to approach brush saturation.
 // At static load, C*tan(alpha)/Fmax = 1.3..2.1 gives ~82..97% lateral use.
 let drift=max(0,abs(beta)-.035),push=ramp((front-.050)/.070);
 if(race){
  const frontDemand=frontStiffness*tan(front)/(grip*(tyres?.frontGrip??1)*staticLoad[0]);
  const rearDemand=rearStiffness*tan(rear)/(grip*(tyres?.rearGrip??1)*staticLoad[2]);
  // Ease off the outside front brake as yaw recovers. Retain the full
  // sideslip guard at 2 m/s of lateral motion, even during reversals.
  const rearSlide=ramp((rearDemand-1.3)/.8)*ramp((excess+.05)/.13);
  drift*=max(rearSlide,ramp(abs(c.sideSpeed)-1));
  push=ramp((frontDemand-1.3)/.8);
 }
 const tail=fast*max(ramp(drift/.075),
   ramp((excess-.055)/.20)*ramp((rear-.024)/.052));
 const nose=fast*(1-tail)*push*max(ramp((abs(c.yawTarget)-abs(r)-.018)/.10),
   ramp((front-rear-.026)/.074));
 c.understeer+=min(1,dt*20)*(nose-c.understeer);
 c.oversteer+=min(1,dt*20)*(tail-c.oversteer);
 c.stability=c.oversteer>.15?'oversteer':c.understeer>.15?'understeer':'normal';
 c.escMoment=0;c.escActive=false;
 if(!c.escEnabled||!fast){
  c.escBrake.fill(0);c.escCut=0;return;
 }
 const frontBrake=tail*clip((excess+2.8*drift)/.23,0,.94);
 const rearBrake=nose*clip((err*sign(c.yawTarget)-.045)*3.6,0,.48);
 const selected=frontBrake>0?(spin>0?0:1):(c.yawTarget>0?3:2);
 const pressure=frontBrake||rearBrake;
 for(let i=0;i<4;i++){
  const target=i===selected?pressure:0;
  c.escBrake[i]+=clip(target-c.escBrake[i],-dt*13,dt*9);
  c.escActive||=c.escBrake[i]>.01;
 }
 c.escCut=drive?clip(max(tail,nose)*1.35,0,1):0;
 c.escActive||=c.escCut>.01;
}
// Stock-body Cd is a proxy. The projected area factor and air density
// are assumptions. No independent Cd for the optional spoiler is known.
const champion=vehicleSpecs['2025'],fill=.82;
export const roadSpec=Object.freeze({rho:1.225,cd:.27,fill,efficiency,
 area:champion.width*champion.height*fill,rollingMps2:.16,fullLoadFactor:.90});
const dragPerV2=.5*roadSpec.rho*roadSpec.cd*roadSpec.area;
const outputFraction=v=>mix(1,roadSpec.fullLoadFactor,ramp((v*3.6-50)/40));
export const brakeReference=Object.freeze({kmh:100,distance:31.57});
// Road-test records reported by the owner. Keep different generations
// separate. Only the warm case is used to set the common power envelope.
export const pullRecords=Object.freeze({
 mild:Object.freeze({family:'2023/2025',tempC:15.44,kpa:102.1,rh:61,seconds:10.88,zero100:6.15,zero160:14.16}),
 cold:Object.freeze({family:'2023/2025',tempC:-2.01,kpa:103.1,rh:65,seconds:11.34}),
 newer:Object.freeze({family:'2027',seconds:12.64})
});
export function airDensity({tempC:t,kpa,rh}){
 // Bolton vapour pressure over water, station pressure in kPa.
 if(![t,kpa,rh].every(Number.isFinite)||rh<0||rh>100||kpa<=0||t<=-243.5)
  throw new RangeError('Temperature, absolute pressure and relative humidity required');
 const e=611.2*Math.exp(17.67*t/(t+243.5))*rh/100;
 return ((kpa*1000-e)/287.05+e/461.5)/(273.15+t);
}
// Equivalent axle braking only, not a tyre data sheet or ABS valve model.
// Shape the upper half of the pedal and integrate pressure at tyre rate.
const stopSpec=Object.freeze({dryLong:1.31155,request:15,rise:120,release:105});
// Effective MC6 longitudinal budgets fitted in the same solver as the
// bench. Lateral grip is an independent assumption. Boolean wet retains
// the original 0.62 low-grip trials, including all older replay fixtures.
const dryGrip=.96,filmLong={30:.972075,35:.932174};
function rolling(c){
 const scale=c?.raceHandling===true?c.tyres?.rollingScale??c.raceKit?.contact?.rollingScale??1:1;
 return chassisSpec.id==='2025'?roadSpec.rollingMps2*scale:.19;
}
function aero(v,c){return (chassisSpec.id==='2025'?(c.dragFactor??dragPerV2)/m:.00049)*v*v}
function roadLoad(v,c){return rolling(c)+aero(v,c)}
// Positive means a natural slowdown. Keep the sign on steep descents.
// Forecast at the requested speed in the current gear; no change to the car.
export function coastDecel(c,v=c.v){
 const slope=c.grade||0;
 const engine=chassisSpec.id==='2025'?engineRetardation(c,v)/m:0;
 return roadLoad(v,c)+engine+g*slope/hypot(1,slope);
}
// Effective tyre contact patch over a shallow bridge expansion joint. The
// lab's perfectly flat surface and standalone bench tests remain undisturbed.
export function deckProfile(road,s){
 const joints=road?.joints;
 if(!joints?.length||s<joints[0]-.4||s>joints.at(-1)+.4)return 0;
 for(const u of joints){
  if(u>s+.4)break;
  const d=abs(s-u);
  if(d<.4)return -.0036*(1+cos(PI*d/.4))*.5;
 }
 return 0;
}
function plane(c,dt,command,normal,gravity,baseGrip,config,kind,startDistance,driveLimit,road,retardN,manualForce,wetLong){
 const u=c.v,vy=c.sideSpeed,r=c.yawRate,speed=abs(u);
 // Express longitudinal force in lateral units for the friction ellipse.
 // Only a lab compound change scales the dry longitudinal calibration.
 // The grass and water budgets remain independent of the dry compound.
 const contact=config.contact,grip=c.friction,tyres=contact&&c.tyres;
 const suspension=contact&&c.suspension;
 const wheels=contact&&c.wheels;
 const compound=contact&&baseGrip===dryGrip?contact.longScale:1;
 const longScale=baseGrip/grip*compound;
 // Allow a sliding car to rotate through broadside without deleting its
 // lateral momentum when speed along the body happens to approach zero.
 // For the racing kinematic model the rear axle rolls without sideslip.
 // Its lateral velocity distinguishes a slide from normal rotation about
 // the rear axle, which can give the CG significant sideways speed.
 const race=c.raceHandling===true,slideSpeed=race?vy+x[2]*r:vy;
 const dynamic=max(ramp((speed-4)/5),ramp((abs(slideSpeed)-.20)/.8),ramp((abs(r)-.4)/.65));
 const steer=c.steer,curve=tan(steer)/wb;
 const dct=chassisSpec.id==='2025',drag=sign(u)*roadLoad(u,c);
 // Keep pedal force constant during the four tyre substeps. Recomputing
 // it from instantaneous drag would create phantom rear brakes on lift.
 let request=manualForce??m*(command+gravity+drag);
 // Recomputing aero drag inside a tyre substep must not create a tiny
 // rear-axle braking force when the service brake is fully released.
 if(manualForce==null&&c.gear>0&&u>0&&c.braking<=1e-9)request=max(-retardN,request);
 const engineN=min(retardN,max(0,-request));
 c.overrunN=0;
 const drive=request*c.gear>0&&(u*c.gear>=0||!c.braking);
 // Use the same tyre stiffness for the ESC reference and the contact model.
 const {frontStiffness=54400,rearStiffness=50800}=tyres??config;
 stability(c,dt,grip,normal,drive,frontStiffness,rearStiffness,tyres);
 if(wheels){
  c.escCut=max(c.escCut,wheels.traction(dt,c.escEnabled&&drive&&c.gear>0));
  c.escActive||=c.escCut>.01;
 }
 if(dct){
  c.wheelTorque=0;c.engineTorque=0;
  if(drive){
   const governor=max(0,(gravity+drag)*c.gear+2*((c.gear>0?topSpeed:8)-speed));
   request=c.gear*min(abs(request),m*driveLimit,m*governor);
   if(wheels&&c.gear>0){
    // Wheelspin can reach the limiter between two engine frames. Refresh
    // shaft torque and bound the free rotation of both wheels at 240 Hz.
    const shaft=max(0,wheels.drivenSpeed),rpm=wheelRpm(shaft)*c.transferRatio;
    const torque=engineTorqueAt(max(c.launchRpm,rpm))*(c.raceEngine?.powerFactor??1);
    const limit=6600*PI*radius/(30*c.transferRatio);
    request=min(request,torque*c.transferRatio*efficiency*shiftDelivery(c)/radius,
     2*wheels.inertia*max(0,limit-shaft)/(radius*radius*dt));
   }
  }
  c.engineTorque=drive?abs(request)*(1-c.escCut)*radius/(c.transferRatio*efficiency):0;
 }
 const reqLateral=u*u*curve*normal;
 // Only straight-line manual runs constrain the launch estimate. Fade
 // it out with lateral demand, preserving the pre-existing corner model.
 const hard=manualForce!=null&&baseGrip===dryGrip?(drive?
  ramp((c.throttle-.5)*2)*(1-ramp(abs(reqLateral)/3)):ramp((-request/m-5.5)/4)):0;
 // A car can have its own straight-line launch calibration. The original
 // road model retains its combined launch/braking fit when none is set.
 const launch=c.dryLaunchGrip;
 const peakLong=drive&&Number.isFinite(launch)&&launch>0?launch:(config.brake??stopSpec).dryLong;
 const ellipse=wetLong&&!drive?wetLong/grip:mix(longScale,peakLong/grip*compound,hard);
 let longitudinal=0,lateral=0,moment=0,returning=0,usage=0;
 const dir=c.dir??1;
 const base=c.roadS==null?c.bodyDistance:c.roadS+dir*(c.bodyDistance-startDistance);
 // Compute Fz before allocating friction. Both solvers use the very same
 // contact sample, including during a sudden unload over a bump.
 let sum=0;
 for(let i=0;i<4;i++){
  const s=base+dir*(x[i]+cgForward);
  const patch=road&&c.roadS!=null&&kind!=='flat'?deckProfile(road,s):0;
  c.wheelRoad[i]=roadProfile(s,(c.roadR??0)+dir*y[i],kind)+patch;
  if(suspension&&road?.contactHeight&&kind!=='flat'){
   c.wheelRoad[i]+=road.contactHeight(c,x[i]+cgForward,y[i]);
  }
  const rate=tyres?tireK*tyres.verticalScale[i]:contact?tireK*contact.verticalScale[i>>1]:tireK;
  const tire=rate*(c.wheelRoad[i]-c.wheelHeight[i])-96*c.wheelRate[i];
  c.wheelLoad[i]=max(0,staticLoad[i]*normal+tire);
  sum+=c.wheelLoad[i];
 }
 // Slip regularisation cannot provide static friction at zero speed.
 // After the wheels stop, a sufficient brake request balances the slope.
 const hold=wheels&&speed<.04&&abs(vy)<.04&&abs(r)<.03&&sum>m*g*.5&&
   !c.throttle&&c.braking>.03&&c.braking*9.2>abs(gravity)&&
   abs(gravity)<.5*grip*g&&wheels.speed.every(v=>abs(v)<.05);
 for(let i=0;i<4;i++){
  const fz=c.wheelLoad[i],ratio=clip(fz/staticLoad[i],.1,2);
  const mu=grip*(1-.09*(ratio-1));
  const weight=drive?(i<2?.31:.19):mix(i<2?.32:.18,fz/max(1,sum),.78);
  const delta=wheelHeading(i,steer,curve,contact,suspension);
  let budget=mu*fz,stretch=ellipse,camber=0;
  if(contact){
   // A landing can briefly carry several times the static load. Keep the
   // full vertical impulse, but stop extrapolating tangential capacity
   // beyond the same 2x load domain used for brush stiffness. Otherwise
   // the impact generates a roll moment that repeatedly launches the car.
   budget=mu*min(fz,2*staticLoad[i]);
   let gain;
   if(suspension){
    camber=clip(-c.wheelTilt[i],-.18,.18);
    // The tyre sees the actual tilt relative to the road, including roll
    // exactly once. Upright contact is the calibrated peak.
    gain=max(.75,1-10*camber*camber);
   }else{
    camber=contact.camber[i];
    // Original lab groups use an estimated 60% roll contribution.
    const roll=.6*clip(c.roll,-.12,.12);
    gain=min(baseGrip===dryGrip?1.05:1,1-10*camber*(camber-2*roll));
   }
   c.wheelSteer[i]=delta;
   budget*=(tyres?tyres.gripScale[i]:contact.pressureGrip[i>>1])*gain;
   if(wheels&&road?.contactGrip)budget*=road.contactGrip(c,x[i]+cgForward,y[i],i);
   stretch/=max(1,gain); // no straight-line bonus for roll compensation
  }
  const cs=cos(delta),sn=sin(delta),a=u-r*y[i],b=vy+x[i]*r;
  const along=a*cs+b*sn,across=b*cs-a*sn;
  const geometric=-across/max(3.5,abs(along));
  const angle=atan(geometric);
  c.slipAngle[i]=angle*dynamic;
  const relaxed=tyres?tyres.relax(i,dt,angle,hypot(along,across),fz/staticLoad[i],dynamic):geometric;
  // Camber thrust is assumed to have 8% of cornering stiffness. Apply it
  // inside the brush so it shares the same friction ellipse as steering.
  const slip=camber?relaxed+.08*camber:relaxed;
  // Front drive on the 2025 car, four-wheel service braking on both.
  // The low-speed lateral approximation still uses both axles.
  const stiffness=(tyres?tyres.stiffness[i]:i<2?frontStiffness:rearStiffness)*ratio**.80;
  const share=dct&&drive?(i<2?.5:0):weight;
  // Propulsion shares a saturated contact patch with cornering. Project
  // the combined demand onto the ellipse instead of making lateral grip
  // free under power. Service and selective braking use the remaining
  // longitudinal budget and reduce the lateral brush capacity.
  const lateralRequest=m*reqLateral*weight;
  const free=mix(clip(lateralRequest,-budget,budget),brush(slip,stiffness,budget),dynamic);
  // Only the front axle back-drives the engine. Service braking gets
  // the remainder of the requested deceleration, never the full sum twice.
  const frontDrag=i<2?engineN*.5:0;
  const raw=(request+engineN)*share-frontDrag,thrust=raw*(1-c.escCut);
  // Keep lateral authority under heavy service braking. Even if a spin
  // reverses the local direction of travel a brake cannot propel a wheel.
  const service=-sign(along||c.gear)*min(abs(raw),stretch*sqrt(max(0,budget*budget-.64*free*free)));
  const driveForce=drive?thrust*min(1,budget/max(.01,hypot(thrust/stretch,free))):service;
  const brake=sign(along)*c.escBrake[i]*budget*longScale;
  const longBudget=budget*stretch;
  let fx=clip(driveForce-brake,-longBudget,longBudget);
  // The legacy solver applies forces directly. Independent wheels instead
  // receive pedal torque before friction limits, including ESP braking.
  const pedal=wheels&&!drive?abs(request+engineN)*(i<2?.36:.14):0;
  const sideUse=budget>0?free/budget:0;
  const unassisted=wheels&&(brake||c.escCut)?wheels.step(i,dt,along,across,longBudget,
    sideUse,drive?raw:0,frontDrag,pedal,false):0;
  if(hold)fx=wheels.hold(i,clip(m*gravity*fz/sum,-longBudget,longBudget));
  else if(wheels)fx=wheels.step(i,dt,along,across,longBudget,sideUse,
    drive?thrust:0,frontDrag,pedal+abs(brake));
  if(dct&&drive)c.wheelTorque+=(wheels?thrust:driveForce)*radius;
  if(frontDrag)c.overrunN+=min(frontDrag,max(0,-(wheels?fx:driveForce)));
  const cap=sqrt(max(0,budget*budget-(fx/stretch)**2));
  const rolling=clip(lateralRequest,-cap,cap);
  let fy=mix(rolling,brush(slip,stiffness,cap),dynamic);
  const sliding=wheels?wheels.sliding[i]*dynamic:0;
  const skid=sliding?-.79*longBudget*across/max(.1,hypot(along,across)):0;
  if(sliding)fy=mix(fy,clip(skid,-cap,cap),sliding);
  if(tyres&&fz>0&&!hold){
   // Only actual force generates slip work. Share the existing rolling loss
   // among loaded wheels, without introducing another longitudinal force.
   tyres.accumulate(i,dt,along,across*dynamic,fx,fy,longBudget,dt*speed*c.rollingN*fz/sum,
    wheels?wheels.speed[i]:undefined);
  }
  const use=budget>1?hypot(fx/stretch,fy)/budget:0;
  c.wheelGrip[i]=budget;c.wheelLongGrip[i]=longBudget;
  c.wheelDemand[i]=budget>1?hypot((thrust-brake)/stretch,mix(lateralRequest,stiffness*slip,dynamic))/budget:0;
  if(brake||c.escCut){
   // Compare to this wheel's force without ESC at the same pose and load.
   const fx0=wheels?unassisted:drive?raw*min(1,budget/max(.01,hypot(raw/stretch,free))):service;
   const cap0=sqrt(max(0,budget*budget-(fx0/stretch)**2));
   let fy0=mix(clip(lateralRequest,-cap0,cap0),brush(slip,stiffness,cap0),dynamic);
   if(sliding)fy0=mix(fy0,clip(skid,-cap0,cap0),sliding);
   const s=dynamic*sn,b=mix(1,cs,dynamic);
   c.escMoment+=(x[i]*s-y[i]*b)*(fx-fx0)+(x[i]*b+y[i]*s)*(fy-fy0);
  }
  usage=max(usage,use);
  c.wheelFx[i]=fx;c.wheelFy[i]=fy;c.wheelSlip[i]=use;
  const forward=mix(fx,fx*cs-fy*sn,dynamic),side=mix(fy,fy*cs+fx*sn,dynamic);
  longitudinal+=forward;lateral+=side;moment+=x[i]*side-y[i]*forward;
  if(i<2)returning-=fy*(.020+.031*(1-use**2))/14.6;
  c.wheelSpin[i]=(c.wheelSpin[i]+dt*(wheels?wheels.omega[i]:along/radius))%(PI*2);
 }
 // Smooth handoff below walking/city speed, where slip angles are ill-conditioned.
 const lat=lateral/m;
 const yawKinematic=abs(reqLateral)>.001?u*normal*curve*min(1,abs(lat/reqLateral)):u*normal*curve;
 const yawDynamic=r+dt*moment/Iz;
 const yawRate=mix(yawKinematic,yawDynamic,dynamic);
 // Relax toward the rolling constraint over time. Multiplying the entire
 // velocity history by the blend each substep erases lateral momentum.
 const carry=race?dynamic/(dynamic+4*dt*(1-dynamic)):dynamic;
 const rollingSide=race?-x[2]*yawRate:0;
 const nextSide=carry*(vy+dt*(lat-u*r))+(1-carry)*rollingSide;
 const acc=longitudinal/m+dynamic*vy*r-gravity-drag;
 const spinBack=c.gear>0&&(abs(vy)>3||u<0);
 const next=hold?0:clip(u+dt*acc,c.gear>0?(spinBack?-topSpeed:0):-8,c.gear>0?(dct?topSpeed:38):0);
 const yaw=c.yaw+(r+yawRate)*.25*dt;
 const forward=(next+u)*.5*normal,across=(vy+nextSide)*.5;
 c.x+=dt*(forward*sin(yaw)+across*cos(yaw));
 c.z+=dt*(-forward*cos(yaw)+across*sin(yaw));
 c.bodyDistance+=dt*forward;
 const angle=c.yaw+(r+yawRate)*.5*dt;
 c.yaw=atan2(sin(angle),cos(angle));c.v=next;
 c.yawRate=yawRate;c.sideSpeed=nextSide;c.lateral=lat;
 // Body-axis acceleration for Racing instruments. The vy*r term above
 // rotates the velocity coordinates and is not a longitudinal force.
 if(race)c.longitudinal=next===0?0:longitudinal/m-gravity-drag;
 c.slipRatio=atan2(nextSide,max(abs(next),1-ramp(abs(nextSide))));
 c.traction=usage;
 c.alignTorque+=min(1,dt*26)*(clip(mix(-steer*speed*.51,returning,dynamic),-14,14)-c.alignTorque);
 // Body-frame speed change includes vy*r in a slide. Only actual contact
 // forces transfer load; counting that rotation as braking lifts the rear.
 vertical(c,dt,config,next===0?m*gravity:longitudinal,lateral,normal,suspension);
}
export function advanceVehicle(c,dt,steer,gas,brake,autoCmd,wet=false,setup='road',terrain='normal',road=null,lift=false,rapidBrake=false){
 if(!c.wheelLoad)resetDynamics(c);
 // Optional racing hardware belongs to the car, never the global road presets.
 const config=c.raceHandling===true&&c.raceKit?c.raceKit:
  Object.hasOwn(setups,setup)?setups[setup]:setups.road;
 if(config.contact&&!c.wheelSteer)c.wheelSteer=four();
 const brakes=config.brake??stopSpec;
 const v=c.v,normal=1/hypot(1,c.grade||0),gravity=g*(c.grade||0)*normal;
 const film=chassisSpec.id==='2025'&&wet?.film;
 const wetLong=film===30||film===35?filmLong[film]:0;
 const manual=autoCmd==null,baseGrip=wetLong?.80:wet?.62:dryGrip;
 // Leave some room for driver error while retaining keyboard controllability.
 const maxSteer=manual&&c.directSteer?maxWheel:min(maxWheel,atan(wb*(wet?7.35:10.9)/(v*v+.1)));
 const target=clip(steer*maxWheel,-maxSteer,maxSteer);
 const dct=chassisSpec.id==='2025',resistance=sign(v||c.gear)*roadLoad(v,c);
 const coast=!manual&&lift&&c.gear>0&&v>=0;
 const load=manual?gas*(1-clip(brake*5,0,1)):coast?0:clip((autoCmd+gravity+resistance)/5.2,0,1);
 const driveLimit=dct?gearbox(c,dt,load,manual):min(5.2,85/max(1,abs(v)));
 c.aeroN=m*aero(v,c);c.rollingN=v?m*rolling(c):0;c.gradeN=m*gravity;
 // Distinguish requested drag from available drag. On reapplying the gas,
 // residual negative actuator effort still belongs on the front axle.
 const retardN=dct?engineRetardation(c,c.wheels?.drivenSpeed??c.v):0;
 const liftN=retardN*ramp(1-load/.15);
 // Limit the acceleration command to avoid winding up the actuator when
 // launching on a saturated front axle. Braking has priority over throttle.
 const pedal=dct?min(6.5,driveLimit):gas*driveLimit;
 // Autopilot requests net acceleration. Its negative wheel demand can use
 // engine drag too, but it must not receive an extra uncommanded slowdown.
 const boosted=dct&&manual&&c.gear>0&&v>0?ramp((brake-.5)*2):0;
 const service=brake*9.2+boosted*(stopSpec.request-9.2);
 let wanted=manual?pedal*c.gear-sign(v||c.gear)*service-resistance-gravity-liftN/m:autoCmd;
 // Zero net acceleration normally adds power to cancel road load. With
 // the pedal released, retain that load and the existing engine drag.
 if(coast)wanted=min(wanted,-resistance-gravity-liftN/m);
 if(manual&&abs(v)<.18&&brake>.12&&!gas)wanted=-v/dt;
 // Jerk-limit the actuator demand, not the observed acceleration. The latter
 // includes cornering drag and can create unintended runaway braking.
 if(dct&&manual&&brake>.03&&c.actuator*(v||c.gear)>0)c.actuator=0;
 const initial=c.actuator,reverse=dct&&c.gear<0;
 // Finish venting a heavy brake application promptly on release. Do
 // not carry this quicker response into the subsequent throttle opening.
 const release=dct&&c.gear>0&&v>0?max(c.brakeAssist,boosted):0;
 // A confirmed emergency may build pressure as fast as the full pedal.
 // The automatic request, tyre friction and release rate stay unchanged.
 const down=reverse?8:rapidBrake&&!manual?brakes.rise:mix(16,brakes.rise,boosted);
 const up=reverse?16:mix(8,brakes.release,release);
 const demand=t=>clip(wanted,initial-down*t,
  release&&initial<0?max(min(0,initial+up*t),initial+8*t):initial+up*t);
 let desired=demand(dt);
 c.brakeAssist=release&&desired<min(0,wanted)?release:boosted;
 if(coast){
  desired=min(desired,-resistance-gravity);
  // Gravity may accelerate a car on closed throttle. Starting an unloaded
  // coast must not synthesize brake pressure just to slew-limit gravity.
  if(c.braking<=1e-9)desired=max(desired,wanted);
 }
 if(v===0&&desired*c.gear<=0)desired=0;
 c.actuator=desired;
 c.throttle=manual?(dct?load:gas):coast?0:clip((desired+gravity+resistance)/5.2,0,1);
 c.braking=manual?brake:clip(-(desired+gravity+resistance+retardN/m)/9.2,0,1);
 const lateralGrip=c.dryLateralGrip;
 c.friction=manual&&!wet&&Number.isFinite(lateralGrip)&&lateralGrip>0?lateralGrip:baseGrip;
 const manualForce=dct&&manual&&c.gear>0&&v>0?m*(desired+gravity+resistance):null;
 const steps=Math.max(1,Math.ceil(dt*240)),h=dt/steps,startDistance=c.bodyDistance;
 const suspension=config.contact&&c.suspension;
 wheelTravel(c,suspension);
 for(let j=0;j<steps;j++){
  c.steer+=clip(target-c.steer,-h*1.65,h*1.65);
  const force=manualForce!=null&&release?m*(demand((j+.5)*h)+gravity+resistance):manualForce;
  plane(c,h,desired,normal,gravity,baseGrip,config,terrain,startDistance,driveLimit,road,retardN,force,wetLong);
  wheelTravel(c,suspension);
 }
 if(config.contact&&c.tyres)c.tyres.advance(dt,c.v,c.raceEngine.air.kpa);
 if(dct){
  const wheel=wheelRpm(c.wheels?.drivenSpeed??c.v);
  c.rpm=max(c.launchRpm,wheel*c.transferRatio);
  c.clutchSlipRpm=c.rpm-wheel*c.totalRatio;
 }
 c.accel=c.v===0?0:(c.v-v)/dt;
 if(!c.v){c.actuator=0;c.brakeAssist=0}
 if(suspension){
  // Report the end-of-frame toe to both the renderer and telemetry.
  const curve=tan(c.steer)/wb;
  for(let i=0;i<4;i++)c.wheelSteer[i]=wheelHeading(i,c.steer,curve,config.contact,suspension);
 }
}

// Independent copies for the bench; advancing the test must never alter
// the driver's journey, and one sample may not alias the next.
function studioFrame(c,time){
 const frame={...c,x:0,z:0,yaw:0,time};
 for(const key in frame)if(Array.isArray(frame[key]))frame[key]=c[key].slice();
 return frame;
}
function testCar(kmh,setup){
 if(chassisSpec.id!=='2025'||!Object.hasOwn(setups,setup))throw new RangeError('2025 03 and a suspension setup required');
 return resetDynamics({v:kmh/3.6,x:0,y:0,z:0,yaw:0,steer:0,accel:0,gear:1,grade:0});
}
export function runBrake100({wet=false,film=0,pedal=1,setup='road'}={}){
 if(![1,.5].includes(pedal))throw new RangeError('Select a full or half pedal test');
 if(![0,30,35].includes(film)||film&&!wet)throw new RangeError('Select a wet MC6 assumption');
 const surface=film?{film}:wet;
 const hz=60,duration=7,speed=brakeReference.kmh,c=testCar(speed,setup),frames=[];
 let stop=null,stopTime=null;
 for(let n=0;n<=duration*hz;n++){
  if(n)advanceVehicle(c,1/hz,0,0,pedal,null,surface,setup,'flat');
  if(c.v===0&&stop==null){stop=c.bodyDistance;stopTime=n/hz}
  frames.push(studioFrame(c,n/hz));
 }
 if(stop==null)throw new Error('Brake test exceeded replay duration');
 return {hz,speed,wet,film,pedal,setup,frames,stop,stopTime,duration};
}

// Full throttle before crossing 60. Interpolate each threshold on the same
// run to avoid rounding two independent times to a 60 Hz boundary.
export function runPowerPull({setup='road',dyno=false,weather='mild'}={}){
 if(!['mild','cold'].includes(weather))throw new RangeError('Use same-generation 03 observations only');
 const record=pullRecords[weather],rho=airDensity(record);
 const hz=60,duration=16,c=testCar(0,setup),marks={0:0},frames=[];
 c.dragFactor=.5*rho*roadSpec.cd*roadSpec.area;
 c.dynoBench=dyno;c.onDyno=false;
 for(let n=0;n<=duration*hz;n++){
  const prev=c.v*3.6;
  if(n)advanceVehicle(c,1/hz,0,1,0,null,false,setup,'flat');
  const kmh=c.v*3.6;
  for(const k of [60,80,100,120,140,160]){
   if(prev<k&&kmh>=k)marks[k]=(n-1+(k-prev)/(kmh-prev))/hz;
  }
  // Report transmitted power, not all the torque requested during a
  // traction-limited launch. Recover input torque before clutch overlap.
  const wheelKw=c.wheelTorque*c.v/(radius*1000);
  const inputNm=c.wheelTorque/(efficiency*c.transferRatio*shiftDelivery(c));
  const engineKw=inputNm*c.rpm*PI/30000;
  const dragKw=c.dragFactor*c.v**3/1000,rollKw=m*rolling(c)*c.v/1000;
  const f=studioFrame(c,n/hz);
  if(c.onDyno)f.engineTorque=null;
  frames.push({...f,engineKw:dyno?null:engineKw,wheelKw,lossKw:dyno?null:engineKw-wheelKw,
   dragKw,rollKw,netKw:wheelKw-dragKw-rollKw});
 }
 if(!marks[160])throw new Error('Pull did not reach target speed');
 return {hz,duration,setup,dyno,frames,marks,weather,record,rho,elapsed:marks[160]-marks[60],reference:record.seconds};
}

// Reproducible inputs for a scrub-able bench. Run the driving model with a
// new car per test. Never step the player's journey or discard their log.
export const maneuvers={
 brake:{name:'起步急刹',duration:9,focus:5.75,v:0},
 weave:{name:'连续变向',duration:7,focus:1.48,v:18},
 left:{name:'左轮过坎',duration:3,focus:1.04,v:10}
};
export function runBench(event='brake',setup='road',wet=false){
 const spec=maneuvers[event],frames=[];
 const c=resetDynamics({v:spec.v,x:0,y:0,z:0,yaw:0,steer:0,accel:0,gear:1});
 if(event==='left')c.bodyDistance=25;
 let start=0,stop=null,speed=0;
 const peaks={pitch:0,dive:0,roll:0,g:0,bump:0,load:0,grip:0};
 for(let i=0;i<=spec.duration*60;i++){
  const time=i/60;
  if(i>0){
   const t=(i-1)/60,brake=event==='brake',weave=event==='weave';
   if(brake&&i===277){start=c.bodyDistance;speed=c.v}
   const steer=weave&&t>.65&&t<5.45?.106*sin((t-.65)*PI/1.2):0;
   advanceVehicle(c,1/60,steer,+(brake&&t<4.6),+(brake&&t>=4.6),brake?null:0,wet,setup,event==='left'?'left':'flat');
   if(brake&&i>276&&!c.v&&stop===null)stop=c.bodyDistance-start;
  }
  const pitch=c.pitch*180/PI,roll=c.roll*180/PI;
  peaks.pitch=max(peaks.pitch,pitch);peaks.dive=max(peaks.dive,-pitch);
  peaks.roll=max(peaks.roll,abs(roll));peaks.g=max(peaks.g,abs(c.lateral)/g);
  peaks.bump=max(peaks.bump,abs(c.vertical)/g);peaks.load=max(peaks.load,...c.wheelLoad);
  peaks.grip=max(peaks.grip,...c.wheelSlip);
  // The studio camera tracks the chassis. Preserve orientation relative to
  // the surface and wheel motion, omit planar translation and heading.
  frames.push(studioFrame(c,time));
 }
 return {event,setup,wet,frames,peaks,stop,speed};
}

// Reproduce an actual pull through the gears. Initialising directly at
// 170 km/h would start in seventh and miss the high-rpm lift in fifth.
export function runLiftOff({speed=170,grade=0,setup='road'}={}){
 if(chassisSpec.id!=='2025'||![120,170].includes(speed)||abs(grade)>.03||!Number.isFinite(grade))
  throw new RangeError('Lift-off bench requires the 2025 DCT, 120 or 170 km/h and a grade within ±3%');
 const hz=60,duration=40,target=speed===170?120:100,frames=[];
 const c=resetDynamics({v:0,gear:1,x:0,y:0,z:0,yaw:0,steer:0,accel:0,grade});
 const step=gas=>advanceVehicle(c,1/hz,0,gas,0,null,false,setup,'flat');
 for(let n=0;c.v*3.6<speed;n++){
  if(n>=hz*40)throw new Error('Unable to reach lift-off speed');
  step(1);
 }
 // Remove at most one tick's overshoot to compare identical starting speeds.
 c.v=speed/3.6;c.rpm=wheelRpm(c.v)*c.transferRatio;
 const start=c.bodyDistance;
 let crossing=null;
 for(let i=0;i<=duration*hz;i++){
  if(i)step(0);
  const time=i/hz,distance=c.bodyDistance-start;
  if(!crossing&&c.v*3.6<=target)crossing={time,distance};
  // Only retain arrays needed by the studio. The road is shown in local axes.
  const {v,driveGear,rpm,steer,accel,pitch,roll,heave,modelId,throttle,braking,
    aeroN,rollingN,gradeN,overrunN,shiftPhase}=c;
  frames.push({time,x:0,z:0,yaw:0,gear:1,modelId,v,driveGear,rpm,steer,accel,pitch,roll,heave,
   bodyDistance:distance,throttle,braking,aeroN,rollingN,gradeN,overrunN,shiftPhase,
   wheelSpin:c.wheelSpin.slice(),wheelHeight:c.wheelHeight.slice(),wheelRoad:c.wheelRoad.slice(),
   wheelSlip:c.wheelSlip.slice(),wheelLoad:c.wheelLoad.slice(),wheelTravel:c.wheelTravel.slice()});
 }
 return {speed,target,grade,setup,duration,hz,crossing,frames};
}

// Timing inspired by the sine-with-dwell maneuver in 49 CFR 571.126 S7.9.
// Simulated road-wheel amplitude and surface are exploratory, not a
// regulatory test or a calibration of the production vehicle's ESC.
export function stabilityInput(time,scale=1,mirror=false){
 const hz=.7,t=time-.75,phase=t-clip(t-.75/hz,0,.5);
 const wave=phase>0&&phase<1/hz?sin(2*PI*hz*phase):0;
 return {steer:wave*(mirror?-1:1)*clip(scale,0,2)*.102/maxWheel,gas:0,brake:0};
}
export function runStability({esc=true,wet=true,setup='road',speed=80,scale=1,mirror=false}={}){
 const duration=5,hz=60,deg=180/PI,frames=[];
 speed=clip(speed,20,130);scale=clip(scale,0,2);
 const c=resetDynamics({x:0,y:0,z:0,yaw:0,steer:0,gear:1,v:speed/3.6,accel:0,
   escEnabled:esc,directSteer:true});
 c.friction=wet?.62:dryGrip;
 c.wheelGrip=c.wheelLoad.map(f=>c.friction*f);c.wheelLongGrip=c.wheelGrip.slice();
 const stats={peakSlip:0,peakYaw:0,peakUnder:0,peakOver:0,escTime:0,minSpeed:speed,
   finalHeading:0,finalOffset:0};
 for(let i=0;i<=duration*hz;i++){
  const time=i/hz,input=stabilityInput(time,scale,mirror);
  if(i)advanceVehicle(c,1/hz,input.steer,input.gas,input.brake,null,wet,setup,'flat');
  const speedKmh=hypot(c.v,c.sideSpeed)*3.6;
  stats.peakSlip=max(stats.peakSlip,abs(c.slipRatio)*deg);
  stats.peakYaw=max(stats.peakYaw,abs(c.yawRate)*deg);
  stats.peakUnder=max(stats.peakUnder,c.understeer);
  stats.peakOver=max(stats.peakOver,c.oversteer);
  stats.minSpeed=min(stats.minSpeed,speedKmh);
  if(c.escActive)stats.escTime+=1/hz;
  const frame={...c,time,input,speedKmh};
  for(const key in frame)if(Array.isArray(frame[key]))frame[key]=c[key].slice();
  frames.push(frame);
 }
 stats.finalHeading=abs(c.yaw)*deg;stats.finalOffset=c.x;
 return {esc,wet,setup,speed,scale,mirror,duration,frames,stats};
}

