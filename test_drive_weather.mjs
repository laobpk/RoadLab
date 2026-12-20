import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNet} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {advanceVehicle,runBrake100,selectChassis,resetDynamics} from './web/drive_dynamics.js';
import {selectWeather,filmPercent,setFilmPercent} from './web/drive_weather.js';
import {makePassTraffic} from './web/drive_passing.js';
import {makeTraffic} from './web/drive_traffic.js';
import {packTags,readTags,splitRows} from './web/drive_styles.js';

const net=makeNet(),road=net.express,dt=1/60;
const close=(a,b,tol=.01)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);

test('full-pedal MC6 benchmarks come from individual tyre forces, including alternative sample rates',()=>{
 selectChassis('2025');
 assert.equal(filmPercent(),35);
 assert.throws(()=>setFilmPercent(31),RangeError);
 close(runBrake100().stop,31.57);
 close(runBrake100({wet:true}).stop,61.97);
 for(const film of [30,35]){
  const expected=31.57*(1+film/100);
  close(runBrake100({wet:true,film}).stop,expected);
  for(const hz of [30,60,120,240]){
   const c=resetDynamics({x:0,y:0,z:0,yaw:0,v:100/3.6,grade:0,steer:0,gear:1});
   for(let n=0;c.v>0&&n<hz*5;n++){
    const before=c.v;
    advanceVehicle(c,1/hz,0,0,1,null,{film},'road','flat');
    if(hz===240){
     const force=c.wheelFx.reduce((a,b)=>a+b,0)-c.aeroN-c.rollingN;
     close(c.v,Math.max(0,before+force/1560/hz),1e-8);
    }
    assert.ok(c.wheelSlip.every(u=>u<=1.00001));
   }
   close(c.v,0);close(c.bodyDistance,expected,.06);
  }
 }
});

test('the S7 course slows before water, waits after it and keeps the actual sign unchanged',()=>{
 for(const model of ['2025','2027'])for(const film of [30,35]){
  selectChassis(model);setFilmPercent(film);
  const t=new RoadTrip(net,34,'squall'),c=t.car;
  const phases=[];
  let firstLift=0,peak=0,lastSpeed=0;
  for(let i=0;i<65*60;i++){
   t.tick(dt,[]);
   const w=t.conditions;
   if(w.name!==phases.at(-1)?.name)phases.push({name:w.name,v:c.v*3.6,time:t.time});
   if(w.name==='storm'&&w.preview&&c.throttle<.001&&!firstLift)firstLift=w.route.distance;
   if(w.name==='water'){
    close(c.friction,.62);close(w.headway,3.2);
    assert.ok(w.hold);
   }else close(c.friction,model==='2025'?.8:.62);
   if(phases.length===5&&t.time-phases[4].time<1.95)close(c.v*3.6,80,.4);
   close(t.limit*3.6,120);
   assert.ok(t.target<=t.limit+.001);
   peak=Math.max(peak,c.braking);
   if(t.time>62)lastSpeed=Math.max(lastSpeed,c.v*3.6);
  }
  assert.deepEqual(phases.map(p=>p.name),['damp','rain','storm','water','rain','damp']);
  for(const [i,kmh] of [120,110,100,80,80].entries())close(phases[i].v,kmh,1);
  assert.ok(firstLift>115&&firstLift<=190);
  assert.ok(peak<.14&&lastSpeed>118);
  assert.equal(t.contacts,0);
 }
});

test('manual control retains both pedals and applies only the current road grip',()=>{
 selectChassis('2025');
 const t=new RoadTrip(net,34,'squall');
 t.toggle(false);
 selectWeather(t,'water');
 t.tick(dt,[],{gas:1});
 assert.equal(t.car.throttle,1);assert.equal(t.car.braking,0);
 close(t.car.friction,.62);
 for(const name of ['rain','wetnight','damp','storm']){
  selectWeather(t,name);t.tick(dt,[],{brake:.35});
  close(t.car.braking,.35);close(t.car.friction,.80);
  assert.equal(t.conditions.film,filmPercent());
 }
 selectWeather(t,'day');t.tick(dt,[]);
 assert.equal(t.conditions,null);assert.equal(t.wet,false);close(t.car.friction,.96);
});

