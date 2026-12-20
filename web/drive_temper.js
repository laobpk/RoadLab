// Optional, repeatable responses of a neighbouring driver to the observed
// motion of the player. Distances are measured from vehicle centres in the
// neighbour's road frame. No player route, intended lane or future pose.
const {abs,min,max,sin,cos,sign}=Math;
const names={yield:'提前礼让',steady:'维持车速',close:'加速收窄',late:'稍晚响应',aeb:'主动制动'};
const kinds=['yield','steady','close','late'];
const round=x=>+x.toFixed(3);

// Derive each attribute independently. No consumption of the city's RNG,
// and no dependence on the order in which vehicles visit the observer.
export function temperProfile(seed,id){
 let h=seed;
 for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619);
 function sample(channel){
  let x=h^Math.imul(channel,0x9e3779b9);
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return ((x^(x>>>16))>>>0)/4294967296;
 }
 return {kind:kinds[Math.floor(4*sample(1))],lag:.38+.36*sample(2),
  urge:.95+.65*sample(3),aebDelay:sample(4)<.58?.09+.18*sample(5):null};
}

export function createTemper(){
 let seed=null,tracks,counts,events;
 function reset(){
  tracks=new WeakMap();events=[];
  counts={yield:0,steady:0,close:0,late:0,aeb:0};
 }
 reset();
 function setTemper(value){
  if(value!==null&&(!Number.isInteger(value)||value<1||value>999999))
   throw new RangeError('Traffic seed must be null or an integer from 1 to 999999');
  if(value===seed)return;
  seed=value;reset();
 }
 function temperStats(){
  const copy=events.map(e=>({...e}));
  return {seed,counts:{...counts},last:copy.at(-1)??null,events:copy};
 }
 function note(p,kind){
  const {track,a,time,side,gap}=p;
  if(track.reported.has(kind))return;
  track.reported.add(kind);
  counts[kind]++;
  if(events.length>=80)events.shift();
  events.push({time:round(time),id:a.id,zone:a.zone??'city',kind,label:names[kind],
   side:side>0?'左':'右',gap:round(gap),v:round(a.v)});
 }
 function observe(a,ego,dt,time,s,r,yaw,cruise,allowBoost){
  // Ignore oncoming cars, junction turns, other lanes and already aligned
  // followers. Positive r means the player is to this driver's right.
  const motorway=a.zone==='highway',side=sign(r),range=abs(r);
  if(seed===null||dt<=0||!(s>.25&&s<(motorway?85:45))||range<.5||range>4.8||
      abs(yaw)>.48||a.v<1||ego.v<1){
   tracks.delete(a);return null;
  }
  let t=tracks.get(a);
  if(!t||time<=t.time||time-t.time>dt*1.6||t.side!==side||abs(range-t.range)>dt*5){
   if(range<2.7){tracks.delete(a);return null}
   t={profile:temperProfile(seed,a.id),range,side,anchor:range,time,active:0,danger:0,
    brakeUntil:-Infinity,speed:cruise,reported:new Set()};
   tracks.set(a,t);return null;
  }
  const rate=(t.range-range)/dt;
  t.time=time;t.range=range;t.anchor=max(t.anchor,range);
  const co=cos(yaw),si=abs(sin(yaw)),width=ego.width??1.86,length=ego.length??4.5;
  const gap=s-(a.length+length*co+width*si)/2;
  const edge=range-(a.width+width*co+length*si)/2;
  const eta=rate>.14?max(0,edge)/rate:Infinity;
  const closing=a.v-ego.v*co;
  const interested=t.anchor-range>.065&&eta<4&&
   gap<max(9,1.95*a.v)+max(0,closing)*1.2+(t.active>0?3:0);
  t.active=interested?t.active+dt:0;
  const risk=interested&&eta<1.05&&gap-eta*closing<1.3+max(0,closing)*.9;
  t.danger=risk?t.danger+dt:0;
  const style=t.profile;
  let cap=Infinity,boost=false,kind=null;
  if(risk&&style.aebDelay!==null&&t.danger>=style.aebDelay)t.brakeUntil=time+.24;
  if(time<t.brakeUntil){
   // Independent of willingness to give way. This is a synthetic response,
   // not a model of any particular vehicle's fitted braking equipment.
   cap=motorway?-7.2:-5.6;kind='aeb';
  }else if(t.reported.has('aeb')&&interested){
   // The brake itself reduces closing speed. Wait for the incursion to
   // clear rather than alternating between hard braking and acceleration.
   cap=0;
  }else if(interested){
   if(style.kind==='yield'||style.kind==='late'&&t.active>=style.lag){
    cap=-(style.kind==='yield'?1.45:2.25)-min(.85,max(0,closing)*.3);
    kind=style.kind;
   }else if(style.kind==='close'&&allowBoost&&eta>1.45&&edge>.72&&
            gap>max(5,.7*a.v)&&closing<1&&a.v>=cruise-.001){
    // Only a tentative approach with room to spare can elicit a brief
    // speed-up. It merely raises free speed before all the usual limits.
    boost=true;kind='close';
   }else if(style.kind==='steady')kind='steady';
  }
  // Ease back to cruise after an aborted approach. A normal following or
  // junction constraint still takes effect immediately.
  t.speed=boost?min(120/3.6,cruise+2.4,max(cruise,ego.v*co+.8),t.speed+dt*style.urge):
   max(cruise,t.speed-dt*1.4);
  if(cap===Infinity&&!kind&&t.speed===cruise)return null;
  return {track:t,time,a,kind,cap,side,gap,free:t.speed};
 }
 function apply(p,accel){
  if(!p)return accel;
  // Count actual interventions, not the number of frames or an unfulfilled
  // acceleration request blocked by another vehicle, ramp or signal.
  if(p.kind&&(p.cap<accel||p.kind==='close'&&accel>.01||p.kind==='steady'&&abs(accel)<.1))
   note(p,p.kind);
  return min(accel,p.cap);
 }
 return {get enabled(){return seed!==null},reset,setTemper,temperStats,observe,apply};
}
