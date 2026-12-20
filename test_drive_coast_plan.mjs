import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {selectChassis,coastDecel,resetDynamics,advanceVehicle} from './web/drive_dynamics.js';
import {marginDefaults,rainDemo,observeFront} from './web/drive_margin.js';
import {selectWeather} from './web/drive_weather.js';
import {makePassTraffic} from './web/drive_passing.js';

const net=makeNet(),dt=1/60;
const close=(a,b,tolerance)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
function run(config=null,model='2025'){
 selectChassis(model);
 const t=new RoadTrip(net,34,'squall');
 if(config){t.evidenceMode=config;selectWeather(t,config.weather)}
 return t;
}

test('estimated coast drag matches the drivetrain and includes downhill acceleration',()=>{
 for(const model of ['2025','2027']){
  selectChassis(model);
  for(const grade of [-.09,-.02,0,.03])for(const kmh of [90,120]){
   const init=()=>resetDynamics({x:0,y:0,z:0,grade,yaw:0,v:kmh/3.6,gear:1,steer:0});
   const c=init(),ai=init(),prediction=coastDecel(c);
   // Compare the force balance after the initial actuator transient.
   c.actuator=ai.actuator=-prediction;
   if(grade===-.09)assert.ok(prediction<0);
   for(let i=0;i<60;i++){
    advanceVehicle(c,dt,0,0,0,null,false,'road','flat');
    advanceVehicle(ai,dt,0,0,0,1,false,'road','flat',null,true);
    assert.ok(ai.braking<1e-8&&!ai.throttle);
    if(model==='2025')close(ai.wheelFx[2]+ai.wheelFx[3],0,1e-6);
   }
   close(kmh/3.6-c.v,prediction,.035);
   close(c.v,ai.v,.015);
  }
 }
});

test('a fresh downhill lift does not invent brake pressure while gravity accelerates the car',()=>{
 selectChassis('2025');
 const c=resetDynamics({x:0,y:0,z:0,grade:-.09,yaw:0,v:30,gear:1,steer:0});
 advanceVehicle(c,dt,0,0,0,1,false,'road','flat',null,true);
 assert.ok(c.v>30&&c.braking<1e-9&&!c.throttle);
});

test('S7 rain: two pure lifts, one necessary supplement and no throttle burst after the bend',()=>{
 for(const model of ['2025','2027']){
  const t=run(null,model),c=t.car,release=[0,0,0],entry=[],peak=[0,0,0];
  let old='',exiting=false;
  for(let n=0;n<93*60;n++){
   t.tick(dt,[]);
   const w=t.conditions,i=w.route.index;
   if(old!==w.name){entry.push(c.v*3.6);old=w.name}
   if(i<3){
    if(c.throttle<1e-6&&c.braking<1e-6&&w.release)release[i]+=dt;
    peak[i]=Math.max(peak[i],c.braking);
   }
   if(t.time>78&&t.time<85&&t.coastRequested)exiting=true;
   if(exiting&&c.v*3.6>76)assert.ok(c.throttle<1e-6,model+' at '+t.time);
  }
  assert.ok(exiting&&release[0]>3&&release[1]>3&&release[2]>.25);
  assert.ok(peak[0]<1e-6&&peak[1]<1e-6&&peak[2]>.01&&peak[2]<.06);
  for(const [i,kmh] of [120,110,100,80].entries())close(entry[i],kmh,.5);
  assert.equal(t.contacts,0);
 }
});

test('open-road information correction uses drag, a short sight budget retains braking',()=>{
 for(const sight of [135,45]){
  const t=run({...marginDefaults,sight});
  let braking=0;
  for(let i=0;i<12*60;i++){t.tick(dt,[]);braking=Math.max(braking,t.car.braking)}
  if(sight===135){assert.ok(braking<1e-6);close(t.car.v*3.6,103,.15)}
  else assert.ok(braking>.05);
 }
});

test('a stopped car and a lower camera limit override an ongoing lift instantly',()=>{
 for(const trigger of ['lead','camera']){
  const t=run(marginDefaults);
  for(let i=0;i<60;i++)t.tick(dt,[]);
  assert.ok(t.coastRequested&&t.car.braking<1e-6);
  const flow=makePassTraffic(net.express,t.car,false,28);
  const lead=flow(0,0,t.car)[0];
  lead.v=0;lead.braking=true;
  if(trigger==='lead')t.tick(dt,flow(dt,t.time,t.car));
  else t.tick(dt,[],{camera:{time:t.time,limit:8}});
  assert.ok(t.car.braking>.01);
  if(trigger==='lead')assert.equal(t.action,'紧急制动');
  else assert.equal(t.target,8);
 }
});

test('reflective patches keep one stable cap until visibility recovers',()=>{
 const t=run(rainDemo);
 selectWeather(t,'water');
 t.car.v=80/3.6;resetDynamics(t.car);
 let pulses=0,lift=false;
 for(let n=0;n<9*60;n++){
  if(n%12===0)observeFront(t,{valid:true,visibility:.3,quality:1,water:n%24?.82:1});
  t.tick(dt,[]);
  if(t.coastRequested&&!lift)pulses++;
  lift=t.coastRequested;
  assert.ok(t.car.braking<1e-6);
 }
 assert.equal(pulses,1);close(t.car.v*3.6,75.6,.2);
});
