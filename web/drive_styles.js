import {standard as defaultProfile} from './drive_sim.js';
import {vehicleSpecs} from './drive_dynamics.js';

const bounded=(v,a,b)=>Math.min(b,Math.max(a,v));
const rounded=v=>Number(v.toFixed(3));
// Statistics operate on 5 Hz manual samples. Fit only supported measurements.
export const METRICS=[
 ['cruise','巡航倍率','×',.7,1.1,15,.5,'直道稳速，车速 ÷ 限速'],
 ['headway','跟车时距','s',1.15,2.8,15,.5,'稳定跟车，前车净距 ÷ 车速'],
 ['accel','加速强度','m/s²',1.2,3.5,6,.75,'踩油门时的正加速度'],
 ['brake','制动强度','m/s²',2,5.5,6,.75,'踩刹车时的减速度'],
 ['corner','转弯倍率','×',.7,1.18,8,.5,'转弯横向加速度与 2.5 m/s² 比值的平方根']
];
export function fit(rows){return calculate(rows,collisionWindow(rows))}
function collisionWindow(rows,tags,modelIds){
 const unsafe=new Set();
 const isolated=i=>tags&&(tags[i]==='trial'||tags[i]==='legacy');
 rows.forEach((r,i)=>{
  if(!r[12]||isolated(i))return;
  unsafe.add(i);
  for(const dir of [-1,1])for(let d=1;d<=10;d++){
   const j=i+dir*d;
   if(!rows[j]||isolated(j)||modelIds?.[j]!==modelIds?.[i])break;
   unsafe.add(j);
  }
 });
 return unsafe;
}
function calculate(rows,unsafe){
 const bins=METRICS.map(()=>[]);
 for(let i=0;i<rows.length;i++){
  if(unsafe.has(i))continue;
  const [,,,v,a,,gas,brake,gap,limit,rate,turn]=rows[i];
  if(v<1)continue;
  const straight=!turn&&Math.abs(rate)<.08,stable=straight&&v>4&&Math.abs(a)<.8;
  if(stable&&limit>0&&(gap===null||gap>v*3.5))bins[0].push(v/limit);
  if(stable&&gap>0&&gap<=v*3.5)bins[1].push(gap/v);
  if(straight&&gas>.08&&a>.45&&brake<.04)bins[2].push(a);
  if(brake>.08&&a<-.65)bins[3].push(-a);
  if(v>2.5&&Math.abs(rate)>.11&&turn)bins[4].push(Math.sqrt(v*Math.abs(rate)/2.5));
 }
 const profile={},stats=[];
 METRICS.forEach(([k,,,low,high,need,p],i)=>{
  const sorted=bins[i].sort((a,b)=>a-b),n=sorted.length;
  const value=n>=need?sorted[Math.floor((n-1)*p)]:null;
  const weight=n/(n+need);
  profile[k]=value==null?defaultProfile[k]:rounded(defaultProfile[k]*(1-weight)+bounded(value,low,high)*weight);
  stats.push({n,need,value});
 });
 return {profile,stats,ready:stats.some(s=>s.value!=null)};
}

export const roads={city:'湾岸市区',mountain:'松岚山道',highway:'环湾高速'};
export const roadKey=(road,wet)=>road+(wet?'.wet':'.dry');
export const scopes=Object.keys(roads).flatMap(k=>[roadKey(k,false),roadKey(k,true)]);
export const allowedTag=t=>scopes.includes(t)||['link','trial','legacy','adverse'].includes(t);

// The same trip can visit all three regions in either direction. Keep
// ramps and the coastal connector out of both adjacent training sets.
export function roadContext(road,s){
 if(s==null)return 'city';
 if(s>=0&&s<road.entry-240)return 'mountain';
 if(s>=road.entry+235&&s<=road.exit-235)return 'highway';
 return 'link';
}

// Keep the 13-column v1 rows readable by the shadow driver. If an older
// tab overwrites them, discard the stale tags rather than shift labels.
function rowStamp(rows){
 let state=0;
 const json=JSON.stringify(rows);
 for(let i=0;i<json.length;i++)state=(Math.imul(31,state)+json.charCodeAt(i))|0;
 return state;
}
const knownModel=id=>typeof id==='string'&&Object.hasOwn(vehicleSpecs,id);
export function validModelIds(rows,ids){
 return Array.isArray(ids)&&ids.length===rows.length&&ids.every(id=>id===null||knownModel(id));
}
export function packTags(rows,tags,modelIds){return {stamp:rowStamp(rows),tags,modelIds}}
export function readTags(rows,meta){
 return Array.isArray(meta?.tags)&&meta.tags.length===rows.length&&meta.tags.every(allowedTag)&&
  meta.stamp===rowStamp(rows)?meta.tags:Array(rows.length).fill('legacy');
}
// Never infer a car from the currently open garage, even on old single-car exports.
export function readModelIds(rows,meta){
 return validModelIds(rows,meta?.modelIds)&&meta.stamp===rowStamp(rows)?meta.modelIds:Array(rows.length).fill(null);
}
export function splitRows(rows,tags,modelIds,modelId){
 const groups=Object.fromEntries(scopes.map(id=>[id,{all:[],usable:[],collision:0,speeding:0}]));
 const skipped={trial:0,legacy:0,link:0,adverse:0};
 const scoped=modelIds!==undefined||modelId!==undefined;
 if(scoped&&(!knownModel(modelId)||!validModelIds(rows,modelIds)))return {groups,skipped};
 // Mask in time order before splitting. A collision just beyond a road
 // boundary must also exclude the approach on the preceding segment.
 const unsafe=collisionWindow(rows,tags,modelIds);
 rows.forEach((r,i)=>{
  if(scoped&&modelIds[i]!==modelId)return;
  const tag=tags[i],g=Object.hasOwn(groups,tag)?groups[tag]:null;
  if(!g){skipped[Object.hasOwn(skipped,tag)?tag:'legacy']++;return}
  g.all.push(r);
  if(unsafe.has(i)){g.collision++;return}
  if(r[3]>r[9]){g.speeding++;return}
  g.usable.push(r);
 });
 return {groups,skipped};
}
// Personalization may ask for more space or gentler turns. It cannot
// shorten default headway, raise cruise above the limit, or defer braking.
export function guardStyle(p,wet=false){
 const result={};
 for(const [k,,,low,high] of METRICS){
  const normal=defaultProfile[k];
  const v=Number.isFinite(p?.[k])?bounded(p[k],low,high):normal;
  result[k]=k==='headway'?Math.max(normal,v):k==='accel'&&!wet?v:Math.min(normal,v);
 }
 return result;
}
export function resolveStyle(applied,road,wet=false){
 if(!Object.hasOwn(roads,road))return {...defaultProfile};
 return guardStyle(applied[roadKey(road,wet)],wet);
}
export function fitGroup(group,base,wet=false){
 const fit=calculate(group.usable,new Set());
 const next={...base};
 for(const [i,[k]] of METRICS.entries()){
  if(fit.stats[i].value!=null)next[k]=fit.profile[k];
 }
 const candidate=guardStyle(next,wet);
 return {...fit,candidate,limited:METRICS.filter(([k])=>next[k]!==candidate[k]).map(([k])=>k)};
}
