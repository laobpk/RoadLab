import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet} from './web/drive_net.js';
import {cameraLimit,RoadTrip,standard} from './web/drive_sim.js';
import {fit} from './web/drive_input.js';
import {lanesFromPixels} from './web/drive_lanes.js';

const net=makeNet(),dt=1/60;
test('dark image, missed pair, stale observation and low confidence cannot steer',()=>{
 assert.equal(lanesFromPixels(new Uint8ClampedArray(640*360*4),15).confidence,0);
 const t=new RoadTrip(net,23,'mountain');
 for(let i=0;i<800;i++)t.tick(dt,[]);
 assert.ok(t.car.roadS>145);
 for(const update of [{time:t.time-.26},{confidence:.25},{steer:.96},{time:t.time+.1}]){
  t.tick(dt,[],{lanes:{confidence:1,steer:t.car.steer/.62,time:t.time,...update}});
  assert.equal(t.optical,false);
 }
 t.tick(dt,[],{lanes:{confidence:.95,steer:t.car.steer/.62,time:t.time}});
 assert.equal(t.optical,true);
 t.toggle(false);
 t.tick(dt,[],{lanes:{confidence:.95,steer:.02,time:t.time}});
 assert.equal(t.optical,false);
});
test('manual roll on grade, wet braking and highway recovery',()=>{
 function run(s,dir,wet=false,brake=0){
  const t=new RoadTrip(net,23,'loop');t.toggle(false);t.wet=wet;
  const p=net.express.at(s,1.85*dir);
  Object.assign(t.car,{x:p.x,z:p.z,y:p.y,roadS:s,roadR:1.85*dir,dir,
    yaw:p.yaw+(dir<0?Math.PI:0),grade:p.grade*dir,v:19});
  // Allow the jerk-limited brake request to reach the dry traction limit.
  for(let i=0;i<60;i++)t.tick(dt,[],{brake});
  return t.car.v;
 }
 assert.ok(run(1950,-1)>run(1950,1));
 assert.ok(run(1500,1,true,1)>run(1500,1,false,1));
 const t=new RoadTrip(net,23,'bridge');
 t.toggle(false);t.recover();
 assert.ok(t.onRoad()&&t.car.y>35&&t.toggle(true));
 assert.ok(t.route.total<2500);
});
test('front camera ignores low confidence, off-axis, clipped and unrelated objects',()=>{
 const box=[300,135,361,245,.91,'汽车'];
 assert.ok(cameraLimit([box])>0&&cameraLimit([box])<6);
 assert.equal(cameraLimit([[300,120,395,320,.75,'行人']]),0);
 assert.equal(cameraLimit([[40,120,92,245,.93,'汽车'],[300,120,370,245,.3,'自行车'],
  [300,120,370,360,.93,'行人'],[300,120,370,245,.9,'交通灯']]),Infinity);
});
test('temporary speed cap expires, invalid time is ignored and manual controls remain independent',()=>{
 const t=new RoadTrip(net);
 t.tick(dt,[],{camera:{time:0,limit:0}});
 assert.equal(t.action,'视觉限速');
 for(const time of [-1,2]){t.tick(dt,[],{camera:{time,limit:0}});assert.notEqual(t.action,'视觉限速')}
 t.toggle(false);
 for(let i=0;i<60;i++)t.tick(dt,[],{gas:1,camera:{time:t.time,limit:0}});
 assert.ok(t.car.v>3);
});
test('manual arrival requires stopping near the destination',()=>{
 const t=new RoadTrip(net);t.toggle(false);
 const end=t.route.points.at(-1);
 t.i=t.route.points.length-1;
 Object.assign(t.car,{x:end.x,z:end.z,yaw:end.yaw,v:6});
 t.tick(dt,[],{});assert.equal(t.arrived,false);
 t.car.v=0;t.tick(dt,[],{});assert.equal(t.arrived,true);
});
test('fitting rejects collision windows and changes every supported parameter given evidence',()=>{
 const rows=[];
 const add=(n,values)=>{for(let i=0;i<n;i++)rows.push([rows.length/5,0,0,...values])};
 add(15,[8,0,0,0,0,null,10,0,0,0]);
 add(15,[8,0,0,0,0,16,10,0,0,0]);
 add(10,[4,3.3,0,.7,0,null,10,0,0,0]);
 add(10,[5,-3,0,0,.5,null,10,0,0,0]);
 add(10,[5,0,.4,0,0,null,10,.35,1,0]);
 const out=fit(rows);
 assert.ok(out.ready);
 for(const k of Object.keys(standard))assert.notEqual(out.profile[k],standard[k]);
 assert.equal(fit(rows.slice(0,14)).ready,false);
 const risky=rows.slice(0,15);risky[6][12]=1;
 assert.equal(fit(risky).ready,false);
 const t=new RoadTrip(net);
 for(let i=0;i<120;i++)t.tick(dt,[],{},out.profile);
 assert.ok(t.car.accel>standard.accel);
});

