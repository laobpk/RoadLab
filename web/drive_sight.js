import {axes,shift} from './drive_net.js';

// Segment / oriented rectangle. A blocker behind the observer or beyond
// the target has no effect. All sensors and blockers here are at road level.
export function obscured(from,to,van){
 const a=axes(van,from),b=axes(van,to);
 let lo=0,hi=1;
 for(const [k,h] of [['r',van.width/2],['s',van.length/2]]){
  const d=b[k]-a[k];
  if(Math.abs(d)<1e-9){if(Math.abs(a[k])>h)return false;continue}
  const u=(-h-a[k])/d,v=(h-a[k])/d;
  lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
  if(lo>hi)return false;
 }
 return true;
}
export function getCrossing(net){
 return net.on(13,14,121.075,1.8);
}
export function crossingActors(origin,person,openView=false){
 const van={...shift(origin,-4.7,3.6),id:'delivery',type:'car',van:true,
  v:0,y:0,width:2.18,length:6,height:2.85,grade:0};
 const actors=[openView?{...shift(origin,-4.7,3.6),id:'zebra',type:'marking',y:0}:van];
 if(person){
  const ride=person.type==='bike';
  actors.push({...shift(origin,0,person.r),id:'crossing',type:person.type,yaw:origin.yaw-Math.PI/2,
   v:person.v,y:0,width:ride?.66:.55,length:ride?1.8:.52,height:ride?1.68:1.8});
 }
 return actors;
}

// A repeatable kerbside stop on the normal street graph. Only traffic
// advances the scripted walker. The driving policy never sees the clock,
// the variant, the person's starting time or the future path.
export function deliveryScene(net,variant){
 const origin=getCrossing(net),bike=variant==='bike';
 const person=variant==='ped'||bike?{type:variant,r:bike?3.76:4.25,v:0}:null;
 const actors=crossingActors(origin,person,variant==='clear');
 return {actors,update(t){
  if(!person)return;
  const speed=bike?3.45:1.8,h=Math.max(0,t-(bike?10.1:9.1)),ramp=bike?1.2:.6;
  const d=h<ramp?h*h/(2*ramp):h-ramp/2;
  const r=Math.max(-12.9,person.r-speed*d);
  Object.assign(actors[1],shift(origin,0,r),{yaw:origin.yaw-Math.PI/2,
   v:r<=-12.9?0:speed*Math.min(1,h/ramp),y:r< -9.5?.14:0});
 }};
}

