import {createSplit,initTemper} from './drive_split_ui.js';
import {createSightHud} from './drive_sight_hud.js';
import {makeNet,clamp} from './drive_net.js';
import {RoadTrip,cameraLimit} from './drive_sim.js';
import {navigation,nameOf,lengthText} from './drive_map.js';
import {createInput} from './drive_input.js';
import {roadContext,roadKey,roads} from './drive_styles.js';
import {createView} from './drive_view.js';
import {journeyPicker,currentJourney,mountainHud} from './drive_alpine.js';
import {lanesFromPixels,drawLanes} from './drive_lanes.js';
import {createFeedback} from './drive_feedback.js';
import {createShadow} from './drive_shadow.js';
import {createChassis} from './drive_chassis.js';
import {createContact} from './drive_contact.js';
import {createAudio,createSoundBench} from './drive_audio.js';
import {cueDrive,listeningRoom} from './drive_coast.js';
import {chassisSpec,dctRatios,finalDrives,selectChassis} from './drive_dynamics.js';
import {createGarage} from './drive_garage.js';
import {createTrial} from './drive_merge.js';
import {createMergeUI} from './drive_merge_ui.js';
import {createProving} from './drive_proving.js';
import {createBlindTrial} from './drive_blind.js';
import {createBlindUI} from './drive_blind_ui.js';
import {createOvertake,createPassTrial} from './drive_overtake.js';
import {createPace} from './drive_pace_ui.js';
import {createAhead} from './drive_ahead_ui.js';
import {selectWeather,isWetWeather,rainZones,rainDistance} from './drive_weather.js';
import {observeFront,rainDemo} from './drive_margin.js';
import {createMarginUI} from './drive_margin_ui.js';
import {visibilityFromPixels} from './drive_visibility.js';
import {rainPasser} from './drive_passing.js';

const $=id=>document.getElementById(id),DT=1/60;
const put=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text};
const clock=t=>[Math.floor(t/60),Math.floor(t)%60].map(n=>String(n).padStart(2,'0')).join(':');
const views=['chase','cabin','driver','air'],labels=['跟随','座舱','前视','俯视'];
const glyphs={left:'↰',right:'↱',straight:'↑',arrive:'◎'};
const turns={left:'左转',right:'右转',straight:'直行',arrive:'到达'};
const keys=new Set();
put('boot','正在构建湾岸路网…');
const net=makeNet();
put('boot','正在初始化驾驶输入…');
const input=createInput(),sightHud=createSightHud();
const results=$('sightResult');
for(const [k,label] of Object.entries({lift:'松油',brake:'制动',detected:'发现目标',through:'过线速度'})){
 const col=document.createElement('span'),value=document.createElement('b');
 col.textContent=label;value.id='pass-'+k;col.append(value);results.append(col);
}
const benchRoute=()=>({'#liftoff':'lift','#stop100':'stop100','#pull':'pull','#dyno':'dyno'})[location.hash];
const benchStart=benchRoute();
const labStart=location.hash==='#chassis'||!!benchStart;
// A link to a DCT experiment selects its test car for this tab only.
if(benchStart||['#squall','#margin','#raincam','#pace','#ahead'].includes(location.hash))selectChassis('2025');
const coastStart=location.hash==='#coast';
const mergeStart=location.hash==='#merge',blindStart=location.hash==='#blind';
const styleStart=location.hash==='#style';
const proofStart=location.hash==='#grip',passingStart=location.hash==='#passing';
// A matrix link reproduces the tested car without changing the saved garage.
if(passingStart&&['space','front'].some(key=>new URLSearchParams(location.search).has(key)))selectChassis('2025');
if(coastStart||mergeStart||proofStart||passingStart||blindStart||styleStart||['#sight','#turn'].includes(location.hash)){
 try{if(!localStorage.getItem('roadlab.03.model'))selectChassis('2025')}catch{selectChassis('2025')}
}
const offline=location.protocol==='file:';
const garageStart=['#garage','#champion','#soundcheck'].includes(location.hash);
const firstJourney=coastStart||mergeStart||proofStart||passingStart?'highway':labStart||garageStart||location.hash==='#t300'||(offline&&!location.hash)?'loop':currentJourney();
put('boot','正在准备行程和底盘…');
let trip=new RoadTrip(net,23,firstJourney),view,nav,idx=0,paused=false,last=0,acc=0,prev=0,manualSteer=0;
const feedback=createFeedback(),shadow=createShadow(net,startShadow);
const marginUI=createMarginUI(startMargin);
const chassis=createChassis(()=>trip,toast,feedback.recent);
const contact=createContact();
function openT300(){
 if(garage.modal())garage.close();
 if(chassis.modal())chassis.close();
 if(location.hash==='#t300')history.replaceState(null,'','#'+trip.expedition);
 input.openT300();
}
const bench=createSoundBench(()=>+$('soundVolume').value);
const garage=createGarage(()=>trip,toast,changed=>{
 if(changed)shadow.reset();
 prev=0;
},inStudio=>inStudio?input.openT300():openT300(),bench);
let measurements=[],densityBeforeShadow=null,densityBeforeRain=null;
function setSky(name,blend=false){
 $('sky').value=name;view.weather(name,blend);
}
function initWeather(){
 if(trip.rainCourse){
  if(densityBeforeRain==null){
   densityBeforeRain=$('density').value;
   $('density').value='0';
  }
 }else selectWeather(trip,$('sky').value);
 setSky(trip.weather);
}
function startShadow({solo,startS,speed}){
 densityBeforeShadow??=$('density').value;
 $('density').value='0';
 reset(false,'mountain',solo,true);
 const p=net.express.at(startS,1.85);
 Object.assign(trip.car,{x:p.x,y:p.y,z:p.z,yaw:p.yaw,grade:p.grade,roadS:startS,roadR:1.85,dir:1,v:speed});
 trip.navigate(31);history.replaceState(null,'','#mountain');prev=0;
 return trip;
}
let noteTimer,wasConnected=false,sensor=false,processing=false,due=0,rev=0,log=[],tick=0;
let observation=null,frames=[],tourIndex=-1;
let lanes=null,opticalDue=0;
let trial=null,suspended=null,countdown=0;
const mergeUI=createMergeUI(net,{start:startTrial,leave:leaveTrial,input,getTrip:()=>trip});
const proof=createProving({input,blind:openBlind,getTrip:()=>trip,pass:()=>openSpecial(true)});
const overtake=createOvertake({start:startTrial,leave:leaveTrial,grip:()=>openSpecial(false)});
function resumeLab(hash){
 last=prev=acc=0;
 if(location.hash===hash)history.replaceState(null,'','#'+trip.expedition);
 if(!trip.auto)pause(true);
}
const pace=createPace(net,()=>resumeLab('#pace'));
const ahead=createAhead(net,()=>resumeLab('#ahead'));
function openAhead(){
 if($('journeys').open)$('journeys').close();
 keys.clear();input.unarm();ahead.open();
}
function openPace(){
 if($('journeys').open)$('journeys').close();
 keys.clear();input.unarm();pace.open();
}
const blindUI=createBlindUI(net,{start:startTrial,leave:leaveTrial,recording:input.recording,getTrip:()=>trip,
 preview:(target,scene,angle)=>view.blindPreview(target,scene,angle),
 restore:()=>{view.weather($('sky').value);prev=last=acc=0}});
