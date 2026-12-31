// Simulation seconds and unwrapped metres at the input. Saved rows are lap-local.
// The PB drives two independent lookups: elapsed time for the car, location for Δ.
import {shadowTrial} from '../drive_shadow.js';
import {wrap} from '../drive_net.js';
import {raceSetup} from './setup.js';
import {fields as tuningFields} from './tuning.js';
import {suspensionFields} from './suspension.js';
import {captureLab,instruments,columnsForLab,columnsOf,schemaOf} from './instruments.js';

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
function lookup(rows,key,value,interpolate=between){
 if(!Number.isFinite(value)||!rows?.length||value<rows[0][key]||value>rows.at(-1)[key])return null;
 let lo=0,hi=rows.length-1;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(rows[mid][key]<value)lo=mid+1;
  else hi=mid;
 }
 const a=rows[lo-1],b=rows[lo];
 return b[key]===value?b:interpolate(a,b,(value-a[key])/(b[key]-a[key]));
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
 if(lab)header.push(...columnsForLab(lab).map(m=>m.key));
 if(lab&&setup?.tuning){
  header.push('chassis','esp',...tuningFields.map(f=>'set_'+f.key));
  config.push(setup.chassis,Number(setup.esp),...tuningFields.map(f=>setup.tuning[f.key]));
  if(setup.dynamicTyres||setup.suspension||setup.wheels){
   header.push('set_dynamicTyres');config.push(Number(!!setup.dynamicTyres));
  }
  if(setup.suspension){
   header.push('set_suspension',...suspensionFields.map(f=>'set_'+f.key));
   config.push(1,...suspensionFields.map(f=>setup.suspension[f.key]));
  }else if(setup.wheels){
   header.push('set_suspension');config.push(0);
  }
  if(setup.wheels){
   header.push('set_wheels','set_abs');config.push(1,Number(setup.abs!==false));
  }
 }
 const lines=[header.join(',')];
 for(const p of lap?.rows??[]){
  const values=[...fields(p).map(x=>round(x,6)),round(p.speed*3.6,3)];
  if(lab)values.push(...p.lab.map(x=>round(x,5)),...config);
  lines.push(values.join(','));
 }
 return lines.join('\r\n')+'\r\n';
}

// Sending all 88 channels to localStorage as decimal arrays can exceed 5 MB
// on a 30-minute lap. Schemas 4+ encode the signed deltas with five payload
// bits and one continuation bit per JSON-safe ASCII character. The ten
// original timing and ghost fields keep their full previous precision.
const alphabet='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
function packDelta(delta){
 let value=delta<0?-2*delta-1:2*delta,encoded='';
 while(value>=32){
  encoded+=alphabet[(value&31)|32];
  value>>>=5;
 }
 return encoded+alphabet[value];
}
function unpackDeltas(text,count){
 if(typeof text!=='string'||text.length<count||text.length>5*count)return null;
 const deltas=[];
 let value=0,shift=0;
 for(const c of text){
  const digit=alphabet.indexOf(c);
  if(digit===-1||shift>20||shift&&digit===0)return null;
  value|=(digit&31)<<shift;
  if(digit>=32){shift+=5;continue}
  deltas.push((value>>>1)^-(value&1));
  value=shift=0;
 }
 return !shift&&deltas.length===count?deltas:null;
}

