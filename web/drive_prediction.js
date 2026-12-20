// A causal observer for dual carriageways. Inputs are public vehicle boxes,
// positions and turn signals. No traffic plans, driver types or future poses.
const {abs,min,max,exp,sign}=Math;
const unit=x=>max(0,min(1,x));
const ramp=(x,a,b)=>{const t=unit((x-a)/(b-a));return t*t*(3-2*t)};

export function createObserver(){
 const tracks=new Map();
 function reset(){tracks.clear()}
 function observe(road,c,near,time,headway,anticipate=true,early=0){
  const s=c.roadS,dir=c.dir,v=max(0,c.v);
  // Avoid the two tapers, where roadR changes as lanes physically narrow.
  if(!road||!Number.isFinite(s)||!dir||s<road.entry+240||s>road.exit-240||v<3){
   reset();return null;
  }
  let best=null;
  for(const n of near){
   const a=n.o;
   if(!a.express||a.type!=='car'||a.dir!==dir||!Number.isFinite(a.roadR)||
      !Number.isFinite(a.roadS)||n.s<=0||n.s>115||abs(n.r)>5.5||a.roadR*dir<0)continue;
   const position=a.roadR*dir;
   let track=tracks.get(a.id);
   // Differentiate the other car's own road-relative position. Neither
   // steering through a bend nor moving our own car is a turn signal.
   if(!track||time-track.time>.18||time<=track.time||abs(position-track.position)>.9||
      abs(a.roadS-track.s)>max(2,55*(time-track.time))){
    track={side:sign(n.r),anchor:position,lat:0,speed:a.v,decel:0,s:a.roadS,position,time,latched:false,seen:false};
    tracks.set(a.id,track);
   }else{
    const dt=time-track.time;
    // Keep longitudinal evidence even when the vehicle has never
    // changed lanes. Discard speed steps inconsistent with this track.
    const braking=(track.speed-a.v)/dt;
    track.decel=abs(braking)>14?0:track.decel+(max(0,braking)-track.decel)*(1-exp(-dt/.055));
    track.speed=a.v;
    const rate=(position-track.position)/dt;
    track.lat+=(rate-track.lat)*(1-exp(-dt/.105));
    track.position=position;track.time=time;track.s=a.roadS;
   }
   n.decel=track.decel;
   const side=track.side,range=abs(n.r),outside=range>=2.05;
   if(outside&&!track.latched&&range>=2.8){
    if(side*n.r<0){track.side=sign(n.r);track.anchor=position;track.seen=false;continue}
    if(side*(position-track.anchor)>0)track.anchor=position;
    track.seen=true;
   }
   if(!side||!track.seen)continue;
   const drift=(track.anchor-position)*side,rate=-track.lat*side;
   const signal=a.indicator===-side;
   const closing=v-n.along;
   const extent=(c.width+a.width)*.5;
   const edge=max(0,range-extent);
   const eta=rate>.08?min(6,edge/rate):null;
   const project=n.clear-max(0,closing)*min(2.4,eta??2.4);
   // A bounded evidence score, not a calibrated probability. A signal
   // alone never changes speed. Reverse drift promptly releases the guard.
   const score=unit((signal?.24:0)+.44*ramp(rate,.06,.92)+.36*ramp(drift,.025,.72)+
    .12*ramp(2.95-range,0,.94));
   const inward=rate>(signal?.2:.38)&&drift>(signal?.04:.115)&&
    eta!==null&&eta<(signal?3.25:2.25)&&score>=(signal?.44:.46);
   if(!outside&&drift>.48&&rate>0)track.latched=true;
   if(track.latched&&outside){track.latched=false;track.seen=false;continue}
   if(range>4.75||(!signal&&!track.latched&&drift<.04))continue;
   // Opt-in style can only add mild lift-off when real inward motion is
   // observed. Never delay the default response or soften a committed cut.
   const bias=unit(early/.5);
   const lift=bias>0&&rate>(signal?.40:.58)-bias*.22&&drift>(signal?.06:.13)-bias*.035&&
    score>=(signal?.39:.43)-bias*.10&&closing>1;
   const interested=track.latched||(anticipate&&(inward||lift)&&outside);
   const desired=2.6+v*headway;
   // As lateral speed picks up, a shorter extrapolation can increase the
   // projected gap even though the cars are still closing. Use a separate
   // release threshold for that case. A retreat still cancels immediately.
   const room=project<desired+max(0,closing)*.55+(track.yielding?16:0);
   const yielding=interested&&room;
   track.yielding=yielding;
   // Both controllers use the same following law after entry.
   // Relative stopping space sets urgency. Rebuild the normal headway
   // progressively instead of issuing an immediate full brake for a new lead.
   const delta=max(0,closing);
   const need=delta*delta/(2*max(.5,n.clear-5-.32*delta));
   const surplus=ramp(n.clear-desired,0,18)*(1-ramp(need,.5,1.3));
   const ceiling=2.45-.95*surplus+2.65*ramp(need,1.4,3.7);
   const restore=.052*(n.clear-desired)-.54*closing;
   let cap=max(-ceiling,min(restore,delta>.1&&n.clear<desired?-need:Infinity));
   // Do not brake sharply for a tentative nudge. Demand builds as crossing
   // time shortens and the target actually leaves its original centreline.
   if(!track.latched){
    const movement=max(ramp(rate,.68,1.6),ramp(drift,.7,1.34));
    const strength=ramp(score,.30,.75)*(.72+(ceiling-.72)*movement);
    cap=max(cap,-strength);
    if(lift&&!inward)cap=max(-.55,min(restore,-.4));
   }
   const stage=track.latched?'跟车':rate<-.13?'回撤':inward||lift?'横移':signal?'亮灯':'观察';
   const info={id:a.id,side,score:track.latched?1:score,signal,rate,eta:track.latched?0:eta,
    projectedGap:project,clear:n.clear,closing,stage,entered:track.latched,yielding,cap,need};
   if(track.latched||yielding)n.intrusion=info;
   if(!best||Number(yielding)>Number(best.yielding)||
      yielding===best.yielding&&cap<best.cap)best=info;
  }
  for(const [key,t] of tracks)if(time-t.time>.18)tracks.delete(key);
  return best;
 }
 return {observe,reset};
}

