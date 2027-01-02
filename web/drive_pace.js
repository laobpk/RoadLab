// Experimental longitudinal planner for one established motorway leader.
// Positive reserve means room remains in this particular stopping model.
// This is a comparative simulator budget, not a road stopping guarantee.
import {coastDecel} from './drive_dynamics.js';

const {min,max,abs}=Math;
export function stopRoom(gap,v,u,wet){
 const ego=wet?4.8:6.2,front=wet?5.8:9.5;
 return gap-3.5-.45*v-v*v/(2*ego)+u*u/(2*front);
}

// Differentiate stopRoom at the observed speeds. The cap can also
// restrict positive acceleration before the service brake is needed.
export function reserveRate(v,u,decel,wet,room){
 const bL=wet?5.8:9.5,bE=wet?4.8:6.2;
 const spent=v-u+u*min(bL,decel||0)/bL;
 return {spent,cap:-(spent+1.6*(2-room))/(.45+v/bE)};
}

// Recompute the available coast on each measurement. Neither the traffic
// script nor the eventual duration of the leader's disturbance is available.
export function pacePlan(c,a,headway,wet,dt,prior){
 const {o,clear,along:u,decel}=a,v=c.v;
 if(o.id==null||!Number.isFinite(clear+v+u)||!(dt>0&&dt<=.1)||
    v<3||u<0||abs(a.r)>1||a.intrusion||o.indicator)return null;
 const continuous=prior?.id===o.id && abs(prior.clear-clear)<1+abs(v-u)*dt && abs(prior.u-u)<.15+dt*12;
 const age=continuous?prior.age+dt:0,closing=max(0,v-u);
 const reserve=stopRoom(clear,v,u,wet),drag=coastDecel(c);
 const plan={id:o.id,u,clear,age,reserve,mode:'follow'};
 // In a hard stop, also bound how fast stopping room may be spent.
 // d(room)/dt = u-v + (0.45+v/bE)*brake - u*decel/bL.
 // This bound may only add braking, including behind a stationary car.
 if((decel>2.5||u<.2||reserve<6&&decel>.6)&&closing>0){
  plan.guard=min(7.5,max(0,-reserveRate(v,u,decel,wet,reserve).cap));
  if(decel>2.5||u<.2)return plan;
 }
 // Do not spend emergency stopping room on comfort. A steep grade,
 // hard deceleration or a broken track immediately restores normal limits.
 if(age<.5||v<18||u<14||!Number.isFinite(decel)||drag<.18||reserve<=0||decel>2.5||v-u>5)return plan;
 const error=clear-2.6-v*headway;
 const budget=error+v*(wet?.16:.22);
 if(budget<=0||u+.48*error>=v)return plan;
 // Match the observed speed on drag alone if possible. Charge the leader
 // another short interval at its current deceleration. Blend continuously
 // into service braking as the available gap or the stop reserve runs out.
 const loss=(closing+.25*decel)**2/(2*drag);
 const need=drag*loss/budget;
 const demand=(v-u-.48*error)*1.85;
 if(demand<=drag)return plan;
 // Taper before the relative-speed cutoff. A hard switch at 5 m/s
 // repeatedly reapplies the brake when the controller tracks that speed.
 const blend=max(0,min(1,reserve/6,budget,(5-closing)/1.2));
 const service=min(1.28,max(0,2.5*(need-drag),(closing-2.1)*1.65));
 const effort=demand-blend*max(0,demand-drag-service);
 return {...plan,mode:effort<=drag+1e-6?'coast':'match',budget,loss,effort};
}
