// Local-only report builder. No session IDs, coordinates, timestamps or
// sensor streams are embedded in the report or in the portable simulator.
import {readFileSync,writeFileSync} from 'node:fs';
import {advanceVehicle,resetDynamics,selectChassis} from './web/drive_dynamics.js';

const file=path=>new URL(path,import.meta.url);
selectChassis('2025');
function drop(kmh,seconds,grade){
 const car=resetDynamics({x:0,y:0,z:0,grade,yaw:0,steer:0,v:kmh/3.6,gear:1});
 for(let i=0;i<Math.round(60*seconds);i++)advanceVehicle(car,1/60,0,0,0,null,false,'road','flat');
 if(car.braking||car.throttle)throw Error('Expected an unpowered coast');
 return +(kmh-car.v*3.6).toFixed(3);
}
const median=arr=>{
 const sorted=[...arr].sort((a,b)=>a-b);
 return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
const report={};
for(const seconds of [5,6,7]){
 const input=JSON.parse(readFileSync(file('build/coast-'+seconds+'s.json'),'utf8'));
 const {sessions,points,high,fits,events}=input;
 if(!events.length)throw Error('No candidates in '+seconds+'s windows');
 const samples=events.map(({kmh,drop:speedDrop,duration,imu})=>[
  +kmh.toFixed(3),+speedDrop.toFixed(3),+imu.toFixed(3),
  ...[-.01,0,.01].map(slope=>drop(kmh,duration,slope))
 ]).sort((a,b)=>a[0]-b[0]);
 const bins=[90,100,110,120,130].map((lo,i)=>{
  const hi=i===4?Infinity:lo+10;
  const filtered=events.filter(e=>e.kmh>=lo&&e.kmh<hi);
  const selected=samples.filter(e=>e[0]>=lo&&e[0]<hi);
  if(selected.length)console.log(seconds+'s',lo,selected.length,'GPS',median(selected.map(p=>p[1])),
   'model',median(selected.map(p=>p[4])));
  return {lo,count:new Set(filtered.map(e=>e.run)).size};
 });
 report[seconds]={samples,bins,sessions,points,high,fitCount:fits.length,
  correlation:median(fits.map(f=>f.check)).toFixed(2)};
}
const html=readFileSync(file('coast_report.html'),'utf8');
writeFileSync(file('build/coast-evidence.html'),html.replace('/*DATA*/null',JSON.stringify(report)));
