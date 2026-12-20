import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {roadContext,roadKey,scopes,readTags,readModelIds,validModelIds,packTags,splitRows,fitGroup,guardStyle,resolveStyle} from './web/drive_styles.js';

const net=makeNet(),road=net.express;
const sample=(i,{v=12,a=0,gas=0,brake=0,gap=null,limit=16,turn=0,hit=0}={})=>
 [i/5,0,-i,v,a,0,gas,brake,gap,limit,turn,+!!turn,hit];
const repeat=(n,props)=>Array.from({length:n},(_,i)=>sample(i,props));

test('actual route positions select the same road types in either direction',()=>{
 const sequence=key=>{
  const trip=new RoadTrip(net,23,key),result=[];
  for(const p of trip.route.points){
   const here=roadContext(road,p.roadS);
   if(here!==result.at(-1))result.push(here);
  }
  return result;
 };
 assert.deepEqual(sequence('city'),['city']);
 const forward=['mountain','link','highway','link'];
 assert.deepEqual(sequence('loop'),forward);
 assert.deepEqual(sequence('reverse'),[...forward].reverse());
 // Even a journey labelled "highway" starts before the entrance ramp.
 assert.equal(roadContext(road,new RoadTrip(net,23,'highway').car.roadS),'mountain');
 assert.equal(roadContext(road,null),'city');
 for(const s of [road.entry-240,road.entry,road.entry+234,road.exit-234,road.exit,road.length-20]){
  assert.equal(roadContext(road,s),'link');
 }
 for(const s of [road.entry+235,road.bridge,road.exit-235])assert.equal(roadContext(road,s),'highway');
});

test('six independent fits and applied preferences cannot leak between roads or weather',()=>{
 const rows=[],tags=[],applied={};
 assert.equal(new Set(scopes).size,6);
 for(let i=0;i<15;i++)for(const [j,tag] of scopes.entries()){
  rows.push(sample(rows.length,{v:15+j*.8,limit:20}));tags.push(tag);
 }
 const {groups}=splitRows(rows,tags);
 for(const [i,tag] of scopes.entries()){
  const fit=fitGroup(groups[tag],standard,tag.endsWith('.wet'));
  assert.equal(fit.stats[0].n,15);
  assert.ok(Math.abs(fit.stats[0].value-(15+i*.8)/20)<1e-9);
  applied[tag]=fit.candidate;
 }
 const selected=[];
 for(const region of ['city','mountain','highway'])for(const wet of [false,true]){
  const p=resolveStyle(applied,region,wet);
  selected.push(p.cruise);
  assert.deepEqual(p,applied[roadKey(region,wet)]);
  p.mergeLead=3;
  assert.equal(resolveStyle(applied,region,wet).mergeLead,undefined);
 }
 assert.equal(new Set(selected).size,6);
 delete applied['city.wet'];
 assert.deepEqual(resolveStyle(applied,'city',true),standard);
 for(const region of ['link','trial','legacy','unknown'])assert.deepEqual(resolveStyle(applied,region),standard);
});

test('a car never borrows another car’s evidence or unknown historical samples',()=>{
 const rows=[...repeat(15,{v:12}),...repeat(14,{v:15}),...repeat(60,{v:14})];
 const ids=[...Array(15).fill('2025'),...Array(14).fill('2027'),...Array(60).fill(null)];
 const tags=rows.map(()=>'city.dry');
 const fit=(car,labels=ids)=>fitGroup(splitRows(rows,tags,labels,car).groups['city.dry'],standard);
 assert.equal(fit('2025').stats[0].value,.75);
 assert.equal(fit('2027').stats[0].n,14);
 assert.equal(fit('2027').ready,false);
 for(const car of [null,undefined,'unknown','toString',2025])assert.equal(fit(car).ready,false);
 assert.equal(fit('2025',ids.slice(1)).ready,false);
 assert.equal(fit('2025',null).ready,false);
});

test('a collision window ends at a vehicle boundary, including unknown cars',()=>{
 for(const boundary of ['2027',null]){
  const ids=[...Array(15).fill('2025'),boundary,...Array(15).fill('2025')];
  const rows=ids.map((id,i)=>sample(i,{hit:+(i===14||i===15)}));
  const tags=rows.map(()=>'city.dry');
  const {groups}=splitRows(rows,tags,ids,'2025');
  assert.equal(groups['city.dry'].collision,11);
  assert.equal(groups['city.dry'].usable.length,19);
 }
});

test('model metadata is row-aligned, optional in older archives and strict on import',()=>{
 const rows=repeat(3),tags=rows.map(()=>'city.dry'),ids=['2025',null,'2027'];
 const meta=JSON.parse(JSON.stringify(packTags(rows,tags,ids)));
 assert.deepEqual(readModelIds(rows,meta),ids);
 const unknown=[null,null,null];
 assert.deepEqual(readModelIds(rows,packTags(rows,tags)),unknown);
 assert.deepEqual(readModelIds([...rows].reverse(),meta),unknown);
 for(const bad of [null,{},ids.slice(1),['2025',2027,null],['toString','2027',null]]){
  assert.equal(validModelIds(rows,bad),false);
  assert.deepEqual(readModelIds(rows,{...meta,modelIds:bad}),unknown);
 }
});

