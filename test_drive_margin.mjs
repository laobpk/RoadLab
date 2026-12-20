import test from 'node:test';
import assert from 'node:assert/strict';
import {marginPlan,marginDefaults,observeFront,marginProfile,rainDemo} from './web/drive_margin.js';
import {makeNet} from './web/drive_net.js';
import {selectChassis,vehicleSpecs} from './web/drive_dynamics.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {selectWeather} from './web/drive_weather.js';
import {makePassTraffic,rainPasser} from './web/drive_passing.js';
import {makeTraffic} from './web/drive_traffic.js';

const unknown=marginDefaults,label={...unknown,basis:'label'},reference={...unknown,basis:'reference'};
const net=makeNet(),dt=1/60,limit=120/3.6;
const clear={quality:1,visibility:1,water:0,valid:true};
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
function run(config){
 selectChassis('2025');
 const t=new RoadTrip(net,34,'squall');
 selectWeather(t,config.weather);
 t.evidenceMode=config;
 return t;
}

test('tyre identity reduces uncertainty, with no braking credit or speed target from Y',()=>{
 assert.equal(vehicleSpecs['2025'].serviceDescription,'93Y');
 const u=marginPlan(unknown),l=marginPlan(label),r=marginPlan(reference);
 close(u.decel,l.decel);close(u.delay-l.delay,.3);
 close(l.delay,r.delay);assert.ok(l.decel<r.decel);
 assert.ok(u.cap<l.cap&&l.cap<r.cap);
 close(r.cap,limit);
 close(marginPlan({...label,serviceDescription:'93Y'}).cap,marginPlan({...label,serviceDescription:'93H'}).cap);
 close(marginPlan(reference,'day','2027').cap,u.cap);
 close(marginPlan({...unknown,sight:220}).cap,limit);
 for(const weather of ['damp','rain','storm','water','wetnight']){
  close(marginPlan(label,weather).cap,marginPlan(reference,weather).cap);
  close(marginPlan(unknown,weather).decel,marginPlan(reference,weather).decel);
 }
});

test('the planning budget is monotonic, fits within sight and never exceeds demand',()=>{
 for(const weather of ['day','damp','rain','storm','water']){
  for(const demand of [80,100,120]){
   let previous=0;
   for(let sight=45;sight<=220;sight+=5){
    const plans=[unknown,label,reference].map(c=>marginPlan({...c,demand,sight},weather));
    assert.ok(plans[0].cap>=previous&&plans[0].cap<=plans[1].cap&&plans[1].cap<=plans[2].cap);
    previous=plans[0].cap;
    for(const p of plans){
     assert.ok(p.cap*p.delay+p.cap**2/(2*p.decel)+p.reserve<=(sight+1e-6));
     assert.ok(p.cap<=demand/3.6);
     const less=marginPlan({basis:p.basis,familiar:false,demand,sight},weather);
     assert.ok(less.cap<=p.cap);close(less.delay-p.delay,.35);
    }
   }
  }
 }
});

test('observations expire and corrupt frames degrade conservatively, followed by gradual recovery',()=>{
 const t=run(rainDemo);
 observeFront(t,clear);
 const tick=()=>marginProfile(t,dt,standard,limit);
 close(tick().cruise,1);
 t.time=1;tick();
 const invalid=t.margin;
 assert.equal(invalid.hold,true);
 assert.equal(invalid.eye.valid,false);
 observeFront(t,{...clear,water:NaN});tick();
 close(t.margin.cap,invalid.cap);
 t.time+=.2;observeFront(t,clear);tick();
 assert.ok(t.margin.cap>invalid.cap&&t.margin.cap<limit*.7);
 assert.ok(t.margin.headway>standard.headway);
 for(let i=0;i<100;i++){t.time+=.2;observeFront(t,clear)}
 tick();assert.ok(t.margin.cap>limit*.99&&!t.margin.hold);
 const slow={...standard,cruise:.6,headway:3.5};
 const guarded=marginProfile(t,dt,slow,limit);
 assert.ok(guarded.cruise<=slow.cruise&&guarded.headway>=slow.headway);
 t.evidenceMode=null;
 assert.equal(marginProfile(t,dt,standard,limit),standard);
 assert.equal(t.margin,null);
});

test('real planner responds to the evidence while manual control and tyre dynamics match exactly',()=>{
 const a=run(reference),b=run(unknown);
 for(let i=0;i<900;i++){a.tick(dt,[]);b.tick(dt,[])}
 close(a.target,limit);close(b.target,marginPlan(unknown).cap);
 assert.ok(a.car.v>b.car.v+3);
 const x=run(reference),y=run(unknown);
 x.toggle(false);y.toggle(false);
 for(let i=0;i<150;i++){
  x.tick(dt,[],{brake:.85});y.tick(dt,[],{brake:.85});
  for(const k of ['x','z','v','friction','accel'])close(x.car[k],y.car[k]);
 }
});

test('a missing view vetoes optional overtakes and never masks a slower leader',()=>{
 const t=run({...reference,sight:220,visual:true});
 const move=makePassTraffic(net.express,t.car,false,100);
 for(let i=0;i<15*60;i++){
  t.tick(dt,move(dt,t.time,t.car));
  assert.equal(t.passing.phase,'idle');
  assert.ok(t.margin.hold&&t.target<=limit);
 }
 assert.equal(t.contacts,0);assert.ok(t.car.v<23);
});

test('an adjacent spray source passes once, survives a suspended scene, then leaves no ghost actor',()=>{
 const t=run(rainDemo),street=makeTraffic(null,net);
 street.reset(0,'squall',null,rainPasser(net.express,t.car));
 let before=false,after=false;
 for(let n=0;n<3900;n++){
  if(n%10===0)observeFront(t,clear);
  street.update(dt,t.time,t.car);
  if(n===80){
   street.setEncounter(()=>[],[]);street.update(dt,t.time,t.car);street.setEncounter(null);
   assert.equal(street.actors.length,1);
  }
  if(street.actors.length){
   assert.equal(street.actors.length,1);
   before||=street.actors[0].roadS<t.car.roadS;
   after||=street.actors[0].roadS>t.car.roadS;
  }
  t.tick(dt,street.actors);
 }
 assert.ok(before&&after);assert.equal(t.contacts,0);
 street.reset(0,'squall');street.update(dt,t.time,t.car);assert.equal(street.actors.length,0);
});
