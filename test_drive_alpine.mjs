// Full trips run against the production controller and traffic at a fixed 60 Hz.
import {makeNet,axes} from './web/drive_net.js';
import {RoadTrip,standard} from './web/drive_sim.js';
import {selectChassis} from './web/drive_dynamics.js';
import {makeTraffic} from './web/drive_traffic.js';
import {createHash} from 'node:crypto';
import {writeFileSync,readFileSync,mkdirSync} from 'node:fs';
const net=makeNet(),root=new URL('.',import.meta.url),dt=1/60;
const modelId=selectChassis(process.argv.includes('--model=2025')?'2025':'2027').id;
const names=process.argv.slice(2).filter(arg=>!arg.startsWith('--model='));
const cases=names.length?names:['mountain','highway','bridge','loop','reverse','wet-loop','wet-reverse',30,31,32,33,34];
function run(name){
 const wet=String(name).startsWith('wet-'),key=String(name).replace(/^wet-/,'');
 const city=Number.isInteger(+key),t=new RoadTrip(net,city?+key:23,city?'city':key);
 t.wet=wet;
 const traffic=makeTraffic(null,net),actions={},trace=[];
 let maxKmh=0,error=0,peakLat=0,peakGrade=0,peakHeight=0,roadDeparture=0,stop=0,closest=Infinity;
 for(let i=0;i<1050*60&&!t.arrived;i++){
  const c=t.car;
  traffic.update(dt,t.time,c);t.tick(dt,traffic.actors,{},standard);
  actions[t.action]=(actions[t.action]||0)+1;
  if(!Number.isFinite(c.x+c.v+c.y+c.yaw+t.remaining))throw Error(name+' nonfinite');
  stop=c.v<.1?stop+dt:0;
  if(stop>70||t.contacts||t.events.some(e=>e.label==='回到车道')){
   console.log('Issue',name,t.time,c,t.action,t.events.slice(-3),traffic.actors.filter(a=>Math.hypot(a.x-c.x,a.z-c.z)<18));break;
  }
  if(c.roadS==null)continue;
  const p=net.express.at(c.roadS);
  if(Math.abs(c.roadR)+c.width/2>p.width||p.dual>.95&&c.roadR*c.dir<1.43)roadDeparture++;
  peakHeight=Math.max(peakHeight,c.y);peakGrade=Math.max(peakGrade,Math.abs(c.grade));
  maxKmh=Math.max(maxKmh,c.v*3.6);
  const lateral=Math.abs(axes(t.route.points[t.i],c).r);
  error=Math.max(error,lateral);
  peakLat=Math.max(peakLat,Math.abs(c.lateral));
  if(t.gap!=null)closest=Math.min(closest,t.gap);
  if(i%120===0)trace.push([t.time,c.roadS,c.y,c.grade,c.v*3.6,t.limit*3.6,c.lateral,lateral,c.roadR,t.action].map(x=>typeof x==='number'?+x.toFixed(3):x));
 }
 const round=n=>+n.toFixed(3);
 const result={name,passed:t.arrived&&!t.contacts&&!t.reds&&!roadDeparture&&error<1.1,
  arrived:t.arrived,meters:round(t.meters),seconds:round(t.time),contacts:t.contacts,
  redCrossings:t.reds,roadDeparture,shifts:t.shifts,peakHeight:round(peakHeight),
  peakGrade:round(peakGrade),maxKmh:round(maxKmh),maxCrossTrack:round(error),peakLat:round(peakLat),
  closestFollowingGap:Number.isFinite(closest)?round(closest):null};
 console.log(JSON.stringify(result));
 return {...result,actions,events:t.events,ids:t.route.ids,trace};
}
const hash=createHash('sha256');
for(const part of ['sim','sight','prediction','passing','guidance','traffic','net','express','dynamics'])hash.update(readFileSync(new URL('web/drive_'+part+'.js',root)));
const results=cases.map(run);
const report={hz:60,modelId,model:hash.digest('hex'),profile:standard,
 columns:['time_s','s_m','height_m','grade','kmh','limit_kmh','lateral_mps2','crossTrack_m','offset_m','decision'],results};
mkdirSync(new URL('build/',root),{recursive:true});
const filename='build/drive-alpine'+(names.length?'-check':'')+(modelId==='2025'?'-2025':'')+'.json';
writeFileSync(new URL(filename,root),JSON.stringify(report,null,1));
if(results.some(r=>!r.passed))process.exitCode=1;

