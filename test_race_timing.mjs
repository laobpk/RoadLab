import test from 'node:test';
import assert from 'node:assert/strict';
import {Hotlap,atDistance,csv} from './web/race/timing.js';
import {fields,normalizeTune} from './web/race/tuning.js';
import {raceSetup} from './web/race/setup.js';
import {createCar,stepCar} from './web/race/driving.js';
import {instruments} from './web/race/instruments.js';

const storage=()=>{
 const map=new Map();
 return {getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)};
};
const car=(s,speed=10)=>({s,speed,offset:1,angle:.04,rpm:2800,gear:3,steer:.2,throttle:.5,brake:0});
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b);
const timer=(store=storage())=>new Hotlap({length:100,sectors:[12,65],storage:store});
function run(clock,speed,invalid=''){
 clock.reset(car(-3,speed));
 clock.tick(4/speed,car(1,speed));
 clock.tick(67/speed,car(68,speed),invalid);
 return clock.tick(34/speed,car(102,speed));
}
test('the four chassis and ESP groups retain independent PBs, ghosts and deltas',()=>{
 const db=storage();
 const make=setup=>new Hotlap({length:100,sectors:[12,65],storage:db,setup});
 const stock=timer(db);
 assert.equal(stock.key,'roadlab.racing.nordschleife.2025.v1');
 run(stock,10);
 const groups=[{chassis:'stock',esp:true},{chassis:'stock',esp:false},
  {chassis:'track',esp:true},{chassis:'track',esp:false}];
 assert.equal(make(groups[0]).key,stock.key);
 assert.equal(make({chassis:'invalid',esp:0}).key,stock.key);
 for(let i=1;i<groups.length;i++){
  const clock=make(groups[i]);
  assert.equal(clock.best,null);
  assert.ok(run(clock,10+i).pb);
 }
 for(const [i,setup] of groups.entries()){
  const clock=make(setup);
  close(clock.best.time,100/(10+i));
  clock.reset(car(0,20));
  clock.tick(1,car(20,20));
  close(clock.ghost().s,10+i);
  close(clock.delta(),1-20/(10+i));
 }
});
test('engineering fields are bounded, quantized, immutable and each has its own timing key',()=>{
 const raw={springF:NaN,pressureR:1e12,rh:-12,camberF:-2.12,mu:'1.3',esp:false,bar:[]};
 const t=normalizeTune('stock',raw);
 assert.deepEqual(t,{...normalizeTune('stock'),pressureR:310,rh:0,camberF:-2.1});
 assert.equal(Object.isFrozen(t),true);
 assert.equal(raceSetup({tuning:[]}).id,'stock-esp-on');
 for(const chassis of ['stock','track']){
  const base=raceSetup({chassis,tuning:{}});
  assert.deepEqual(raceSetup(base),base);
  const keys=new Set([base.id]);
  for(const {key,step,min,max} of fields){
   const v=base.tuning[key];
   assert.ok(v>min&&v<max);
   const id=value=>raceSetup({chassis,tuning:{[key]:value}}).id;
   assert.equal(id(v+step*.4),base.id);
   keys.add(id(v+step));
   keys.add(id(v-step));
  }
  assert.equal(keys.size,1+2*fields.length);
 }
});

test('lab samples survive timing gates, ghost reload and CSV without leaking into other setups',()=>{
 const db=storage(),setup={chassis:'track',tuning:{toeF:-.08,camberR:-1.6,boostBar:1.32}};
 const make=s=>new Hotlap({length:100,sectors:[12,65],storage:db,setup:s});
 const h=make(setup), c=createCar(-2,20,h.setup);
 const road=()=>({width:100,grade:0,heading:0,curvature:0});
 h.reset(c);
 let lap;
 for(let i=0;!lap&&i<600;i++){
  stepCar(c,1/60,{throttle:.7,steer:.02*Math.sin(i*.06)},road);
  lap=h.tick(1/60,c);
 }
 assert.ok(lap?.pb&&h.stored);
 const reload=make(setup);
 assert.equal(reload.best.time,lap.time);
 assert.equal(make().best,null);
 assert.equal(make({...setup,esp:false}).best,null);
 assert.equal(make({...setup,tuning:{...setup.tuning,toeF:-.07}}).best,null);
 h.reset(createCar(0,20,h.setup));
 assert.equal(h.ghost().lab.length,instruments.length);
 const current=atDistance(lap,43.27),reference=atDistance(reload.best,43.27);
 for(const m of instruments)close(m.get(reference),m.get(current),1/m.scale+.02);
 const [header,first]=csv(reload.best,reload.setup).split('\r\n').map(r=>r.split(','));
 assert.equal(header.length,first.length);
 assert.equal(first[header.indexOf('set_toeF')],'-0.08');
 assert.ok(+first[header.indexOf('fl_load_n')]>0);
 const saved=JSON.parse(db.getItem(h.key));
 saved.rows[0].pop();
 db.setItem(h.key,JSON.stringify(saved));
 assert.equal(make(setup).best,null);
});

