import test from 'node:test';
import assert from 'node:assert/strict';
import {Hotlap,atDistance,csv} from './web/race/timing.js';
import {fields,normalizeTune} from './web/race/tuning.js';
import {suspensionFields} from './web/race/suspension.js';
import {raceSetup} from './web/race/setup.js';
import {createCar,stepCar} from './web/race/driving.js';
import {instruments,dynamicGroups,dynamicInstruments,groupsOf,schemaOf,columnsOf} from './web/race/instruments.js';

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
 assert.equal(saved.schema,2);
 assert.equal(saved.rows[0].length,10+28);
 assert.equal(header.includes('fl_tread_c'),false);
 saved.rows[0].pop();
 db.setItem(h.key,JSON.stringify(saved));
 assert.equal(make(setup).best,null);
});

test('dynamic tyre samples interpolate all four corners, survive PB reload and stay out of lab1',()=>{
 const db=storage(),setup={tuning:{},dynamicTyres:true};
 const make=options=>new Hotlap({length:100,sectors:[13,65],storage:db,setup:options});
 const clock=make(setup),c=createCar(-2,20,clock.setup);
 // Known linear changes let us check sub-tick timing and units independently
 // of thermal calibration, including a start, splits and finish inside ticks.
 function reading(s){
  c.s=s;
  const all=f=>[0,1,2,3].map(f);
  c.dynamics.tyres={
   treadC:all(i=>20+i+s*.5),coreC:all(i=>20+i+s*.2),
   pressureKpa:all(i=>230+i+s*.1),wear:all(i=>(s+2+i)/10000),
   effectiveSlip:all(i=>(i-2+s*.01)*Math.PI/180),gripScale:all(i=>.9+i*.01+s*.001)
  };
  return c;
 }
 clock.reset(reading(-2));
 clock.tick(.9,reading(16));
 const lap=clock.tick(4.35,reading(103));
 assert.ok(lap.pb&&clock.stored);
 assert.ok(lap.rows.some(r=>r.s===13&&Math.abs(r.t-.65)<1e-8));
 const reload=make(setup),legacy=make({tuning:{}});
 assert.notEqual(legacy.key,reload.key);
 assert.equal(legacy.best,null);
 assert.equal(dynamicInstruments.length,52);
 assert.equal(new Set(dynamicInstruments.map(m=>m.key)).size,52);
 for(const s of [0,13,41.32,65,100]){
  const sample=atDistance(reload.best,s);
  const values=group=>dynamicGroups[group].map(m=>m.get(sample));
  for(let i=0;i<4;i++){
   close(values('胎面温度')[i],20+i+s*.5);
   close(values('胎体温度')[i],20+i+s*.2);
   close(values('热态胎压')[i],230+i+s*.1);
   close(values('轮胎磨损')[i],(s+2+i)/100);
   close(values('有效侧偏角')[i],i-2+s*.01);
   close(values('抓地倍率')[i],90+i+s*.1);
  }
 }
 reload.reset(reading(0));reload.tick(.316,reading(6.32));
 close(dynamicGroups['热态胎压'][2].get(reload.ghost()),232.632);
 const lines=csv(reload.best,reload.setup).trim().split('\r\n');
 const header=lines[0].split(','),last=lines.at(-1).split(',');
 assert.equal(header.length,last.length);
 assert.equal(+last[header.indexOf('set_dynamicTyres')],1);
 assert.equal(+last[header.indexOf('rr_tread_c')],73);
 assert.equal(+last[header.indexOf('rl_pressure_kpa')],242);
 assert.equal(+last[header.indexOf('fl_wear_pct')],1.02);
 const raw=db.getItem(clock.key);
 assert.equal(JSON.parse(raw).schema,3);
 db.setItem(legacy.key,raw);
 assert.equal(make({tuning:{}}).best,null);
 const wearIndex=10+dynamicInstruments.findIndex(m=>m.key==='fl_wear_pct');
 for(const mutate of [p=>p.schema=2,p=>p.rows[1].pop(),p=>p.rows[0][wearIndex]=.5,
   p=>p.rows[1][wearIndex]=10000,p=>p.rows[0][wearIndex]=-1]){
  const p=JSON.parse(raw);mutate(p);db.setItem(clock.key,JSON.stringify(p));
  assert.equal(make(setup).best,null);
 }
});