test('weather does not overwrite learned parameters, shorten requested gaps or delay obstacle braking',()=>{
 selectChassis('2025');
 const t=new RoadTrip(net,34,'squall');
 const personal=Object.freeze({...standard,headway:2.8,cruise:.71,corner:.72,accel:1.2});
 t.tick(dt,[],{},personal);
 close(t.conditions.headway,2.8);assert.ok(t.target<=t.limit*.71);
 selectWeather(t,'water');
 const flow=makePassTraffic(road,t.car,false,40);
 const lead=flow(0,0,t.car)[0];lead.v=0;lead.braking=true;
 t.tick(dt,flow(dt,t.time,t.car),{},personal);
 assert.equal(t.action,'紧急制动');
 assert.equal(t.passing.phase,'idle');
 assert.equal(standard.headway,1.65);
});

test('rain reduces speed continuously across the ramp instead of accelerating again at a lower sign',()=>{
 selectChassis('2025');
 const t=new RoadTrip(net,34,'bridge');
 selectWeather(t,'water');
 let down=0,prior=0;
 for(let i=0;i<160*60&&!t.arrived;i++){
  t.tick(dt,[]);
  if(t.limit<prior&&t.car.roadS!=null)down++;
  if(t.car.roadS!=null)close(t.conditions.cruise,t.limit*2/3);
  prior=t.limit;
 }
 assert.ok(down>=2&&t.arrived);
});

test('storm vetoes new passes, cancels signals and permits a committed car to seek a gap behind',()=>{
 for(const model of ['2025','2027'])for(const start of [0,1.5,2.3,3.5,4.5,6.5,8]){
  selectChassis(model);
  const t=new RoadTrip(net,34,'squall'),c=t.car;
  selectWeather(t,'day');
  const s=road.entry+1275,{x,y,z,yaw,grade}=road.at(s,6.1);
  Object.assign(c,{x,y,z,yaw,grade,roadS:s,roadR:6.1,dir:1,v:31});
  resetDynamics(c);t.navigate(34);
  const flow=makePassTraffic(road,c,false,82),a=flow(0,0,c)[0];
  a.v=80/3.6;
  let returnGap=null;
  const tag=model+' at '+start;
  for(let i=0;i<65*60;i++){
   if(i===Math.round(start*60))selectWeather(t,'water');
   t.tick(dt,flow(dt,t.time,c));
   if(t.passing.phase==='right'&&returnGap===null)returnGap=a.roadS-c.roadS;
   assert.equal(t.contacts,0,tag);
  }
  assert.ok(c.roadR>5.4&&t.passing.phase==='idle',tag);
  if(start<1.8)assert.equal(t.shifts,0,tag);
  if(start===3.5){
   assert.ok(returnGap>50,tag+' gap '+returnGap);
   assert.equal(t.passing.completed,0);
  }
 }
});

test('save adverse-weather samples for replay without biasing a normal wet-road fit',()=>{
 const rows=[[1],[2]],tags=['highway.wet','adverse'];
 const recovered=readTags(rows,packTags(rows,tags)),{groups,skipped}=splitRows(rows,recovered);
 assert.deepEqual(recovered,tags);
 assert.equal(groups['highway.wet'].all.length,1);
 assert.equal(skipped.adverse,1);
});

test('rain-night zebra: coast for the van before seeing the walker, keep the masked path independent',()=>{
 for(const model of ['2025','2027']){
  selectChassis(model);
  const history=[];
  for(const kind of ['truck','ped']){
   const t=new RoadTrip(net,23,'sight'),f=makeTraffic(null,net);
   f.reset(1,'sight',kind);selectWeather(t,'wetnight');
   let seen=false;
   for(let i=0;i<30*60&&!t.approach?.through;i++){
    f.update(dt,t.time,t.car);t.tick(dt,f.actors);
    const row=[t.car.v,t.car.throttle,t.car.braking,t.action];
    seen||=!!t.sight?.subject;
    if(kind==='truck')history.push(row);
    else if(!seen)assert.deepEqual(row,history[i]);
   }
   const a=t.approach;
   assert.ok(a.lift>60&&a.brake>3&&a.through>0&&a.through<10);
   assert.equal(t.contacts,0);
   if(kind==='ped')assert.ok(a.lift>a.detected&&a.detected>20&&seen);
   else assert.equal(a.detected,null);
  }
 }
});