function lapEncoder(schema){
 // Keep exact times at all gates. Limit precision of analog channels for storage.
 const columns=columnsOf(schema),packed=[];
 // Schemas 3+ store deltas of the rounded readings. Slowly changing tyre
 // channels then use few digits, without accumulating quantization drift.
 const previous=columns.map(()=>0);
 function append(p){
  const row=[p.t,round(p.s,4),round(p.offset),round(p.angle,6),round(p.speed),
   Math.round(p.rpm),p.gear,round(p.steer),round(p.throttle),round(p.brake)];
  let deltas='';
  for(let i=0;i<columns.length;i++){
   const value=Math.round(p.lab[i]*columns[i].scale);
   const delta=value-previous[i];
   if(schema>=4)deltas+=packDelta(delta);
   else row.push(delta);
   if(schema>=3)previous[i]=value;
  }
  if(schema>=4)row.push(deltas);
  packed.push(JSON.stringify(row));
 }
 // Spread packing over the lap at 10 Hz. The last sample is provisional
 // until the next one arrives, since an exact timing gate can replace it.
 function through(rows){
  while(packed.length<rows.length)append(rows[packed.length]);
 }
 return {through,encode(lap,sectors){
  through(lap.rows);
  const meta=JSON.stringify({schema,length:lap.distance,sectors,splits:lap.splits});
  return meta.slice(0,-1)+',"rows":['+packed.join(',')+']}';
 }};
}
function decode(text,length,sectors,schema){
 if(!text||text.length>(schema>1?5000000:3500000))return null;
 let data;
 try{data=JSON.parse(text)}catch{return null}
 if(data?.schema!==schema||data.length!==length||JSON.stringify(data.sectors)!==JSON.stringify(sectors))return null;
 const {splits,rows:packed}=data,gates=[...sectors,length];
 if(!Array.isArray(splits)||splits.length!==gates.length||!splits.every(t=>Number.isFinite(t)&&t>0)||
    !Array.isArray(packed)||packed.length<2||packed.length>MAX_SECONDS*HZ+gates.length+1)return null;
 const rows=[],columns=columnsOf(schema),previous=columns.map(()=>0);
 for(const r of packed){
  if(!Array.isArray(r)||r.length!==FIELDS.length+(schema>=4?1:columns.length))return null;
  const deltas=schema>=4?unpackDeltas(r[FIELDS.length],columns.length):null;
  if((schema>=4&&!deltas)||!FIELDS.every((_,i)=>Number.isFinite(r[i])))return null;
  const [t,s,offset,angle,speed,rpm,gear,steer,throttle,brake]=r;
  if(t>MAX_SECONDS||s>length+.0001||Math.abs(offset)>50||Math.abs(angle)>Math.PI+.001||
   speed<0||speed>MAX_RATE||rpm<0||rpm>20000||!Number.isInteger(gear)||gear<0||gear>7||
   Math.abs(steer)>1||throttle<0||throttle>1||brake<0||brake>1)return null;
  const prev=rows.at(-1);
  if(!prev?(t!==0||s!==0):(t<=prev.t||t-prev.t>1/HZ+.001||s<prev.s||s-prev.s>MAX_RATE*(t-prev.t)+.001))return null;
  const row={t,s,offset,angle,speed,rpm,gear,steer,throttle,brake};
  if(columns.length){
   row.lab=[];
   for(let i=0;i<columns.length;i++){
    const raw=deltas?deltas[i]:r[FIELDS.length+i];
    const value=previous[i]+raw;
    if(!Number.isInteger(raw)||Math.abs(value)>1e6)return null;
    const reading=value/columns[i].scale;
    if(i>=instruments.length&&(reading<columns[i].range[0]||reading>columns[i].range[1]))return null;
    row.lab.push(reading);
    if(schema>=3)previous[i]=value;
   }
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
 // Valid PBs are monotone. Skip interpolation of all engineering channels
 // for the 4,167 speed samples and each live delta lookup.
 const probe=(a,b,u)=>({t:a.t+(b.t-a.t)*u,offset:a.offset+(b.offset-a.offset)*u,
  speed:a.speed+(b.speed-a.speed)*u});
 const read=s=>lookup(lap.rows,'s',s,probe);
 const raw=Array.from({length:n+1},(_,i)=>read(i===n?lap.distance:lap.distance*i/n).speed);
 return shadowTrial({
  first:0,last:lap.distance,raw,
  at(s){
   const distance=Math.min(s,lap.distance),p=read(distance);
   return [p.t,distance,p.offset,p.speed];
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
  try{
   const raw=this.storage?.getItem(this.key);
   // Recheck other tabs at the line without decoding an unchanged engineering
   // lap on the same frame that has to deliver the next steering update.
   if(this.saved&&raw===this.saved.raw)return this.saved.lap;
   const lap=decode(raw,this.length,this.sectors,schemaOf(this.setup));
   this.saved=lap?{raw,lap}:null;
   return lap;
  }
  catch{this.stored=false;return null}
 }
 reset(car){
  this.active=false;
  this.encoder=null;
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
  this.encoder=this.storage?lapEncoder(schemaOf(this.setup)):null;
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
  if(!this.invalid)this.encoder?.through(this.rows);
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
   if(this.storage){
    const raw=this.encoder.encode(best,this.sectors);
    this.storage.setItem(this.key,raw);
    this.saved={raw,lap:best};
   }
   this.stored=!!this.storage;
  }catch{this.stored=false}
  return lap;
 }
 tick(dt,car,reason=''){
  const b=readCar(car),a=this.previous;
  if(!finite(b)||!Number.isFinite(dt)||dt<0){this.invalidate('采样中断');return null}
  if(this.setup.tuning&&(b.lab?.length!==columnsOf(schemaOf(this.setup)).length||
     a&&a.lab?.length!==b.lab.length)){this.invalidate('遥测配置不匹配');return null}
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