test('suspension timing keys include each quantized field only when enabled',()=>{
 assert.equal(raceSetup({suspension:{}}).id,'stock-esp-on');
 assert.equal(raceSetup({tuning:{},suspension:[]}).id,raceSetup({tuning:{}}).id);
 for(const chassis of ['stock','track']){
  const options={chassis,tuning:{},suspension:{}};
  const base=raceSetup(options);
  assert.ok(Object.isFrozen(base.suspension));
  assert.deepEqual(raceSetup(base),base);
  const keys=new Set([base.id]);
  for(const {key,step,min,max} of suspensionFields){
   const value=base.suspension[key];
   const change=v=>raceSetup({...options,suspension:{[key]:v}});
   assert.equal(change(value+.4*step).id,base.id);
   assert.equal(change(NaN).id,base.id);
   assert.equal(change(max+1).suspension[key],max);
   assert.equal(change(min-1).suspension[key],min);
   keys.add(change(value+step).id);
   keys.add(change(value-step).id);
  }
  assert.equal(keys.size,1+2*suspensionFields.length);
 }
});

test('four-corner suspension traces survive timing gates, ghost and CSV with either tyre model',()=>{
 const db=storage(),rad=Math.PI/180;
 const make=setup=>new Hotlap({length:100,sectors:[13,65],storage:db,setup});
 for(const dynamicTyres of [false,true]){
  const setup={tuning:{},dynamicTyres,suspension:{barF:13.8,camberGainF:-1.3,toeGainR:.12}};
  const h=make(setup),c=createCar(-2,20,h.setup);
  const groups=groupsOf(h.setup),columns=columnsOf(schemaOf(h.setup));
  assert.equal(columns.length,dynamicTyres?72:48);
  assert.equal(new Set(columns.map(m=>m.key)).size,columns.length);
  assert.equal('热态胎压' in groups,dynamicTyres);
  function reading(s){
   c.s=s;
   for(let i=0;i<4;i++){
    const d=c.dynamics.suspension;
    d.camber[i]=rad*(i-1.5+s*.01);
    d.toe[i]=rad*(.05*i-s*.001);
    d.speed[i]=.1*i-s*.002;
    d.damperForce[i]=250*i-5*s;
    d.barForce[i]=(i%2?1:-1)*(500+10*s);
   }
   return c;
  }
  h.reset(reading(-2));
  h.tick(.9,reading(16));
  const lap=h.tick(4.35,reading(103));
  assert.ok(lap.pb&&h.stored);
  assert.deepEqual(lap.rows.at(-1).lab,h.rows[0].lab);
  const reload=make(setup);
  assert.equal(reload.best.time,lap.time);
  assert.equal(make({...setup,suspension:null}).best,null);
  assert.equal(make({...setup,suspension:{}}).best,null);
  for(const s of [0,13,42.36,65,100]){
   const r=atDistance(reload.best,s);
   for(let i=0;i<4;i++){
    close(groups['动态外倾角'][i].get(r),i-1.5+s*.01);
    close(groups['动态束角'][i].get(r),.05*i-s*.001);
    close(groups['减振器速度'][i].get(r),.1*i-s*.002);
    close(groups['减振器力'][i].get(r),250*i-5*s);
    close(groups['防倾杆力'][i].get(r),(i%2?1:-1)*(500+10*s));
   }
  }
  reload.reset(reading(0));reload.tick(.316,reading(6.32));
  close(groups['动态束角'][2].get(reload.ghost()),.1-.00632);
  const lines=csv(reload.best,reload.setup).trim().split('\r\n');
  const header=lines[0].split(','),last=lines.at(-1).split(',');
  assert.equal(header.length,last.length);
  assert.equal(header.includes('fl_tread_c'),dynamicTyres);
  for(const [k,v] of Object.entries({set_suspension:1,set_dynamicTyres:+dynamicTyres,
   set_camberGainF:-1.3,set_toeGainR:.12,set_barF:13.8,fl_camber_deg:-.5,
   fr_toe_deg:-.05,rr_damper_m_s:.1,rl_damper_n:0,fr_bar_n:1500}))close(+last[header.indexOf(k)],v);
  assert.ok(csv(reload.best).startsWith(header.slice(0,11+columns.length).join(',')+'\r\n'));
  const raw=db.getItem(h.key),saved=JSON.parse(raw);
  assert.equal(saved.schema,dynamicTyres?5:4);
  const encoded=saved.rows[0][10];
  for(const broken of [null,encoded.slice(1),encoded+'0',encoded+'_',encoded.replace(/^./,'!'),
    '______'+encoded,encoded.repeat(6)]){
   saved.rows[0][10]=broken;
   db.setItem(h.key,JSON.stringify(saved));
   assert.equal(make(setup).best,null);
  }
 }
});

