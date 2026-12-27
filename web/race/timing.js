// Simulation seconds and unwrapped metres at the input. Saved rows are lap-local.
// The PB drives two independent lookups: elapsed time for the car, location for Δ.
import {shadowTrial} from '../drive_shadow.js';
import {wrap} from '../drive_net.js';
import {raceSetup} from './setup.js';
import {fields as tuningFields} from './tuning.js';
import {captureLab,instruments} from './instruments.js';

const KEY='roadlab.racing.nordschleife.2025.v1';
const FIELDS=['t','s','offset','angle','speed','rpm','gear','steer','throttle','brake'];
const HZ=10, MAX_SECONDS=1800, MAX_RATE=110;
const round=(x,d=4)=>+x.toFixed(d);
const fields=(p)=>FIELDS.map(k=>p[k]);
const finite=p=>FIELDS.every(k=>Number.isFinite(p[k]))&&(!p.lab||p.lab.every(Number.isFinite));
function readCar(c){
 const row={t:0,s:c.s,offset:c.offset??0,angle:c.angle??0,speed:c.speed??0,
  rpm:c.rpm??0,gear:c.gear??1,steer:c.steer??0,throttle:c.throttle??0,brake:c.brake??0};
 if(c.dynamics?.raceEngine)row.lab=captureLab(c.dynamics);
 return row;
}
function between(a,b,u){
 const blend=k=>a[k]+(b[k]-a[k])*u;
 const row={t:blend('t'),s:blend('s'),offset:blend('offset'),angle:wrap(a.angle+wrap(b.angle-a.angle)*u),
  speed:blend('speed'),rpm:blend('rpm'),gear:u<.5?a.gear:b.gear,
  steer:blend('steer'),throttle:blend('throttle'),brake:blend('brake')};
 if(a.lab&&b.lab)row.lab=a.lab.map((v,i)=>v+(b.lab[i]-v)*u);
 return row;
}
function lookup(rows,key,value){
 if(!Number.isFinite(value)||!rows?.length||value<rows[0][key]||value>rows.at(-1)[key])return null;
 let lo=0,hi=rows.length-1;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(rows[mid][key]<value)lo=mid+1;
  else hi=mid;
 }
 const a=rows[lo-1],b=rows[lo];
 return b[key]===value?b:between(a,b,(value-a[key])/(b[key]-a[key]));
}

// A spin can cause repeat visits on an invalid lap. Use first passages on the
// distance chart while keeping all reverse samples in the original CSV.
const passages=new WeakMap();
export function atDistance(lap,s){
 if(!lap?.rows?.length)return null;
 let rows=lap.rows;
 if(lap.invalid){
  if(!passages.has(rows)){
   const forward=[];
   for(const p of rows)if(!forward.length||p.s>=forward.at(-1).s)forward.push(p);
   passages.set(rows,forward);
  }
  rows=passages.get(rows);
 }
 return lookup(rows,'s',s);
}
export function csv(lap,setup){
 const lab=lap?.rows?.[0]?.lab;
 const header=['time_s','distance_m','offset_m','heading_error_rad','speed_m_s','rpm','gear','steer','throttle','brake','speed_km_h'];
 const config=[];
 if(lab)header.push(...instruments.map(m=>m.key));
 if(lab&&setup?.tuning){
  header.push('chassis','esp',...tuningFields.map(f=>'set_'+f.key));
  config.push(setup.chassis,Number(setup.esp),...tuningFields.map(f=>setup.tuning[f.key]));
 }
 const lines=[header.join(',')];
 for(const p of lap?.rows??[]){
  const values=[...fields(p).map(x=>round(x,6)),round(p.speed*3.6,3)];
  if(lab)values.push(...p.lab.map(x=>round(x,5)),...config);
  lines.push(values.join(','));
 }
 return lines.join('\r\n')+'\r\n';
}

