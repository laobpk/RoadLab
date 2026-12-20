// Local coordinates in metres. The junction exit is s=0, direction of travel
// is -Z. Pose references are physical body centres, not the axle midpoint.
import {vehicleSpecs} from './drive_dynamics.js';
import {clamp,shift} from './drive_net.js';
import {contactGeometry} from './drive_sim.js';

export const splitHz=60,lane=3.6,nose=100;
export const splitDefaults=Object.freeze({seed:0,left:'close',right:'steady',assist:'off',lag:4.5,room:34,kmh:46.8});
export const splitChoices={
 left:{close:'加速收口',steady:'保持速度',yield:'减速让行'},
 right:{steady:'保持速度',yield:'主动让行',close:'加速跟进',contest:'见并线加速',empty:'辅路无车'},
 assist:{off:'不介入',early:'较早介入',late:'延迟介入'}
};
export const splitPolicies={direct:'直接向右并',check:'先复核再选',stop:'原车道减速',reserve:'提前留余量'};
export const splitSpec=vehicleSpecs['2025'];
const dt=1/splitHz,span=2.5,look=.55;
export const reserveModel=Object.freeze({look,observe:1.85,soft:2.8,hard:5.8,buffer:2.5});
const vehicle=(id,x,s,v,w=1.86,h=4.52)=>({id,type:'car',x,z:-s,v,yaw:0,width:w,length:h,brake:false});
const median=vehicle('median',0,nose+45,0,lane,90);
const extent=a=>.5*(Math.abs(Math.cos(a.yaw))*a.length+Math.abs(Math.sin(a.yaw))*a.width);
export const splitRoom=a=>nose+a.z-extent(a);
// Latest front-bumper position to START the remaining check. Integrate the
// gentle braking during the look first, then brake to a stop. This is only a
// longitudinal budget while still aligned with the fourth lane.
export function brakeReserve(v,room,remaining=look){
 const {buffer,soft,hard,observe}=reserveModel;
 const time=Math.min(Math.max(0,remaining),v/observe);
 const after=Math.max(0,v-observe*time),during=(v+after)*time*.5;
 const normal=buffer+during+after*after/(2*soft);
 const firm=buffer+during+after*after/(2*hard);
 return {normal,firm,margin:room-normal,hardMargin:room-firm,
  wait:v>.01?Math.max(0,room-normal)/v:null};
}
// A measured gap may vanish. Test a closing rear car accelerating for one
// second and holding its gained speed, independent of its assigned behaviour.
// null is an unobserved lane and [] is an observed, empty lane.
export function mergeReserve(ego,actors){
 if(!actors)return null;
 let margin=Infinity;
 for(const a of actors){
  const d=ego.z-a.z,dv=a.v-ego.v,h=span+.35;
  const extra=d<0?2.6*(h-.5):0;
  const least=Math.min(Math.abs(d),Math.sign(d)*(d+dv*h)-extra);
  margin=Math.min(margin,least-(a.length+ego.length)/2-4);
 }
 return margin;
}
// During a shift the rear corner clears the divider later than the centre.
// Use the actual swept body instead of an arbitrary fraction of the turn.
function laneLength(v){
 let length=0;
 for(let j=1;j<=span*splitHz;j++){
  const a={v};laneMove(a,1,j*dt);
  const r=(splitSpec.width*Math.cos(a.yaw)+splitSpec.length*Math.sin(a.yaw))/2;
  if(a.x-r>lane/2+.08)break;
  length=v*j*dt+(splitSpec.length*(Math.cos(a.yaw)-1)+splitSpec.width*Math.sin(a.yaw))/2;
 }
 return length+1;
}
function dynamics(seed){
 // Each draw is tied to the scene number, never to frame count or policy.
 let n=(seed|0)||1;
 const u=()=>(n=n*16807%2147483647)/2147483647;
 const pick=list=>list[Math.floor(u()*list.length)];
 u();u();
 return {
  left:pick(['close','steady','yield']),right:pick(['steady','contest','yield','close','empty']),
  assist:pick(['off','early','late']),lag:Math.round((2.2+u()*6.4)*10)/10,room:22+Math.floor(22*u()),
  delay:.26+.64*u(),gain:1.45+u()*1.05,reaction:.08+.18*u(),dv:u()*.94-.42
 };
}
export function splitConfig(options={}){
 const seed=clamp(Math.round(+options.seed||0),0,999999);
 const cfg={...splitDefaults,...(seed?dynamics(seed):{gain:2.1,delay:.46,reaction:.15,dv:0}),...options,seed};
 for(const [key,choices] of Object.entries(splitChoices))if(!Object.hasOwn(choices,cfg[key]))cfg[key]=splitDefaults[key];
 cfg.kmh=clamp(Math.round((Number(cfg.kmh)||46.8)*10)/10,32,60);
 cfg.room=clamp(Math.round(Number(cfg.room)||34),16,50);
 cfg.lag=clamp(+cfg.lag||4.5,1,12);
 return cfg;
}
function drive(a,acc){
 const v=Math.max(0,a.v+acc*dt);
 a.z-=(v+a.v)*.5*dt;a.brake=acc<-.4;a.v=v;
}
function glide(a,v){drive(a,clamp((v-a.v)/dt,-3.6,2.6))}
function laneMove(a,sign,time){
 const p=clamp(time/span,0,1),rate=sign*lane*30*p*p*(1-p)**2/span;
 a.x=sign*lane*p*p*p*(10+p*(-15+6*p));
 a.yaw=Math.atan2(rate,a.v);
}
function gapOpen(ego,actors){
 // This planner sees a snapshot after observation. It neither knows other
 // drivers' assigned profiles nor treats possible braking as available space.
 return actors.every(a=>{
  const d=ego.z-a.z,delta=a.v-ego.v;
  const nearest=Math.min(Math.abs(d),Math.sign(d)*(d+delta*(span+.35)));
  return nearest-(a.length+ego.length)/2>5.4;
 });
}
function contact(ego,cars){
 for(const a of cars){
  const hit=contactGeometry(ego,a);
  if(!hit)continue;
  const mid=k=>hit.patch.reduce((sum,p)=>sum+p[k],0)/hit.patch.length;
  const {x,z}=shift(ego,mid(1),mid(0));
  return {id:a.id,side:hit.side,other:contactGeometry(a,ego)?.side,x,z};
 }
 return null;
}
export function runSplit(options={},policy='direct'){
 if(!Object.hasOwn(splitPolicies,policy))throw Error('Unknown split policy');
 const config=splitConfig(options),speed=config.kmh/3.6,guard=policy==='reserve';
 const ego=vehicle('ego',0,0,speed,splitSpec.width,splitSpec.length);
 const queue=[vehicle('lead',-lane,27,11.25),vehicle('yellow',-lane,.5,11.25),vehicle('tail',-lane,-22,11.25)];
 const [lead,yellow,tail]=queue;
 const blue=config.right==='empty'?null:vehicle('blue',lane,-config.lag,speed+config.dv,1.93,4.8);
 const cars=[...queue,...(blue?[blue]:[]),median];
 const frames=[],events=[];
 const requested=Math.ceil((nose-config.room-ego.length/2)/speed*splitHz);
 let decision=requested,assessed=requested+Math.round(look*splitHz),early=false;
 let choice=null;
 const shiftRoom=laneLength(speed-reserveModel.observe*look);
 let leftWait=0,rightWait=0,risk=0,active=0,aeb=false,trigger=false;
 let action='approach',left='steady',right='steady',hit=null,peak=0,brake=null;
 function log(kind,frame){events.push({kind,frame})}
 function nearby(){
  // Adjacent vehicles respond to the same observed passing manoeuvre.
  // Changes in a counterfactual run can change their later response.
  const ahead=yellow.z-ego.z;
  if(!trigger&&ahead>3.6&&ahead<11&&Math.abs(ego.x-yellow.x)<4.5)trigger=true;
  if(trigger)leftWait+=dt;
  if(leftWait>=config.delay&&left!==config.left){
   left=config.left;log('left-'+left,frames.length);
  }
  let desired=11.25;
  if(left==='close')desired=15.9;
  if(left==='yield')desired=8.1;
  // The third-lane driver cannot accelerate through the car in front.
  const headway=yellow.z-lead.z-4.52;
  desired=Math.min(desired,lead.v+Math.max(0,(headway-6)*.5));
  const follow=yellow.v+Math.max(0,(tail.z-yellow.z-11)*.4);
  glide(lead,11.25);
  drive(yellow,clamp((desired-yellow.v)/dt,-2.35,config.gain));
  glide(tail,Math.min(11.25,follow));
  if(!blue)return;
  const back=blue.z-ego.z,side=blue.x-ego.x;
  const lateral=Math.tan(ego.yaw)*ego.v;
  // Press the opening on observed lateral motion in the stress case.
  // Braking assistance is still independent of this reaction.
  const contest=config.right==='contest';
  if(back>0&&back<14&&side<4.8&&(!contest||lateral>.35))rightWait+=dt;
  if(!aeb&&rightWait>=(contest?config.delay*.5:config.delay+.45)&&right!==config.right){
   right=config.right;log('right-'+right,frames.length);
  }
  const target=speed+config.dv+({steady:0,close:1.65,contest:2.25,yield:-2.6}[right]);
  // Generic cut-in brake model. Use measured relative position and
  // motion only. No future path, no timer tied to the ego decision.
  const clearance=side-blue.width/2-ego.width/2;
  const imminent=lateral>.35&&clearance<1.18*lateral&&side>0&&back>0&&
   back+(ego.v-blue.v)*.75<(ego.length+blue.length)/2+.9;
  risk=imminent?risk+dt:0;
  const delay=config.reaction+(config.assist==='late'?.52:0);
  if(!aeb&&config.assist!=='off'&&risk>=delay){
   aeb=true;active=.72;log('aeb',frames.length);
  }
  if(active>0){drive(blue,-5.6);active-=dt}
  else glide(blue,aeb?Math.min(blue.v,target):target);
 }
 for(let i=0;i<=22*splitHz;i++){
  const room=splitRoom(ego);
  // One tick of lead means we never wait until the first too-late sample.
  if(guard&&i<decision&&brakeReserve(ego.v,room).margin<=ego.v*dt){
   decision=i;assessed=i+Math.round(look*splitHz);early=true;log('early',i);
  }
  if(i===decision){
   log('decision',i);
   action=policy==='direct'?'right':(policy==='check'||guard)?'observe':'brake';
  }
  if(i===assessed&&action==='observe'){
   const rightSeen=blue?[blue]:[];
   choice={left:mergeReserve(ego,queue),right:mergeReserve(ego,rightSeen),length:room-shiftRoom};
   const leftOpen=guard?choice.left>0:gapOpen(ego,queue);
   const rightOpen=guard?choice.right>0:gapOpen(ego,rightSeen);
   const enough=guard?choice.length>=0:room>ego.v*span*.72+2;
   action=enough&&leftOpen?'left':enough&&rightOpen?'right':'brake';
   log('check-'+action,i);
  }
  hit=contact(ego,cars);
  const remaining=action==='approach'||action==='right'&&policy==='direct'?look:action==='observe'?(assessed-i)*dt:0;
  const reserve=hit||ego.v<.01||Math.abs(ego.x)>1e-8?null:brakeReserve(ego.v,room,remaining);
  if(reserve){
   reserve.left=mergeReserve(ego,queue);
   reserve.right=mergeReserve(ego,choice?(blue?[blue]:[]):null);
   reserve.looking=remaining;
  }
  if(hit)log('contact',i);
  frames.push({i,t:i*dt,ego:{...ego},queue:queue.map(a=>({...a})),blue:blue&&{...blue},hit,
   left,right,aeb:active>0,action,room,reserve});
  if(hit||ego.v<.01||-ego.z>nose+7)break;
  nearby();
  if(action==='brake'||action==='observe'){
   const need=ego.v**2/(2*Math.max(.0001,splitRoom(ego)-reserveModel.buffer));
   // A check costs time. The cautious branch starts slowing while looking.
   const decel=action==='observe'?reserveModel.observe:clamp(need,.1,reserveModel.hard);
   if(brake==null){brake=i;log('brake',i)}
   peak=Math.max(peak,decel);drive(ego,-decel);
  }else{
   drive(ego,0);
   if(action==='right'||action==='left'){
    laneMove(ego,action==='right'?1:-1,(i+1-(policy==='check'||guard?assessed:decision))*dt);
   }
  }
 }
 const end=frames.at(-1);
 const result=hit?(hit.id==='median'?'触及绿带':hit.id==='blue'?'与蓝车接触':'与黄车接触'):
  end.ego.v<.01?'原道停住':-end.ego.z<=nose+7?'推演超时':end.ego.x>lane/2?'进入辅路':end.ego.x< -lane/2?'进入主路':'推演结束';
 return {config,policy,frames,events,decision,assessed,requested,early,choice,brake,peak,hit,result,aeb};
}
// Keep the original three-way benchmark unchanged unless explicitly requested.
export const splitRuns=(options,includeReserve=false)=>Object.keys(splitPolicies).filter(k=>includeReserve||k!=='reserve').map(policy=>runSplit(options,policy));