test('wheel channels, ABS groups and legacy PBs remain independent for every tyre and suspension layout',()=>{
 const db=storage();
 const make=setup=>new Hotlap({length:100,sectors:[13,65],storage:db,setup});
 const keys=new Set();
 assert.equal(make({wheels:true}).key,make().key);
 for(const dynamicTyres of [false,true])for(const suspension of [null,{}]){
  const base={tuning:{},dynamicTyres,suspension},legacy=make(base);
  const oldSchema=2+Number(dynamicTyres)+(suspension?2:0);
  assert.equal(schemaOf(legacy.setup),oldSchema);
  assert.equal(make({...base,abs:false}).key,legacy.key);
  const original=createCar(0,20,legacy.setup);
  legacy.reset(original);original.s=100;legacy.tick(5,original);
  const saved=db.getItem(legacy.key);
  assert.equal(csv(legacy.best,legacy.setup).includes('set_wheels'),false);
  for(const abs of [false,true]){
   const setup={...base,wheels:true,abs},h=make(setup);
   assert.equal(h.best,null);
   keys.add(h.key);
   assert.equal(h.setup.abs,abs);
   assert.equal(make(h.setup).key,h.key);
   const schema=schemaOf(h.setup),groups=groupsOf(h.setup);
   assert.equal(schema,oldSchema+4);
   const columns=columnsOf(schema);
   assert.equal(columns.length,columnsOf(oldSchema).length+16);
   assert.deepEqual(columns.slice(0,-16).map(m=>m.key),columnsOf(oldSchema).map(m=>m.key));
   const c=createCar(-2,20,h.setup);
   function reading(s){
    c.s=s;
    const w=c.dynamics.wheels;
    for(let i=0;i<4;i++){
     w.speed[i]=(s*.5-3+i*5)/3.6;
     w.slip[i]=i*.04-s*.002;
     w.release[i]=abs ? .1+i*.01+s*.002 : 0;
     w.brakeTorque[i]=10*i+100+2*s;
    }
    return c;
   }
   h.reset(reading(-2));
   h.tick(.9,reading(16));
   const lap=h.tick(4.35,reading(103));
   assert.ok(lap.pb&&h.stored);
   assert.deepEqual(lap.rows.at(-1).lab,h.rows[0].lab);
   const reload=make(setup);
   assert.equal(reload.best.time,lap.time);
   for(const s of [0,13,42.37,65,100]){
    const row=atDistance(reload.best,s);
    for(let i=0;i<4;i++){
     close(groups['轮周速度'][i].get(row),s*.5-3+i*5);
     close(groups['纵向滑移率'][i].get(row),i*4-s*.2);
     close(groups['ABS 减压'][i].get(row),abs?10+i+s*.2:0);
     close(groups['制动转矩'][i].get(row),10*i+100+2*s);
    }
   }
   reload.reset(reading(0));reload.tick(.316,reading(6.32));
   close(groups['纵向滑移率'][1].get(reload.ghost()),4-6.32*.2);
   const lines=csv(reload.best,reload.setup).trim().split('\r\n');
   const header=lines[0].split(','),last=lines.at(-1).split(',');
   assert.equal(header.length,last.length);
   assert.equal(new Set(header).size,header.length);
   assert.ok(csv(reload.best).startsWith(header.slice(0,11+columns.length).join(',')+'\r\n'));
   for(const [k,v] of Object.entries({set_dynamicTyres:+dynamicTyres,set_suspension:Number(!!suspension),
    set_wheels:1,set_abs:+abs,fl_wheel_km_h:47,fr_long_slip_pct:-16,
    rl_abs_release_pct:abs?32:0,rr_brake_torque_nm:330}))close(+last[header.indexOf(k)],v);
   const packed=JSON.parse(db.getItem(h.key));
   assert.equal(packed.schema,schema);
   db.setItem(h.key,saved);
   assert.equal(make(setup).best,null);
   // A single missing channel must not shift the remaining readings.
   packed.rows[1][10]=packed.rows[1][10].slice(0,-1);
   db.setItem(h.key,JSON.stringify(packed));
   assert.equal(make(setup).best,null);
  }
  assert.equal(make(base).best.time,5);
  assert.equal(db.getItem(legacy.key),saved);
 }
 assert.equal(keys.size,8);
});