const split=createSplit({resume(){
 input.unarm();last=prev=acc=manualSteer=0;keys.clear();
 if(location.hash==='#split')history.replaceState(null,'','#'+trip.expedition);
 if(!trip.auto)pause(true);
}});
function openSplit(){
 if($('journeys').open)$('journeys').close();
 leaveTrial();keys.clear();input.unarm();split.open();
}
function openBlind(){
 if($('journeys').open)$('journeys').close();
 leaveTrial();blindUI.open();
}
function openSpecial(pass){
 if($('journeys').open)$('journeys').close();
 if(chassis.modal())chassis.close();
 leaveTrial();
 if(pass)overtake.open();else proof.open();
}
function startTrial(options){
 suspended??={trip,idx,paused,rate:$('rate').value,sky:$('sky').value,clean:document.body.classList.contains('clean')};
 input.unarm();document.body.classList.remove('clean');document.body.classList.add('merging');
 trip=options.crosswalk?new RoadTrip(net):new RoadTrip(net,34,'highway');
 trip.setup=suspended.trip.setup;trip.terrain=suspended.trip.terrain;
 trial=options.crosswalk?createBlindTrial(trip,options):options.pass?createPassTrial(trip,options):createTrial(trip,options);
 trial.styleSamples=0;
 countdown=trial.mode==='human'?2.5:0;
 put('readySpeed','准备接车　'+(trial.blind?trial.config.speed:120)+' km/h');
 $('mergeReady').hidden=!countdown;
 view.traffic.setEncounter(trial.update,trial.initial??[trial.actor],trip.car);
 $('rate').value='1';$('sky').value=trip.weather;view.weather(trip.weather);
 $('mergeBtn').textContent='切换场景';
 camera(trial.blind?'driver':'chase');pause(false);prev=last=manualSteer=0;rev++;hud();
}
function leaveTrial(){
 if(!suspended)return;
 if(trial?.styleSamples)input.flushSamples?.();
 const back=suspended;suspended=trial=null;
 countdown=0;$('mergeReady').hidden=true;
 view.traffic.setEncounter(null);trip=back.trip;
 $('rate').value=back.rate;$('sky').value=back.sky;view.weather(back.sky);
 document.body.classList.remove('merging');document.body.classList.toggle('clean',back.clean);
 $('mergeBtn').textContent='并线预判';camera(views[back.idx]);input.unarm();
 pause(back.paused||!trip.auto);prev=last=manualSteer=0;rev++;hud();
}
function openTrial(){
 if(trial?.blind)return openBlind();
 if(trial?.pass)return openSpecial(true);
 if($('journeys').open)$('journeys').close();
 leaveTrial();mergeUI.open();
}
function toast(msg){
 clearTimeout(noteTimer);put('message',msg);$('message').hidden=false;
 noteTimer=setTimeout(()=>$('message').hidden=true,2500);
}
function modal(){return ahead.modal()||pace.modal()||$('marginLab').open||split.modal()||blindUI.modal()||proof.modal()||overtake.modal()||mergeUI.modal()||input.modal()||chassis.modal()||garage.modal()||shadow.modal()||feedback.modal()||contact.modal()||$('map').open||$('options').open||$('journeys').open||$('coast').open}
function pause(on){
 paused=on;keys.clear();acc=0;
 $('veil').hidden=!paused;put('pause',on?'▶ 继续':'Ⅱ 暂停');
}
function navigate(id){
 shadow.reset();
 tourIndex=-1;
 trip.navigate(id);keys.clear();
 toast((trip.auto?'智驾导航 · ':'路线已更新 · ')+nameOf(net,id));
 nav.update();prev=0;
}
function reread(){
 $('stats').textContent='参与者 '+view.traffic.actors.length+'　转弯 '+trip.turns+'　变道 '+trip.shifts+'　接触 '+trip.contacts+'　红灯越线 '+trip.reds;
}
function syncStreet(){
 trip.sightKind=trip.expedition==='sight'?$('sightKind').value:null;
 const passer=trip.evidenceMode?.visual?rainPasser(net.express,trip.car):null;
 view.traffic.reset(+$('density').value,trip.expedition,trip.sightKind,passer);
}
function startMargin(config){
 leaveTrial();input.unarm();
 selectChassis('2025');
 reset(false,'squall',false,false,config);
 history.replaceState(null,'',config.visual?'#raincam':'#margin');
}
function reset(tour=false,key=null,solo=false,shadowRun=false,experiment=null){
 shadow.reset();contact.reset();measurements=[];
 if(!shadowRun&&densityBeforeShadow!==null){
  $('density').value=densityBeforeShadow;densityBeforeShadow=null;
 }
 tourIndex=tour?0:-1;
 const previous=trip;
 if(!tour&&key===null)experiment=previous.evidenceMode;
 trip=new RoadTrip(net,tour?net.places[0].node:23,tour?'city':key??previous.expedition);
 if(!trip.rainCourse&&densityBeforeRain!==null){
  if(shadowRun)densityBeforeShadow=densityBeforeRain;
  else $('density').value=densityBeforeRain;
  densityBeforeRain=null;
 }
 initWeather();
 if(experiment){
  trip.evidenceMode={...experiment};
  selectWeather(trip,experiment.weather);setSky(trip.weather);
  $('density').value='0';
 }
 $('density').disabled=!!experiment;
 trip.setup=previous.setup;trip.terrain=previous.terrain;
 if(!tour&&key===null&&trip.goal!==previous.goal)trip.navigate(previous.goal);
 if(solo)trip.toggle(false);
 syncStreet();
 tick=0;log=[];rev++;observation=null;frames=[];idx=0;view.camera(views[idx]);$('cam').firstChild.nodeValue='跟随 ';
 lanes=null;opticalDue=0;due=0;document.body.classList.remove('cabin');
 keys.clear();manualSteer=0;nav.update();prev=0;pause(false);reread();hud();
}
function toggle(){
 if(trip.auto)trip.toggle(false);
 else if(!trip.toggle(true))return toast('请先在正确方向的车道内停稳或向前行驶');
 toast(trip.auto?'智驾已接管 · F 切换人工':'人工驾驶 · 方向键或 WASD');
 prev=0;
}
function camera(next){
 if(trial?.blind&&trial.config.quiz&&typeof next!=='string')next=idx===1?'driver':'cabin';
 idx=typeof next==='string'?views.indexOf(next):(idx+1)%views.length;
 view.camera(views[idx]);$('cam').firstChild.nodeValue=labels[idx]+' ';
 document.body.classList.toggle('cabin',views[idx]==='cabin');
}
function gear(){
 if(Math.abs(trip.car.v)>.35)return toast('请先停车再换挡');
 if(trip.auto)trip.toggle(false);
 trip.car.gear*=-1;trip.car.v=0;
 toast(trip.car.gear===1?'D · 前进':'R · 倒车');
}
function rejoin(){
 if(trial)return openTrial();
 shadow.reset();
 trip.recover();keys.clear();toast('已复位到附近车道');
}
const roadNow=()=>trial||trip.rainCourse||trip.evidenceMode||shadow.active(trip)?'trial':roadContext(net.express,trip.car.roadS);
const wetNow=()=>isWetWeather($('sky').value);
const rainStrip=$('rainStrip');
for(let i=0;i<rainZones.length;i++){
 const bar=document.createElement('span');
 bar.className=rainZones[i].name;
 bar.style.flexGrow=String((rainZones[i+1]?.at??rainDistance)-rainZones[i].at);
 rainStrip.append(bar);
}
function weatherHud(){
 const w=trip.conditions;
 $('rainHud').hidden=!w||!!trial||!!trip.sight?.show;
 if($('rainHud').hidden)return;
 const r=w.route;
 rainStrip.hidden=!r;
 if(r)rainStrip.firstElementChild.style.left=clamp(r.x/rainDistance*100,0,100)+'%';
 put('rainName',w.label);
 const next=w.upcoming?Math.ceil(r.distance)+' m 后 · '+w.upcoming:
  w.hold?'暂缓超车':trip.time<w.holdUntil?'观察路况':w.film?'MC6 假设 +'+w.film+'%':'低附着';
 put('rainNext',next);
 put('rainPace',trip.auto?'智驾目标 '+Math.round(trip.target*3.6)+' km/h':'人工驾驶');
 put('rainGap','目标时距 '+(trip.margin?.headway??w.headway).toFixed(1)+' s');
}
function openStyle(){
 if(location.hash==='#style')history.replaceState(null,'','#'+trip.expedition);
 input.openStyle(roadNow(),wetNow());
}
function hud(){
 const c=trip.car,t=trip.next;
 weatherHud();
 marginUI.hud(trip);
 mergeUI.update(trip,trial?.pass||trial?.blind?null:trial);
 blindUI.update(trip,trial);
 $('sightChoices').hidden=!!trial||trip.expedition!=='sight';
 sightHud(!trial&&trip.sight?.show?trip.sight:null,!trip.auto);
 results.hidden=!!trial||!trip.approach;
 if(!results.hidden){
  for(const k of ['lift','brake','detected','through']){
   const v=trip.approach[k];put('pass-'+k,v==null?'—':v.toFixed(1)+(k==='through'?' km/h':' m'));
  }
 }
 overtake.update(trip,trial);
 const p=trip.passing;
 const motion=c.escActive?'ESC 介入':c.stability==='oversteer'?'车尾侧滑':c.stability==='understeer'?'前轮推头':!c.escEnabled?'ESC 已关闭':'';
 const passInfo=!trial&&p?.label?[p.label,p.reason||p.warning].filter(Boolean).join(' · '):'';
 $('controlHint').hidden=!(motion||passInfo);
 put('controlHint',[motion,passInfo].filter(Boolean).join('　'));
 const reaction=!trial&&$('temperOn').checked?view.traffic.temperStats().last:null;
 const showReaction=reaction&&trip.time>=reaction.time&&trip.time-reaction.time<2.8;
 $('temperHud').hidden=!showReaction;
 if(showReaction)put('temperHud',reaction.side+'侧邻车 · '+reaction.label);
 const w=input.wheelState();
 const section=roadNow(),wet=wetNow(),personal=input.installed(section,wet);
 $('style').title=(roads[section]??(section==='link'?'连接路段':'专项试验'))+' · '+(wet?'湿地':'干地')+
  (personal?' · 个人风格':section==='trial'?' · 专项参数':' · 默认风格');
 put('style',personal?'● 个人风格':'驾驶风格');
 put('wheel',w.connected?(w.waitingNeutral?'请回正':w.mode==='t300'?'● T300':'● 方向盘'):'方向盘');
 $('wheel').title=w.waitingNeutral?'请回正方向盘并松开两个踏板':w.enabled?(w.source==='windows'?'Windows':'浏览器')+' · '+(w.armed?'已就绪':'等待匹配设备'):'校准方向盘与踏板';
 chassis.hud(c);
 const m=trip.arrived?0:Math.max(0,t.s-trip.s+(t.action==='arrive'?0:17));
 put('routeName',(tourIndex<0?'前往 ':'巡游 '+(tourIndex+1)+'/'+net.places.length+' · ')+nameOf(net,trip.goal));
 put('direction',trip.arrived?'已到达':lengthText(m)+' '+turns[t.action]);
 put('road',t.c==null?net.name(t.a,t.b):net.name(t.b,t.c));
 put('glyph',glyphs[t.action]);
 mountainHud(trip,put,lengthText);
 put('destination',nameOf(net,trip.goal));put('remaining',lengthText(trip.remaining));
 put('speed',String(Math.round(Math.abs(c.v)*3.6)));
 put('limit',String(Math.round((trip.limit||16.67)*3.6)));
 const dct=c.modelId==='2025';
 put('gear',c.gear<0?'R':dct?'D'+Math.max(1,c.driveGear):'D');
 $('dctInfo').hidden=!dct;
 if(dct){
  put('rpm',Math.round(c.rpm/10)*10+' rpm');
  put('ratio',(c.shiftPhase?'换挡 ': '总比 ')+Math.abs(c.totalRatio).toFixed(2));
 }
 put('time',clock(trip.time));put('distance',(trip.meters/1000).toFixed(2)+' km');
 put('contacts','接触 '+trip.contacts);
 put('driver',trip.auto?'智驾中':'人工驾驶');
 updateSoundHud();
 put('decision',trip.collision?'发生接触':trip.action);
 if(sensor)put('laneState',trip.optical?'视觉参与转向':lanes?.confidence>=.64?'黄白线 '+Math.round(lanes.confidence*100)+'%':'未锁定黄白线');
 $('light').style.background=trip.collision?'#ff6749':trip.auto?'#66f1d2':'#ffc269';
 // Coasting and accelerating in reverse can both make c.accel negative.
 const pedal=c.braking>1e-6?'brake':c.throttle>1e-6?'gas':Math.abs(c.v)*3.6<.5?'idle':'lift';
 const fraction=pedal==='brake'?c.braking:pedal==='gas'?c.throttle:0;
 const percent=Math.round(fraction*100);
 const label=pedal==='brake'?'制动':pedal==='gas'?'油门':pedal==='idle'?'停车':'松油滑行';
 put('pedalState',fraction?label+' '+(percent||'<1')+'%':label);
 $('pedals').dataset.mode=pedal;
 $('power').style.width=fraction*100+'%';
 $('auto').firstChild.nodeValue=trip.auto?'人工接管 ':'开启智驾 ';
 nav.update();
}
function step(dt,pad){
 const steer=+keys.has('d')-keys.has('a');
 manualSteer+=clamp(steer-manualSteer,-dt*3.6,dt*3.6);
 const ctrl={steer:Math.abs(manualSteer)>Math.abs(pad.steer)?manualSteer:pad.steer,
   gas:keys.has('w')?1:pad.gas,brake:keys.has('s')||keys.has(' ')?1:pad.brake};
 if(trip.auto&&(ctrl.brake>.03||ctrl.gas>.06||Math.abs(ctrl.steer)>.07))toggle();
 const was=trip.arrived,contacts=trip.contacts;
 view.traffic.update(dt,trip.time,trip.car);
 if(!trial&&sensor&&$('assist').checked)ctrl.camera=observation;
 if(!trial&&sensor&&$('optical').checked)ctrl.lanes=lanes;
 const road=roadNow(),context=Object.hasOwn(roads,road)?
  (['water','storm'].includes(trip.weather)?'adverse':roadKey(road,trip.wet)):road;
 const profile=trial?.config.profile||input.profile(road,trip.wet);
 if(!trial)trip.car.escEnabled=$('escEnabled').checked;
 if(!trial)shadow.before(trip,ctrl,profile);
 trip.tick(dt,view.traffic.actors,ctrl,profile);
 if(trip.rainCourse&&trip.weather!==$('sky').value)setSky(trip.weather,true);
 if(!trial)shadow.after(trip);
 feedback.update(trip,dt,true);
 const c=trip.car;
 // A physical rim follows its own angle even when speed-sensitive steering
 // limits the tyre angle. Keep the virtual rack for keyboard and autopilot.
 c.handwheelDeg=!trip.auto&&Math.abs(manualSteer)<=Math.abs(pad.steer)?pad.handwheelDeg:null;
 const sampled=!trial?.blind&&input.sample(dt,{...ctrl,context,manual:!trip.auto&&c.gear===1,x:c.x,z:c.z,time:trip.time,speed:c.v,
   accel:c.accel,gap:trip.gap,limit:trip.limit,yawRate:c.yawRate,turning:trip.turning||Math.abs(c.yawRate)>.12,collision:trip.collision});
 if(trial){
  if(sampled)trial.styleSamples++;
  if(trial.after(ctrl)){
   input.flushSamples?.();
   if(trial.blind)blindUI.finish(trial.finish());else if(trial.pass)overtake.finish(trial.finish());else mergeUI.finish(trial.finish(),trial.styleSamples);
   keys.clear();input.unarm();prev=0;
  }
  return;
 }
 if(trip.contacts>contacts){
  contact.record(trip);
  const impact=trip.lastContact,type={car:'车辆',bike:'骑行者',ped:'行人'}[impact?.type]||'目标';
  toast('刚才'+(impact?.side||'')+'接触'+type+' · 点接触数复盘');
 }
 if(trip.arrived&&!was){
  const place=nameOf(net,trip.goal);
  if(tourIndex>=0&&tourIndex+1<net.places.length){
   trip.navigate(net.places[++tourIndex].node);
   toast('已抵达 '+place+' · 下一站 '+nameOf(net,trip.goal));
  }else if(tourIndex>=0)toast('巡游完成 · '+lengthText(trip.meters)+' · 接触 '+trip.contacts);
  else toast('已抵达 '+place+' · 按 M 选择下一站');
 }
 if(tick++%12===0){
  const w=trip.conditions;
  log.push([trip.time,c.x,c.z,c.yaw,c.v,c.accel,c.steer,trip.auto,trip.action,trip.gap,trip.goal,c.y,c.grade,c.lateral,c.roadS,c.roadR,trip.limit,trip.optical,context,
    trip.sight?.show?{room:trip.sight.room,occluded:trip.sight.blind,cover:trip.sight.cover,lift:trip.sight.lift,
     state:trip.sight.label,subject:trip.sight.subject?.type??null,wet:trip.sight.wet,night:trip.sight.night}:null,
    {name:trip.weather,film:w?.film||0,grip:c.friction,headway:trip.margin?.headway??w?.headway??profile.headway,
     ceiling:w?.ceiling??trip.limit,cruise:trip.margin?.cruise??w?.cruise??trip.limit*profile.cruise,target:trip.auto?trip.target:null,
     preview:w?.preview??false,ahead:w?.upcoming?w.route.distance:null,hold:!!(w?.hold||trip.margin?.hold),
     margin:trip.margin??undefined,coastRequested:trip.coastRequested,
     weatherDecel:w?.assist??0}]);
  measurements.push([trip.time,trip.setup,trip.terrain,trip.wet,c.pitch,c.roll,c.heave,c.vertical,c.alignTorque,
   c.wheelLoad.slice(),c.wheelTravel.slice(),c.wheelSlip.slice(),c.wheelRoad.slice(),c.modelId,c.driveGear,c.rpm,c.totalRatio,c.transferRatio,c.wheelTorque,c.shiftPhase,
   c.throttle,c.braking,c.aeroN,c.rollingN,c.gradeN,c.overrunN]);
  if(log.length>18000){log.splice(0,100);measurements.splice(0,100)}
 }
}
const vision=g=>{
 const raw=document.createElement('canvas');raw.width=640;raw.height=360;
 const ctx=raw.getContext('2d',{willReadFrequently:true});
 const still=document.createElement('canvas');still.width=640;still.height=360;
 return async(img,serial,now,watch,capture)=>{
  const time=trip.time;
  ctx.drawImage(img,0,0);
  switch($('lens').value){
   case 'cover':ctx.fillStyle='#0b1420';ctx.fillRect(320,98,320,150);break;
   case 'blur':
    ctx.globalAlpha=.14;
    for(let x=-9;x<=9;x+=2)ctx.drawImage(img,x,0);
    ctx.globalAlpha=1;break;
   case 'glare':{
    const glow=ctx.createRadialGradient(355,117,1,355,117,215);
    glow.addColorStop(0,'#ffeecaff');glow.addColorStop(1,'#fff2c200');
    ctx.fillStyle=glow;ctx.fillRect(0,0,640,360);break;
   }
  }
  const pixels=ctx.getImageData(0,0,640,360);
  if(watch){
   observeFront(trip,visibilityFromPixels(pixels));
   marginUI.frame(raw);
  }
  if(!capture)return;
  const reading=lanes={time,...lanesFromPixels(pixels.data,trip.car.v)};
  if(processing||now<due)return;
  processing=true;due=now+320;
  still.getContext('2d').drawImage(raw,0,0);
  g.drawImage(still,0,0);drawLanes(g,reading);
  try{
   if(offline){
    put('inference','离线 · 车道线');put('detections','目标检测需 RoadLab.cmd');
    return;
   }
   const res=await fetch('/drive/infer',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({image:raw.toDataURL('image/jpeg',.9).split(',')[1]})});
   const d=await res.json();if(!res.ok)throw Error(d);
   if(!sensor||serial!==rev)return;
   observation={time,limit:cameraLimit(d.boxes)};
   frames.push({...observation,delivered:trip.time,boxes:d.boxes,ms:d.ms,enabled:$('assist').checked,
    lineScore:reading.confidence,lineSteer:reading.steer});
   if(frames.length>3600)frames.shift();
   g.drawImage(still,0,0);drawLanes(g,reading);
   for(const [l,t,r,b,conf,name] of d.boxes){
    g.strokeStyle='#70ffd2';g.lineWidth=2.5;g.strokeRect(l,t,r-l,b-t);
    g.font='bold 20px Microsoft YaHei';
    const caption=name+' '+Math.round(conf*100)+'%',w=g.measureText(caption).width;
    const x=Math.min(l,630-w),y=Math.max(0,t-28);
    g.fillStyle='#041715d9';g.fillRect(x,y,w+10,28);
    g.fillStyle='#84ffce';g.fillText(caption,x+4,y+21);
   }
   put('inference','YOLOX · '+Math.round(d.ms)+' ms');
   put('detections',d.boxes.length+' 个检测框');
  }catch(e){
   if(serial===rev){put('inference','推理不可用');put('detections',e.message.slice(0,45));due=performance.now()+4000}
  }finally{processing=false}
 };
};
const recognize=vision($('rgb').getContext('2d'));
// The only output is a user-initiated Web Audio mix. The garage is separate.
let audio,pendingAudio,acoustics,wasInGarage=false,openCoast;
const engine=$('engineVoice'),pane=$('soundWindow'),sound=$('sound');
function applyBalance(){
 // With engine disabled use the normal environment level, even if a
 // previous engine-only comparison left the balance at its right stop.
 const solo=engine.value==='off';
 $('soundBalance').disabled=solo;
 audio?.setBalance(solo?65:+$('soundBalance').value);
}
async function enableAudio(){
 if(!audio){
  pendingAudio??=createAudio(undefined,net.express);
  try{audio=await pendingAudio}finally{pendingAudio=null}
 }else await audio.resume();
 applyBalance();audio.setVolume(+$('soundVolume').value);
}
function updateSoundHud(){
 const el=$('ear');
 el.hidden=!sound.checked||!audio||sensor;
 if(el.hidden)return;
 const a=acoustics,inside=idx===1||idx===2;
 const zone=!a?'待机':a.tunnel>.5?'隧道回声':a.deck>.5?(a.flat?'平整桥面':'桥面接缝'):
  Math.abs(a.wall)>.45?(a.wall<0?'左侧岩壁':'右侧岩壁'):a.roadType;
 put('soundZone',zone);
 put('paneState',!inside?'进座舱':+pane.value?'关窗':'开窗');
 const bars=$('vu').children;
 audio.levels().forEach((v,i)=>{bars[i].style.transform='scaleX('+v+')'});
}
function windowSwitch(){
 if(!sound.checked)return toast('先在设置里打开发动机声与路噪，或按 B 试听');
 if(idx!==1&&idx!==2)camera('cabin');
 pane.value=+pane.value?'0':'100';pane.oninput();
 toast(+pane.value?'座舱 · 车窗已打开':'座舱 · 车窗已关闭');
}
async function startCoast(route){
 await enableAudio();
 if(!$('coast').open)return;
 $('coast').close();input.unarm();sound.checked=true;
 reset(false,route.journey);
 cueDrive(trip,route);
 selectWeather(trip,route.weather);
 $('rate').value='1';$('sky').value=route.weather;view.weather(route.weather);
 pane.value='0';pane.oninput();camera(route.view);
 history.replaceState(null,'','#'+route.journey);
 prev=0;last=0;acc=0;nav.update();hud();
}
function loop(now){
 const dt=last?Math.min((now-last)/1000,.15):0;last=now;
 // A rev test must not turn into a moving start with the pedal held down.
 if(wasInGarage&&!garage.modal())input.unarm();
 wasInGarage=garage.modal();
 const pad=input.read();
 if(proof.modal())proof.tick(dt,pad);
 if(!modal()&&!document.hidden)for(const action of pad.actions){
  if(action==='pause')pause(!paused);
  else if(action==='camera')camera();
  else if(!paused&&action==='toggle')toggle();
  else if(!paused&&action==='recover')rejoin();
 }
 // Input dialogs suppress live controls. Check for a real disconnect on return.
 if(!input.modal()&&pad.connected!==wasConnected){
  wasConnected=pad.connected;
  if(!pad.connected&&!trip.auto)pause(true);
 }
 if(countdown>0&&!paused&&!modal()&&!document.hidden){
  countdown=input.wheelState().waitingNeutral?Math.max(1,countdown):Math.max(0,countdown-dt);
  $('mergeReady').querySelector('b').textContent=Math.ceil(countdown);
  $('mergeReady').hidden=!countdown;
  if(!countdown)last=acc=0;
 }
 const stopped=paused||modal()||document.hidden||countdown>0;
 if(garage.modal())bench.tick(pad);
 if(stopped){keys.clear();manualSteer=0;acc=0;feedback.update(trip,0,false)}
 if(!stopped){
  acc+=dt*Number($('rate').value);
  while(acc>=DT&&!modal()){
   const count=trip.contacts;
   step(DT,pad);acc-=DT;
   // Present the first overlap even when fast-forwarding or dropping frames.
   if(trip.contacts>count){prev=0;acc=0;break}
  }
 }
 // Follow the completed DCT step, including any gear change in this frame.
 acoustics=audio?.update(trip.car,!stopped&&!modal()&&sound.checked,trip.wet,undefined,
  {exterior:idx===0||idx===3,terrain:trip.terrain,traffic:trial?.blind?[]:view.traffic.actors,
   wheelbase:chassisSpec.wheelbase,engine:engine.value,window:+pane.value/100,
   view:views[idx],rainIntensity:trip.conditions?.levelRain,rate:+$('rate').value});
 const capture=!trial&&sensor&&!stopped&&(now>=due&&!processing||$('optical').checked&&trip.time>=opticalDue);
 const watch=trip.evidenceMode?.visual&&!stopped&&(!trip.eye||trip.time-trip.eye.time>=.16);
 if(!blindUI.modal()&&(!stopped||!prev)){
  const img=view.draw(trip,dt,capture||watch,!trial?.blind&&$('line').checked&&!document.body.classList.contains('clean'));
  if(img){if(capture)opticalDue=trip.time+.08;recognize(img,rev,now,watch,capture)}
 }
 if(now-prev>75||!prev){hud();prev=now}
 requestAnimationFrame(loop);
}
function events(){
 const header=document.querySelector('header');
 new ResizeObserver(()=>document.body.style.setProperty('--header-height',header.offsetHeight+'px')).observe(header);
 if(offline){
  $('assist').disabled=true;
  $('assist').parentElement.title='目标识别需要从 RoadLab.cmd 启动';
  document.querySelector('.brand').href='#loop';
  for(const link of $('options').querySelectorAll('a'))link.hidden=true;
 }
 openCoast=listeningRoom(startCoast);
 $('coast').addEventListener('close',()=>{
  if(location.hash==='#coast')history.replaceState(null,'','#'+trip.expedition);
 });
 journeyPicker(net,(key,solo)=>{
  if($('coast').open)$('coast').close();
  if(garage.modal())garage.close();
  if(chassis.modal())chassis.close();
  reset(false,key,solo);
  toast(solo?'人工驾驶 · F 开启智驾':key==='squall'?'沿途雨势自动变化 · F 人工接管':'智驾已开启 · F 人工接管');
 },()=>{
  const bench=benchRoute();
  if(bench&&chassisSpec.id!=='2025')return toast('请在 03 车库选择 2025 冠军版，再打开底盘实验室');
  if(bench||!chassis.modal())chassis.open(bench);
 },garage.open,openT300,openCoast,openTrial,()=>{
  if(pace.modal()&&location.hash!=='#pace')pace.close();
  if(ahead.modal()&&location.hash!=='#ahead')ahead.close();
  if($('marginLab').open)$('marginLab').close();
  if(split.modal()&&location.hash!=='#split')split.close();
  if(blindUI.modal()&&location.hash!=='#blind')blindUI.close();if(proof.modal())proof.close();overtake.close();mergeUI.close();leaveTrial();
 },()=>openSpecial(false),()=>openSpecial(true),openBlind,openStyle,openSplit,
  rain=>rain?startMargin(rainDemo):marginUI.open(),openPace,openAhead);
 $('splitTrip').onclick=openSplit;
 const refreshTemper=initTemper(view.traffic);
 $('blindTrip').onclick=openBlind;
 $('sightRepeat').onclick=()=>{
  if(!trial&&trip.expedition==='sight'){
   const oldView=views[idx];
   reset(false,'sight',!trip.auto);camera(oldView);input.unarm();
  }
 };
 $('sightKind').onchange=()=>toast('点「重跑」从同一起点体验所选场景');
 $('proveBtn').onclick=$('proveTrip').onclick=()=>openSpecial(false);
 $('passTrip').onclick=()=>openSpecial(true);
 $('paceTrip').onclick=openPace;
 $('aheadTrip').onclick=openAhead;
 $('mergeBtn').onclick=$('mergeTrip').onclick=openTrial;
 $('endTrial').onclick=leaveTrial;
 $('garage').onclick=garage.open;
 $('nav').onclick=$('mapBtn').onclick=()=>nav.open();
 $('cam').onclick=camera;$('auto').onclick=toggle;
 $('wheel').onclick=input.openWheel;$('style').onclick=openStyle;
 $('chassis').onclick=chassis.open;$('shadow').onclick=()=>shadow.open();
 $('feedback').onclick=()=>{$('options').close();feedback.open()};
 $('pause').onclick=()=>pause(!paused);$('resume').onclick=()=>pause(false);
 $('sky').onchange=()=>{
  if(trial)return setSky(trip.weather);
  if(trip.rainCourse)toast('已切换为固定天气 · 重新选择高速阵雨可恢复沿途变化');
  selectWeather(trip,$('sky').value);
  setSky(trip.weather);prev=0;
 };
 $('lens').onchange=()=>{rev++;lanes=null;observation=null;opticalDue=due=0};
 $('t300').onclick=()=>{$('options').close();openT300()};
 const balance=$('soundBalance');
 try{
  const saved=localStorage.getItem('roadlab.audio.voice');
  if(['idle','off','full'].includes(saved))engine.value=saved;
 }catch{}
 engine.onchange=()=>{
  applyBalance();
  try{localStorage.setItem('roadlab.audio.voice',engine.value)}catch{}
 };
 pane.oninput=()=>put('windowValue',+pane.value?pane.value+'%':'关闭');
 $('windowKey').onclick=windowSwitch;
 $('markAudio').onclick=async()=>{
  if(audio&&sound.checked)toast(await audio.saveMark());
  else toast('打开行驶声音后，可按 J 保存最近 8 秒');
 };
 applyBalance();
 try{balance.value=localStorage.getItem('roadlab.audio.balance')??65}catch{}
 balance.oninput=()=>{
  applyBalance();
  put('balanceValue',balance.value);
  try{localStorage.setItem('roadlab.audio.balance',balance.value)}catch{}
 };
 put('balanceValue',balance.value);
 const volume=$('soundVolume');
 try{volume.value=localStorage.getItem('roadlab.audio.volume')??75}catch{}
 volume.oninput=()=>{
  audio?.setVolume(+volume.value);
  put('volumeValue',volume.value+'%');
  try{localStorage.setItem('roadlab.audio.volume',volume.value)}catch{}
 };
 put('volumeValue',volume.value+'%');
 sound.onchange=async()=>{
  if(!sound.checked){audio?.update(trip.car,false);updateSoundHud();return}
  try{await enableAudio()}
  catch(e){sound.checked=false;toast('音频初始化失败')}
 };
 $('settings').onclick=()=>{reread();refreshTemper();$('options').showModal()};
 $('closeSettings').onclick=()=>$('options').close();
 $('quality').onchange=()=>view.quality(+$('quality').value);
 $('density').onchange=()=>{densityBeforeShadow=null;reset()};
 $('tour').onclick=()=>{
  $('map').close();reset(true);history.replaceState(null,'','#city');toast('湾岸巡游 · 第一站 '+net.places[0].name);
 };
 $('recover').onclick=()=>{rejoin();$('options').close()};
 $('new').onclick=()=>{reset();$('options').close()};
 $('save').onclick=()=>{
  const snapshot={schema:'roadlab.bay.2',expedition:trip.expedition,hz:5,columns:['t','x','z','yaw','speed','accel','steer','auto','action','gap','goal','y','grade','lateral','roadS','roadR','limit','optical','styleContext','crosswalk','conditions'],sightKind:trip.sightKind??null,approach:trip.approach,
   vehicle:{...chassisSpec,...(chassisSpec.id==='2025'?{dctRatios,finalDrives,ratioOrder:['R',1,2,3,4,5,6,7]}:{})},
   trafficResponses:view.traffic.temperStats(),ticks:log,vision:frames,events:trip.events,meters:trip.meters,turns:trip.turns,changes:trip.shifts,redCrossings:trip.reds,contacts:trip.contacts,
   weather:$('sky').value,evidenceMode:trip.evidenceMode,profile:trial?.config.profile||input.profile(roadNow(),wetNow()),styles:input.currentStyles(),density:+$('density').value,route:trip.route.ids,
   chassis:{hz:5,order:['FL','FR','RL','RR'],columns:['t','setup','terrain','wet','pitchRad','rollRad','heaveM','verticalMps2','alignNm','loadN','travelM','utilization','roadM','modelId','driveGear','rpm','totalRatio','transferRatio','wheelTorqueNm','shiftPhase',
    'throttle','braking','aeroN','rollingN','gradeN','overrunN'],ticks:measurements},
   tour:tourIndex<0?null:{index:tourIndex,stops:net.places.map(p=>p.node)}};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot)],{type:'application/json'}));
  a.download='roadlab-bay-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 $('vision').onclick=()=>{
  sensor=!sensor;rev++;due=0;observation=null;lanes=null;opticalDue=0;
  $('monitor').hidden=!sensor;$('vision').classList.toggle('on',sensor);
 };
 for(const b of document.querySelectorAll('[data-key]')){
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);keys.add(b.dataset.key)};
  b.onlostpointercapture=b.onpointerup=b.onpointercancel=()=>keys.delete(b.dataset.key);
 }
 const translate=e=>({ArrowLeft:'a',ArrowRight:'d',ArrowUp:'w',ArrowDown:'s',Space:' '})[e.code]||e.key.toLowerCase();
 window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||modal())return;
  const k=translate(e);
  if(![' ','a','s','d','w','p','f','c','q','m','r','h','t','v','b','g','j','n','l','o','x','escape'].includes(k))return;
  if(!trial&&k==='escape')return;
  e.preventDefault();
  if(e.repeat)return;
  if(k==='x')return trial?.blind?leaveTrial():!trial&&openBlind();
  if(k==='n'||k==='escape')return trial?leaveTrial():openTrial();
  if(!trial&&(k==='l'||k==='o'))return openSpecial(k==='o');
  if(trial&&['q','m','r','t','v','b'].includes(k))return;
  if(k==='h'){
   if(document.body.classList.toggle('clean'))toast('按 H 恢复界面和引导线');
   prev=0;return;
  }
  if(k==='p')return pause(!paused);
  if(k==='b')return openCoast();
  if(k==='g')return windowSwitch();
  if(k==='j')return $('markAudio').click();
  if(k==='t')return chassis.toggle();
  if(k==='v')return chassis.open(true);
  if(k==='m')return nav.open();
  if(paused)return;
  if(k==='f')return toggle();
  if(k==='c')return camera();
  if(k==='q')return gear();
  if(k==='r')return rejoin();
  keys.add(k);
 });
 window.addEventListener('keyup',e=>keys.delete(translate(e)));
 window.addEventListener('blur',()=>{keys.clear();audio?.update(trip.car,false);pause(true)});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){audio?.update(trip.car,false,false);pause(true)}});
 window.addEventListener('resize',()=>{view.resize();prev=0});
}
put('boot','正在初始化 WebGL 2 和三维场景…');
view=createView($('drive'),net);
initWeather();
if(['turn','sight','squall'].includes(trip.expedition))syncStreet();
put('boot','正在绘制第一帧…');
nav=navigation(net,()=>trip,view.traffic.actors,navigate);
events();view.draw(trip,0);hud();
if(location.hash==='#margin')marginUI.open();
if(location.hash==='#pace')openPace();
if(location.hash==='#ahead')openAhead();
if(location.hash==='#raincam')startMargin(rainDemo);
if(labStart)chassis.open(benchStart);
if(coastStart)openCoast();
if(mergeStart)openTrial();
if(blindStart)openBlind();
if(location.hash==='#split')openSplit();
if(styleStart)openStyle();
if(proofStart||passingStart)openSpecial(passingStart);
if(garageStart)garage.open();
if(location.hash==='#t300')openT300();
requestAnimationFrame(loop);
$('load').hidden=true;