function encode(lap,sectors){
 // Keep exact times at all gates. Limit precision of analog channels for storage.
 const schema=lap.rows[0].lab?2:1;
 const rows=lap.rows.map(p=>{
  const row=[p.t,round(p.s,4),round(p.offset),round(p.angle,6),round(p.speed),
   Math.round(p.rpm),p.gear,round(p.steer),round(p.throttle),round(p.brake)];
  if(schema===2)row.push(...p.lab.map((x,i)=>Math.round(x*instruments[i].scale)));
  return row;
 });
 return JSON.stringify({schema,length:lap.distance,sectors,splits:lap.splits,rows});
}
function decode(text,length,sectors,lab){
 if(!text||text.length>(lab?5000000:3500000))return null;
 let data;
 try{data=JSON.parse(text)}catch{return null}
 if(data?.schema!==(lab?2:1)||data.length!==length||JSON.stringify(data.sectors)!==JSON.stringify(sectors))return null;
 const {splits,rows:packed}=data,gates=[...sectors,length];
 if(!Array.isArray(splits)||splits.length!==gates.length||!splits.every(t=>Number.isFinite(t)&&t>0)||
    !Array.isArray(packed)||packed.length<2||packed.length>MAX_SECONDS*HZ+gates.length+1)return null;
 const rows=[];
 for(const r of packed){
  if(!Array.isArray(r)||r.length!==FIELDS.length+(lab?instruments.length:0)||!r.every(Number.isFinite))return null;
  const [t,s,offset,angle,speed,rpm,gear,steer,throttle,brake]=r;
  if(t>MAX_SECONDS||s>length+.0001||Math.abs(offset)>50||Math.abs(angle)>Math.PI+.001||
   speed<0||speed>MAX_RATE||rpm<0||rpm>20000||!Number.isInteger(gear)||gear<0||gear>7||
   Math.abs(steer)>1||throttle<0||throttle>1||brake<0||brake>1)return null;
  const prev=rows.at(-1);
  if(!prev?(t!==0||s!==0):(t<=prev.t||t-prev.t>1/HZ+.001||s<prev.s||s-prev.s>MAX_RATE*(t-prev.t)+.001))return null;
  const row={t,s,offset,angle,speed,rpm,gear,steer,throttle,brake};
  if(lab){
   const values=r.slice(FIELDS.length);
   if(!values.every(x=>Number.isInteger(x)&&Math.abs(x)<=1e6))return null;
   row.lab=values.map((x,i)=>x/instruments[i].scale);
  }
  rows.push(row);
 }
 const time=rows.at(-1).t;
 if(Math.abs(rows.at(-1).s-length)>.0001||Math.abs(splits.reduce((a,b)=>a+b,0)-time)>.000001)return null;
 rows.at(-1).s=length;
 let at=0;
 for(const [i,s] of gates.entries()){
  at+=splits[i];
  const p=lookup(rows,'t',Math.min(at,time));
  if(!p||Math.abs(p.s-s)>.001)return null;
 }
 return {time,distance:length,splits,rows,invalid:'',pb:true};
}