test('13-column records survive round trips and unmatched context metadata fails closed',()=>{
 const rows=repeat(18),tags=rows.map((_,i)=>scopes[i%6]);
 const copy=JSON.parse(JSON.stringify({rows,meta:packTags(rows,tags)}));
 assert.deepEqual(readTags(copy.rows,copy.meta),tags);
 assert.ok(rows.every(r=>r.length===13));
 const unlabelled=rows.map(()=>'legacy');
 for(const meta of [undefined,null,{},packTags(rows,tags.slice(1)),
  packTags(rows,[...tags.slice(1),'__proto__']),packTags([...rows].reverse(),tags)]){
  assert.deepEqual(readTags(rows,meta),unlabelled);
 }
 const replaced=rows.map(r=>r.slice());
 replaced[5][3]+=.01;
 assert.deepEqual(readTags(replaced,copy.meta),unlabelled);
});

test('trial, connector and legacy data remain in the archive without completing a daily fit',()=>{
 const tags=['legacy','trial','link','city.dry'].flatMap(k=>Array(k==='city.dry'?14:20).fill(k));
 const {groups,skipped}=splitRows(repeat(tags.length),tags);
 assert.deepEqual(skipped,{trial:20,link:20,legacy:20,adverse:0});
 assert.equal(groups['city.dry'].all.length,14);
 for(const group of Object.values(groups))assert.equal(fitGroup(group,standard).ready,false);
});

test('the collision exclusion window spans a road change before grouping',()=>{
 const rows=Array.from({length:33},(_,i)=>sample(i,{hit:+(i===16)}));
 const tags=rows.map((_,i)=>i<16?'city.dry':i===16?'link':'mountain.dry');
 const {groups}=splitRows(rows,tags);
 assert.deepEqual(groups['city.dry'].usable,rows.slice(0,6));
 assert.deepEqual(groups['mountain.dry'].usable,rows.slice(27));
 for(const key of ['city.dry','mountain.dry']){
  assert.equal(groups[key].collision,10);
  assert.equal(fitGroup(groups[key],standard).ready,false);
 }
});

test('an unrelated trial or unlabelled collision cannot erase valid daily evidence',()=>{
 for(const boundary of ['trial','legacy']){
  const tags=[...Array(15).fill('city.dry'),boundary,...Array(15).fill('city.wet')];
  const rows=tags.map((tag,i)=>sample(i,{hit:+(tag===boundary)}));
  const {groups}=splitRows(rows,tags);
  for(const key of ['city.dry','city.wet']){
   const group=groups[key];
   assert.equal(group.collision,0);
   assert.equal(group.usable.length,15);
   assert.ok(fitGroup(group,standard).ready);
  }
 }
});

test('a daily collision window ends at a separate trial or legacy section in both directions',()=>{
 const tags=['city.dry','trial','mountain.dry','link','highway.dry','legacy','city.wet'];
 const rows=tags.map((tag,i)=>sample(i,{hit:+(tag==='mountain.dry')}));
 const {groups}=splitRows(rows,tags);
 assert.equal(groups['mountain.dry'].collision,1);
 assert.equal(groups['highway.dry'].collision,1);
 assert.equal(groups['city.dry'].collision,0);
 assert.equal(groups['city.wet'].collision,0);
});

test('overspeed rows feed no metric, including acceleration or braking',()=>{
 const rows=[...repeat(15,{v:50,limit:120/3.6}),...repeat(8,{v:30,a:3,gas:.6}),
  ...repeat(8,{v:25,a:-3,brake:.4}),...repeat(15,{v:16,limit:16})];
 const group=splitRows(rows,rows.map(()=>'highway.dry')).groups['highway.dry'];
 assert.equal(group.speeding,31);
 assert.deepEqual(fitGroup(group,standard).stats.map(s=>s.n),[15,0,0,0,0]);
 assert.equal(fitGroup(group,standard).candidate.cruise,1);
});

test('stored and newly fitted values respect the same dry and wet constraints',()=>{
 const extreme=Object.freeze({cruise:2,headway:.2,corner:2,accel:12,brake:10,mergeLead:9});
 assert.deepEqual(guardStyle(extreme),{...standard,accel:3.5});
 assert.deepEqual(resolveStyle({'city.wet':extreme},'city',true),standard);
 assert.deepEqual(guardStyle({cruise:Infinity,headway:NaN,accel:'3'}),standard);
 const usable=[...repeat(15,{gap:2}),...repeat(8,{turn:.6}),
  ...repeat(6,{a:5,gas:.9}),...repeat(6,{a:-7,brake:1})];
 const dry=fitGroup({usable},standard),wet=fitGroup({usable},standard,true);
 assert.deepEqual(dry.candidate,{...standard,accel:3});
 assert.deepEqual(wet.candidate,standard);
 assert.deepEqual(wet.limited.sort(),['accel','brake','corner','headway']);
});

test('only metrics with enough evidence replace the selected group’s saved settings',()=>{
 const base=Object.freeze({cruise:.84,headway:2.1,corner:.88,accel:2.2,brake:3.3});
 const usable=repeat(14);
 const sparse=fitGroup({usable},base);
 assert.equal(sparse.ready,false);
 assert.deepEqual(sparse.candidate,base);
 usable.push(...repeat(6,{a:1.5,gas:.55}));
 const fit=fitGroup({usable},base);
 assert.equal(fit.ready,true);
 assert.deepEqual(fit.candidate,{...base,accel:2});
});