test('the flying lap crosses ordered gates inside ticks and carries excess time forward',()=>{
 const h=timer();
 h.reset(car(-8));h.tick(.3,car(-5));
 assert.equal(h.active,false);
 assert.equal(h.snapshot(),null);
 assert.equal(h.delta(),null);
 h.tick(.7,car(2));
 close(h.elapsed,.2);
 h.tick(7,car(72));
 const snap=h.snapshot();
 close(snap.splits[0],1.2);close(snap.splits[1],5.3);
 close(snap.distance,72);close(snap.rows.at(-1).s,72);
 const lap=h.tick(3,car(102));
 close(lap.time,10);close(lap.splits[2],3.5);
 assert.equal(lap.rows.at(-1).s,100);
 assert.deepEqual(snap.splits.length,2);
 assert.ok(lap.pb&&h.best&&h.last===lap);
 close(h.distance,2);close(h.elapsed,.2);
 close(h.ghost().s,2);close(h.delta(),0);
 assert.deepEqual(h.splits,[]);
 assert.equal(h.tick(.1,car(103)),null);
 h.reset(car(-3));
 assert.equal(h.last,lap);assert.equal(h.ghost(),null);
});
test('a saved ghost runs in time, Δ and track errors compare at the same distance',()=>{
 const db=storage();
 run(timer(db),10);
 const h=timer(db);
 assert.ok(h.best&&h.stored);
 h.reset(car(0,20));
 h.tick(1.25,{...car(25,20),offset:2});
 close(h.ghost().s,12.5);
 close(h.delta(),-1.25);
 close(h.comparison.speedError,10);
 close(h.comparison.meanLateral,.5);
 h.tick(10,car(25,0));
 assert.equal(h.ghost(),null);
 close(h.delta(),8.75);
 const lap=h.tick(7.5,car(100));
 assert.equal(lap.pb,false);
 close(lap.reference.time,10);
 close(timer(db).best.time,10);
 const fast=run(h,20);
 close(fast.reference.time,10);
 close(timer(db).best.time,5);
 assert.equal(h.best.reference,undefined);
});
test('reverse, reset, contact, teleport and non-finite data cannot improve PB',()=>{
 const db=storage(),h=timer(db);
 run(h,10);
 const bad=run(h,15,'碰撞');
 assert.equal(bad.invalid,'碰撞');
 assert.equal(bad.pb,false);
 h.reset(car(0));h.tick(.7,car(33));h.tick(.5,car(-10));h.tick(.6,car(40));
 const spin=h.tick(1,car(100));
 assert.equal(spin.invalid,'逆向行驶');
 close(atDistance(spin,33).t,.7);
 h.reset(car(0));h.tick(.5,car(10));h.tick(.1,car(NaN));
 assert.equal(h.tick(1,car(100)).pb,false);
 h.reset(car(0));assert.equal(h.tick(.1,car(100)).invalid,'位置跳变');
 h.reset(car(23));h.tick(3,car(98));
 assert.equal(h.active,false);assert.equal(h.tick(1,car(101)),null);
 close(h.distance,1);close(timer(db).best.time,10);
});
test('storage is scoped and defensive, and a faster PB from a second tab survives',()=>{
 const db=storage(),slow=timer(db),fast=timer(db);
 run(fast,14);run(slow,10);
 close(slow.best.time,100/14);
 close(timer(db).best.time,100/14);
 assert.equal(new Hotlap({length:100,sectors:[5],storage:db}).best,null);
 const raw=db.getItem(slow.key);
 for(const mutate of [x=>x.rows.pop(),x=>x.rows[1][0]=NaN,x=>x.rows[1][1]=10,
  x=>x.splits[0]=0,x=>x.rows[3][8]=2,x=>x.rows[0].pop(),x=>x.length=101]){
  const data=JSON.parse(raw);mutate(data);
  db.setItem(slow.key,JSON.stringify(data));
  assert.equal(timer(db).best,null);
 }
 db.setItem(slow.key,'{oops');
 assert.equal(timer(db).best,null);
 const full=timer({getItem(){throw Error()},setItem(){throw Error()}});
 run(full,12);
 assert.ok(full.best&&!full.stored&&full.ghost());
 assert.throws(()=>new Hotlap({length:100,sectors:[70,40],storage:null}),RangeError);
});
test('10 Hz sampling plus exact split crossings, wrap-safe interpolation and numeric CSV',()=>{
 const h=timer();
 h.reset({...car(0),angle:3.1});
 h.tick(.357,{...car(12),angle:-3.1});
 const lap=h.snapshot();
 assert.equal(lap.rows.length,5);
 close(lap.rows[1].t,.1);
 close(atDistance(lap,6).t,.1785);
 assert.ok(Math.abs(atDistance(lap,6).angle)>3.1);
 assert.equal(atDistance(lap,13),null);
 const lines=csv(lap).trim().split('\r\n');
 assert.equal(lines.length,6);
 assert.match(lines[0],/throttle,brake,speed_km_h/);
 assert.ok(lines.slice(1).every(line=>line.split(',').map(Number).every(Number.isFinite)));
 assert.equal(+lines.at(-1).split(',').at(-1),36);
});
test('a full 20.832 km, 60 Hz lap round trips through browser storage',()=>{
 const db=storage(),conf={length:20832,storage:db},h=new Hotlap(conf);
 const speed=35.77;
 h.reset(car(-15,speed));
 let finished=null;
 for(let i=1;i<36000&&!finished;i++)finished=h.tick(1/60,car(-15+i*speed/60,speed));
 assert.ok(finished.pb);
 close(finished.time,20832/speed);
 assert.ok(db.getItem(h.key).length<1_000_000);
 const next=new Hotlap(conf);
 close(next.best.time,finished.time);
 next.reset(car(0));next.tick(1,car(30));
 close(next.delta(),1-30/speed,.0001);
});