// City crossing controller. Inspect the zebra on the incoming arm, with
// a second mid-block stripe on the optional delivery street. Coordinates
// of detected objects and the entry point are relative to the ego lane.
export function createStreetSight(){
 let key,clearFor,hadBlind,ages,side;
 function reset(){
  key=null;clearFor=Infinity;hadBlind=false;ages=new Map();side=1;
 }
 reset();
 function observe(net,turn,c,near,dt,wet,weather,delivery){
  if(c.roadS!=null||c.gear<0||turn.a>=30||turn.b>=30){if(key!=null)reset();return null}
  const night=weather==='night'||weather==='wetnight';
  // Use a longer approach for wet/night conditions and for higher speed.
  // At 60 km/h the car has room for a distinct coasting phase.
  const horizon=Math.min(70,Math.max(night&&wet?68:wet?62:night?56:52,c.v*3.3));
  let origin,mid=false;
  if(delivery&&turn.a===13&&turn.b===14){
   const z=getCrossing(net);
   if(axes(z,c).s<2){origin=shift(z,0,-1.8);mid=true}
  }
  if(!mid)origin=net.on(turn.a,turn.b,net.length(turn.a,turn.b)-11);
  const pose=axes(origin,c),cos=Math.cos(c.yaw-origin.yaw);
  const room=-pose.s-(c.length/2+c.centerForward)*cos;
  const id=mid?'mid':turn.a*30+turn.b;
  if(room>horizon||room< -4.5||pose.r<-.8||pose.r>7.8||cos<.79){
   if(key!=null)reset();
   return null;
  }
  if(key!==id){reset();key=id}
  const eye=shift(c,.6,-.26),cars=[],targets=[];
  for(const {o,slowing} of near){
   if(o.express||Math.abs(o.y||0)>.5)continue;
   const p=axes(origin,o);
   if(o.type==='car'){
    // Adjacent slow or parked vehicles can mask either end. A lead
    // vehicle is handled by following, not counted as a second kerb.
    if(p.s<pose.s-2||p.s>1.2||Math.abs(p.r)>8.2||Math.abs(p.r-pose.r)<1.95||
       Math.abs(Math.cos(o.yaw-origin.yaw))<.8||(o.height??1.49)<1.15)continue;
    cars.push({o,slowing,...p});
   }else if((o.type==='ped'||o.type==='bike')&&Math.abs(p.s)<2.05&&Math.abs(p.r)<10){
    targets.push({o,...p});
   }
  }
  // Look into both entrances, not at an omniscient actor location. Check
  // the inner edge too: a van can mask someone already off the pavement.
  let mask=null,entry=side*7.55-pose.r;
  if(room>0)for(const a of cars){
   if(a.o.v>6&&!a.o.van&&!a.slowing)continue;
   const dir=Math.sign(a.r-pose.r);
   for(const to of [dir*7.55,dir*6.05,pose.r+dir*4.25]){
    if(Math.abs(to)>7.55)continue;
    if(!obscured(eye,shift(origin,0,to),a.o))continue;
    if(!mask||a.s<mask.s){mask=a;side=dir;entry=to-pose.r}
    break;
   }
  }
  const blind=!!mask,speed=Math.max(0,c.v);
  if(blind){clearFor=0;hadBlind=true}else clearFor+=dt;
  const verify=(wet?.48:.35)+(night?.15:0);
  const checking=room>0&&(blind||clearFor<verify);
  // A moving queue may expose an empty stripe far ahead. After a
  // continuous clear interval, resume planning without a late crawl.
  if(hadBlind&&!checking&&room>6)hadBlind=false;
  const hidden=new Set(),seen=new Map();
  let subject=null,cap=Infinity,bound=Infinity,cover=false,lift=false,emergency=false;
  let label='正常通过';
  // Visibility and grip are scenario assumptions. Never request a full
  // stop solely for absence of a sight line. Creep until the ray clears.
  if(checking){
   const crawl=wet?1:1.25,free=Math.max(0,room-3.1),decel=wet?2.2:2.65;
   cap=Math.sqrt(crawl*crawl+2*decel*free);
   cover=true;lift=speed>crawl;
   label=blind?'松油备刹':'确认入口';
   if(speed>crawl&&speed+.8>=cap){
    bound=-Math.min(4.6,(speed*speed-crawl*crawl)/(2*Math.max(.12,free)));
    if(blind)label='提前减速';
   }else if(speed<=crawl+.45){
    cap=Math.min(cap,crawl+.35);bound=.65;
    if(blind)label='缓行探视';
   }
  }else if(hadBlind&&room> -1.5){
   cap=Math.max(3.3,speed);bound=1.25;label='缓行通过';
  }else if((wet||night)&&room> -1.5){
   const pass=wet&&night?9:wet?11:13;
   cap=Math.sqrt(pass*pass+2*(wet?1.65:2)*Math.max(0,room-8));
   label=wet?'湿地减速':'夜间减速';
   if(speed>cap-.6){cover=true;lift=true}
  }
  const delay=.18+(night?.09:0)+(wet?.07:0);
  for(const {o,r} of targets){
   const lateral=r-pose.r;
   const masked=[-.5,0,.5].every(f=>cars.some(a=>obscured(eye,shift(o,o.length*f),a.o)));
   const age=masked?0:(ages.get(o.id)??0)+dt;
   seen.set(o.id,age);
   // Preserve an occupied lane as an immediate emergency track. Otherwise
   // do not leak hidden walkers to the ordinary crossing/turn planner.
   const half=c.width/2+o.length/2+.55;
   if(Math.abs(lateral)>half&&(masked||age<delay)){hidden.add(o);continue}
   const cross=Math.sin(o.yaw-origin.yaw),inward=-Math.sign(lateral)*cross;
   const approaching=inward>.45&&o.v>.1;
   const waiting=inward>.5&&Math.abs(r)<7.45&&o.v<.65;
   if(room<-.7||!(Math.abs(lateral)<=half||waiting||approaching&&
      (Math.abs(lateral)-half)/(inward*o.v)<Math.max(1.8,room/Math.max(speed,2)+.85)))continue;
   if(!subject||Math.abs(lateral)<Math.abs(subject.r)){
    subject={r:lateral,type:o.type,actor:o};
   }
  }
  ages=seen;
  if(subject){
   const free=Math.max(0,room-2.1),need=speed*speed/(2*Math.max(.15,free-.13*speed));
   cover=lift=true;cap=Math.min(cap,Math.sqrt(4.8*free),free*1.35);
   bound=Math.min(bound,-Math.min(5.2,need));
   emergency=need>5.15&&speed>1;
   label=speed<.05?'停车等待':subject.type==='bike'?'礼让骑行者':'礼让行人';
  }
  const blocker=mask?{s:mask.s,r:mask.r-pose.r,width:mask.o.width,length:mask.o.length}:null;
  return {id,mid,room,entry,blind,checking,cover,lift,label,cap,bound,emergency,hidden,
   blocker,van:!!mask?.o.van,subject,wet,night,show:mid||hadBlind||!!subject||wet||night};
 }
 return {observe,reset};
}
