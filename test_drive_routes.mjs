// Deterministic fixed-step route regression with no browser, GPU or vehicle.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {makeNet,dist,axes} from './web/drive_net.js';
import {makeTraffic} from './web/drive_traffic.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {selectChassis} from './web/drive_dynamics.js';

const modelId=selectChassis(process.argv.includes('--model=2025')?'2025':'2027').id;
const root=new URL('.',import.meta.url);
const all=process.argv.includes('--all'),net=makeNet(),hz=60,dt=1/hz;
const density=Number(process.argv.find(s=>s.startsWith('--density='))?.split('=')[1]??1);
if(!Number.isFinite(density)||density<0||density>1)throw Error('--density must be within [0,1]');
const tour=process.argv.includes('--tour');
const limitSeconds=tour?275:240;
const engine=createHash('sha256');
for(const file of ['drive_net','drive_sight','drive_express','drive_guidance','drive_dynamics','drive_sim','drive_prediction','drive_passing','drive_traffic'])engine.update(readFileSync(new URL('web/'+file+'.js',root)));
const round=x=>+x.toFixed(3);
const places=all?net.nodes.map(n=>({node:n.id,name:net.places.find(p=>p.node===n.id)?.name||'节点 '+n.id})):net.places;
const sum=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
let shared;
function run({name,node}){
 const {trip,traffic}=shared??{trip:new RoadTrip(net,node),traffic:makeTraffic(null,net)};
 if(!shared&&density!==1)traffic.reset(density);
 const before={time:trip.time,meters:trip.meters,turns:trip.turns,shifts:trip.shifts,
  contacts:trip.contacts,reds:trip.reds,last:trip.events.at(-1)};
 if(tour){
  if(shared)trip.navigate(node);
  shared={trip,traffic};
 }
 const history=[],actions={};
 let slow=0,longestStop=0,maxSpeed=0,minAccel=0,contacts=before.contacts,reds=before.reds;
 const nearby=()=>traffic.actors.filter(a=>dist(a,trip.car)<20).map(a=>{
  const {s,r}=axes(trip.car,a);
  return {id:a.id,type:a.type,forward:round(s),right:round(r),v:round(a.v),yaw:round(a.yaw)};
 });
 for(let i=0;i<limitSeconds*hz&&!trip.arrived;i++){
  traffic.update(dt,trip.time,trip.car);trip.tick(dt,traffic.actors);
  const c=trip.car;
  if(![c.x,c.z,c.yaw,c.v,c.accel,trip.remaining].every(Number.isFinite))throw Error('Invalid state at node '+node);
  slow=c.v<.1?slow+1:0;
  longestStop=Math.max(longestStop,slow);
  maxSpeed=Math.max(maxSpeed,c.v);minAccel=Math.min(c.accel,minAccel);
  actions[trip.action]=(actions[trip.action]||0)+1;
  if(trip.contacts!==contacts||trip.reds!==reds||slow===35*hz){
   history.push({time:round(trip.time),reason:trip.contacts!==contacts?'contact':trip.reds!==reds?'signal':'stalled',
    action:trip.action,ego:{...c},hits:[...trip.lastHits],nearby:nearby()});
   contacts=trip.contacts;reds=trip.reds;
  }
 }
 const events=trip.events.slice(before.time?trip.events.indexOf(before.last)+1:0);
 const recovered=events.some(e=>e.label==='回到车道');
 contacts-=before.contacts;reds-=before.reds;
 return {node,name,ids:trip.route.ids,arrived:trip.arrived,recovered,contacts,reds,
  passed:trip.arrived&&!contacts&&!reds&&!recovered,
  turns:trip.turns-before.turns,shifts:trip.shifts-before.shifts,
  startTime:round(before.time),time:round(trip.time-before.time),meters:round(trip.meters-before.meters),
  remaining:round(trip.remaining),maxSpeed:round(maxSpeed),minAcceleration:round(minAccel),
  longestStop:round(longestStop*dt),actionTicks:actions,events,history};
}

const results=places.map(run);
const summary={routes:results.length,arrived:sum(results,'arrived'),passed:sum(results,'passed'),
 contacts:sum(results,'contacts'),redCrossings:sum(results,'reds'),turns:sum(results,'turns'),
 laneChanges:sum(results,'shifts'),meters:round(sum(results,'meters')),seconds:round(sum(results,'time'))};
const output={version:1,modelId,engine:engine.digest('hex'),hz,density,tour,limitSeconds,profile:standard,summary,results};
const filename='build/drive-routes'+(all?'-30':'')+(tour?'-tour':'')+(density===1?'':'-density-'+density)+(modelId==='2025'?'-2025':'')+'.json';
mkdirSync(new URL('build/',root),{recursive:true});
writeFileSync(new URL(filename,root),JSON.stringify(output,null,2)+'\n');
console.table(results.map(({node,name,time,meters,remaining,turns,shifts,contacts,reds,longestStop,passed})=>
 ({node,name,time,meters,remaining,turns,shifts,contacts,reds,longestStop,passed})));
console.log(filename,summary);
if(summary.passed!==summary.routes)process.exitCode=1;
