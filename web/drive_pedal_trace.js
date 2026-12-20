// Normalized manual pedal readings only. Two idle channels tell us nothing
// about where the driver's foot is. Use vehicle commands for legacy replays.
const idle=.02,gasOn=.06;
export function pedalTrace(frames){
 const intervals=[];
 let firstLift=null,firstBrake=null,brakeGap=null,beganOff=null;
 let gaveGas=false,lastLift=null,start=null;
 function close(t){
  if(start!=null&&t>start)intervals.push({start,end:t});
  start=null;
 }
 for(const f of frames){
  const t=f.t,gas=f.inputGas??f.gas,brake=f.inputBrake??f.brake;
  if(f.auto!==false||!Number.isFinite(gas)||!Number.isFinite(brake)){
   close(t);gaveGas=false;lastLift=null;
   continue;
  }
  beganOff??=gas<=idle;
  // Hysteresis keeps small pedal fluctuations from inventing a lift.
  // A measurable reapplication always invalidates the previous gap.
  if(gas>idle){
   if(gas>gasOn)gaveGas=true;
   lastLift=null;
  }else if(gaveGas){
   gaveGas=false;
   firstLift??=t;
   lastLift=t;
  }
  if(brake>idle&&firstBrake==null){
   firstBrake=t;
   if(lastLift!=null)brakeGap=t-lastLift;
  }
  if(gas<=idle&&brake<=idle)start??=t;
  else close(t);
 }
 // End each interval at the next changed sample. Never extrapolate
 // past the last recorded time if the trace ends with both pedals idle.
 if(start!=null)close(frames[frames.length-1].t);
 return {firstLift,firstBrake,brakeGap,beganOff,intervals};
}