// Reuse RoadLab's spatial trial: error averages are sampled every ~5 m, so a
// slow turn doesn't carry extra weight. Its delta convention is lead-positive.
function trial(lap){
 if(!lap)return null;
 const n=Math.ceil(lap.distance/5);
 const raw=Array.from({length:n+1},(_,i)=>atDistance(lap,i===n?lap.distance:lap.distance*i/n).speed);
 return shadowTrial({
  first:0,last:lap.distance,raw,
  at(s){
   const p=atDistance(lap,Math.min(s,lap.distance));
   return [p.t,p.s,p.offset,p.speed];
  }
 },false,0);
}
function browserStorage(){
 try{return globalThis.window?.localStorage}catch{return null}
}
export class Hotlap{
 constructor({length=20832,sectors=[length/3,2*length/3],storage=browserStorage(),key=KEY,setup}={}){
  const gates=[0,...sectors,length];
  if(!gates.every((s,i)=>Number.isFinite(s)&&(!i||s>gates[i-1])))throw new RangeError('Unordered timing gates');
  this.length=length;
  this.sectors=[...sectors];
  this.storage=storage;
  this.setup=raceSetup(setup);
  // Keep existing PBs in the original stock/ESP-on group.
  this.key=this.setup.id==='stock-esp-on'?key:key+'.'+this.setup.id;
  this.stored=!!storage;
  this.best=this.readBest();
  this.last=null;
  this.reset();
 }
 readBest(){
  try{return decode(this.storage?.getItem(this.key),this.length,this.sectors,!!this.setup.tuning)}
  catch{this.stored=false;return null}
 }
 reset(car){
  this.active=false;
  this.elapsed=this.distance=0;
  this.invalid='';
  this.splits=[];
  this.previous=car?readCar(car):null;
  this.origin=car?Math.ceil(car.s/this.length)*this.length:0;
  this.comparison=null;
  this.rows=[];
  this.reference=this.best;
  if(car&&car.s===this.origin)this.start(this.previous);
 }
 start(p){
  this.active=true;
  this.elapsed=this.distance=this.splitStart=0;
  this.invalid='';
  this.splits=[];
  this.sampleIndex=1;
  this.head={...p,s:0,t:0};
  this.rows=[this.head];
  this.reference=this.best;
  this.trial=trial(this.reference);
  this.measure();
 }
 measure(){
  this.comparison=this.trial?.measure({roadS:this.distance,roadR:this.head.offset,v:this.head.speed},this.elapsed)??null;
 }
 delta(){return this.comparison?-this.comparison.delta:null}
 ghost(){return this.active?lookup(this.reference?.rows,'t',this.elapsed):null}
 invalidate(reason){
  if(this.active&&!this.invalid&&reason)this.invalid=reason;
 }
 snapshot(){
  if(!this.active)return null;
  const rows=this.rows.slice();
  if(rows.at(-1).t<this.elapsed)rows.push(this.head);
  return {time:this.elapsed,distance:this.distance,splits:this.splits.slice(),invalid:this.invalid,
   rows,pb:false,reference:this.reference};
 }
 capture(p){
  if(p.t>MAX_SECONDS)return;
  if(p.t-this.rows.at(-1).t<1e-9&&this.rows.length>1)this.rows.pop();
  this.rows.push(p);
 }
 advance(p){
  const a=this.head;
  if(p.t<=a.t)return;
  if(p.t>MAX_SECONDS)this.invalidate('单圈超过 30 分钟');
  const sampleTo=t=>{
   while(this.sampleIndex/HZ<=Math.min(t,MAX_SECONDS)){
    const u=this.sampleIndex++/HZ;
    this.capture({...between(a,p,(u-a.t)/(p.t-a.t)),t:u});
   }
  };
  while(this.splits.length<this.sectors.length&&p.s>=this.sectors[this.splits.length]){
   const gate=this.sectors[this.splits.length];
   const cross=between(a,p,(gate-a.s)/(p.s-a.s));
   sampleTo(cross.t);
   this.capture({...cross,s:gate});
   this.splits.push(cross.t-this.splitStart);
   this.splitStart=cross.t;
  }
  sampleTo(p.t);
  this.head=p;
  this.distance=Math.max(0,p.s);
  this.elapsed=p.t;
  this.measure();
 }
 finish(){
  this.splits.push(this.elapsed-this.splitStart);
  const lap=this.snapshot();
  this.last=lap;
  if(lap.invalid||this.best&&lap.time>=this.best.time)return lap;
  // Another tab may have set a faster PB during this run.
  const saved=this.readBest();
  if(saved&&saved.time<=lap.time){this.best=saved;return lap}
  lap.pb=true;
  const {reference,...best}=lap; // Never retain a chain of prior ghosts.
  this.best=best;
  try{
   this.storage?.setItem(this.key,encode(best,this.sectors));
   this.stored=!!this.storage;
  }catch{this.stored=false}
  return lap;
 }
 tick(dt,car,reason=''){
  const b=readCar(car),a=this.previous;
  if(!finite(b)||!Number.isFinite(dt)||dt<0){this.invalidate('采样中断');return null}
  if(!a){this.reset(car);return null}
  if(!dt)return null;
  this.previous=b;
  const ds=b.s-a.s;
  if(Math.abs(ds)>this.length){
   this.reset(car);this.invalidate('位置跳变');return null;
  }
  if(!reason&&ds<0)reason='逆向行驶';
  if(!reason&&ds>dt*MAX_RATE+.00001)reason='位置跳变';
  if(!this.active){
   if(a.s>=this.origin||b.s<this.origin)return null;
   this.start(between(a,b,(this.origin-a.s)/ds));
   dt*= (b.s-this.origin)/ds;
  }
  this.invalidate(reason);
  const end={...b,t:this.elapsed+dt,s:b.s-this.origin};
  if(end.s<this.length){this.advance(end);return null}

  const cross=between(this.head,end,(this.length-this.head.s)/(end.s-this.head.s));
  this.advance({...cross,s:this.length});
  const lap=this.finish();
  this.origin+=this.length;
  this.start(cross);
  this.invalidate(reason);
  this.advance({...b,t:end.t-cross.t,s:b.s-this.origin});
  return lap;
 }
}
