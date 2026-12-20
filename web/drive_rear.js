// Short history of observed rear speeds only. No access to signal responses,
// requested NPC speeds or future paths. Units are metres and seconds.
const {abs,min,max}=Math;
const windowTime=.15,slowWindow=.4,horizon=3;
export function rearNeed(speed,v,wet){
 return max(20,v*(wet?1.25:1))+max(0,v-speed)*(wet?6.8:5.8);
}

// A trend requires motion in both halves of the window. A single speed
// step, or a car getting closer solely because we slowed, isn't acceleration.
function estimate(samples,spanRequired){
 const first=samples[0],last=samples.at(-1),span=last.t-first.t;
 if(span<spanRequired-1e-6||samples.length<3)return null;
 const middle=samples[Math.floor(samples.length/2)],change=last.v-first.v;
 if(abs(change)<.18||Math.min((middle.v-first.v)/change,(last.v-middle.v)/change)<.17)return 0;
 return max(-4.5,min(4.5,change/span));
}

export function createRearObserver(){
 let tracks=new Map(),time=0;
 function reset(){tracks.clear();time=0}
 // laneGap calls begin once per tick, then consider for each rear vehicle
 // occupying the target lane. A missed observation breaks continuity.
 function begin(dt,c,lane,wet){
  time+=dt;
  const previous=tracks,speed=max(0,c.v);
  tracks=new Map();
  let worst=null;
  return function consider(id,gap,v){
   if(id==null||!Number.isFinite(v)||v<0)return worst;
   const old=previous.get(id);
   const same=old&&dt>0&&dt<=.1&&old.lane===lane&&old.dir===c.dir&&
    abs(old.v-v)<.35+dt*9&&abs(gap-old.gap-(speed-v)*dt)<1+dt*5;
   const samples=same?old.samples:[];
   samples.push({t:time,v});
   while(samples.length>2&&samples[1].t<=time-slowWindow+1e-6)samples.shift();
   tracks.set(id,{lane,dir:c.dir,gap,v,samples});
   let start=0;
   while(samples[start+1]?.t<=time-windowTime+1e-6)start++;
   const quick=estimate(samples.slice(start),windowTime);
   const sustained=estimate(samples,slowWindow);
   const a=quick===0?sustained??0:quick;
   const accel=a??0;
   const status=a===null?'watch':a>0?'press':a<0?'yield':'steady';
   // Limited extrapolation, then coast. Carry at most one second of
   // observed ego deceleration. Do not assume we can accelerate away.
   const egoDelta=max(-3,-speed,min(0,c.accel||0));
   // Sustained acceleration in the longer window warrants carrying
   // it through the merge preview. A fresh change decays sooner.
   const hold=accel>0&&sustained>0&&sustained>=.75*accel?horizon:2.1;
   const rearDelta=max(-v,accel*hold);
   const margin=gap-rearNeed(speed,v,wet);
   const projected=gap+(speed-v)*horizon+egoDelta*(horizon-.5)-rearDelta*(horizon-hold*.5);
   const forecast=projected-rearNeed(speed+egoDelta,v+rearDelta,wet);
   const block=status==='press'&&margin>=0&&forecast<0;
   const track={id,lane,gap,speed:v,accel,status,margin,forecast,horizon,block};
   // Never let a nearer, yielding car hide a fast follower. Where a hard
   // gap is already insufficient, show that vehicle before a forecast.
   const rank=t=>t.margin<0?2:t.block?1:0;
   if(!worst||rank(track)>rank(worst)||rank(track)===rank(worst)&&
      (margin<0?margin<worst.margin:forecast<worst.forecast))worst=track;
   return worst;
  };
 }
 return {begin,reset};
}