test('full braking at 100 km/h records ABS release or wheel lock independently of car speed',()=>{
 const road=()=>({width:100,grade:0,heading:0,curvature:0,y:0});
 const db=storage();
 for(const abs of [true,false]){
  const setup={tuning:{},dynamicTyres:true,suspension:{},wheels:true,abs};
  const make=()=>new Hotlap({length:30,sectors:[10,25],storage:db,setup});
  const h=make(),c=createCar(0,100/3.6,h.setup);
  h.reset(c);
  for(let i=0;!h.last&&i<180;i++){
   const reason=stepCar(c,1/60,{brake:1},road);
   h.tick(1/60,c,reason);
  }
  assert.ok(h.last?.pb&&h.stored);
  const row=atDistance(make().best,25);
  assert.ok(row.speed>0&&row.brake===1);
  const read=group=>groupsOf(h.setup)[group].map(m=>m.get(row));
  assert.equal(read('ABS 减压').some(v=>v>0),abs);
  assert.equal(read('轮周速度').some(v=>v===0),!abs);
  assert.equal(read('纵向滑移率').some(v=>v===-100),!abs);
  assert.ok(read('制动转矩').every(v=>v>0));
 }
});

for(const wheels of [false,true])test('30 minutes of '+(wheels?88:72)+' channels fit the PB budget without delta drift',()=>{
 const db=storage(),setup={tuning:{},suspension:{},dynamicTyres:true,wheels};
 const length=20832,make=()=>new Hotlap({length,storage:db,setup});
 const h=make(),car=createCar(0,length/1800,h.setup),d=car.dynamics;
 h.reset(car);
 let lap;
 for(let k=1;k<=18000;k++){
  car.s=length*k/18000;
  const q=Math.sin(k*.43);
  for(let i=0;i<4;i++){
   const v=i%2?-q:q;
   d.wheelTravel[i]=.04*v;
   d.wheelLoad[i]=3500+1950*v;
   d.suspension.camber[i]=.045*v;
   d.suspension.toe[i]=.0023*v;
   d.suspension.speed[i]=.75*v;
   d.suspension.damperForce[i]=3220*v;
   d.suspension.barForce[i]=1230*v;
   d.tyres.treadC[i]=22+i+k/300;
   d.tyres.effectiveSlip[i]=.12*v;
   if(wheels){
    d.wheels.speed[i]=12+v*6;
    d.wheels.slip[i]=.75*v;
    d.wheels.release[i]=Math.max(0,-v);
    d.wheels.brakeTorque[i]=Math.max(0,-v*3100);
   }
  }
  lap=h.tick(.1,car);
 }
 assert.ok(lap?.pb&&h.stored);
 assert.ok(db.getItem(h.key).length<4_000_000);
 const best=make().best;
 close(best.time,1800);
 assert.equal(best.rows.length,lap.rows.length);
 for(const i of [0,65,7003,14444,best.rows.length-1]){
  for(const m of columnsOf(wheels?9:5))close(m.get(best.rows[i]),m.get(lap.rows[i]),.5/m.scale+1e-9);
 }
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
 run(slow,8); // Seed this tab's cache before the other tab improves the PB.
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
