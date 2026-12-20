// Exercise the public traffic interface without a display or any external input.
import assert from 'node:assert/strict';
import {makeTraffic} from './web/drive_traffic.js';
import {makeNet} from './web/drive_net.js';
import {Color,Matrix4,Scene,Vector3} from './web/three.js';

const net=makeNet(),road=net.express,dt=1/60;
function vehicle(s,r,dir=1,v=28){
 const q=road.at(s,dir*r);
 return {id:'test',type:'car',express:true,x:q.x,y:q.y,z:q.z,grade:dir*q.grade,
  yaw:q.yaw+(dir<0?Math.PI:0),dir,roadR:q.r,roadS:q.s,length:4.5,width:1.86,v};
}

function encounter(){
 const scene=new Scene(),t=makeTraffic(scene,net),ref=t.actors;
 const ego=vehicle(6530,6.1),other=vehicle(6555,6.1);
 const tint=other.tint=0xf3ca49;
 other.braking=true;
 let called=0;
 t.setEncounter((step,time,player)=>{
  assert.equal(step,dt);assert.equal(time,called*dt);assert.equal(player,ego);
  called++;return [other];
 });
 for(const side of [-1,1,0]){
  other.indicator=side;
  t.update(dt,called*dt,ego);
  assert.equal(t.actors,ref);assert.deepEqual(ref,[other]);
  assert.equal(ref[0],other);
  for(const time of [0,.42]){
   t.render(time);
   let painted=0,amber=0,brake=0;
   const matrix=new Matrix4(),point=new Vector3(),color=new Color();
   scene.traverse(m=>{
    if(!m.isInstancedMesh||!m.instanceColor)return;
    for(let i=0;i<m.count;i++){
     m.getColorAt(i,color);
     const c=color.getHex();
     if(c===tint)painted++;
     if(c===0xff3225)brake++;
     if(c!==0xffaa0c)continue;
     m.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);
     const local=(point.x-other.x)*Math.cos(other.yaw)+(point.z-other.z)*Math.sin(other.yaw);
     assert.equal(Math.sign(local),side);
     amber++;
    }
   });
   assert.equal(painted,1);assert.equal(brake,2);
   assert.equal(amber,side&&time===0?3:0);
  }
 }
 t.setEncounter(null);t.update(dt,1,ego);
 assert.ok(ref.length>1&&!ref.includes(other));
 t.setEncounter(()=>[other]);t.reset(0);t.update(dt,2,ego);t.render(2);
 assert.equal(t.actors,ref);assert.equal(ref.length,0);
 scene.traverse(m=>{if(m.isInstancedMesh)assert.equal(m.count,0)});
}

function patrol(){
 const t=makeTraffic(null,net),track=new Map(),counts=new Map(),durations=new Set();
 let visible=0,minGap=Infinity,peak=0;
 for(let i=0;i<140*60;i++){
  const ego=vehicle(road.entry+50+i*dt*28,2.45);
  t.update(dt,i*dt,ego);
  const fleet=t.actors.filter(a=>a.zone==='highway');
  for(const a of fleet){
   const r=a.roadR*a.dir;
   assert.ok([-1,0,1].includes(a.indicator));
   assert.ok(!('style' in a)&&!('change' in a)&&!('lane' in a));
   let prev=track.get(a.id);
   if(!prev||Math.abs(prev.s-a.roadS)>5)prev={r};
   const velocity=(r-prev.r)/dt;
   if(a.indicator&&!prev.side){
    prev.start=i;prev.from=r;prev.side=a.indicator;prev.moved=false;
    assert.ok(Math.min(a.roadS-road.entry,road.exit-a.roadS)>300);
   }
   if(prev.side){
    assert.ok(!a.indicator||prev.side===a.indicator);
    if(Math.abs(velocity)>.002){
     assert.equal(Math.sign(velocity),prev.side);
     assert.ok((i-prev.start)*dt>=1.2,'lane change without a signal lead');
     peak=Math.max(peak,Math.abs(velocity));
     prev.moved=true;
     for(const b of [...fleet,ego]){
      if(a===b||a.dir!==b.dir||Math.abs(a.roadR-b.roadR)>2.3)continue;
      minGap=Math.min(minGap,Math.abs(a.roadS-b.roadS)-(a.length+b.length)/2);
     }
    }
    if(!a.indicator){
     if(prev.moved){
      assert.ok(Math.abs(r-prev.from-prev.side*3.65)<1e-6);
      durations.add(i-prev.start);
      const k=a.dir+'/'+prev.side;
      counts.set(k,(counts.get(k)||0)+1);
      if(a.dir===ego.dir&&Math.abs(a.roadS-ego.roadS)<255)visible++;
     }
     prev.side=0;
    }
   }else assert.ok(Math.abs(velocity)<1e-6);
   prev.s=a.roadS;prev.r=r;track.set(a.id,prev);
  }
 }
 assert.equal(counts.size,4,'left and right changes in each direction');
 assert.ok(visible>0&&durations.size>3&&peak<2&&minGap>5);
 return {moves:Object.fromEntries(counts),visible,styles:durations.size,peak,minGap};
}

// Move a new neighbour into a reserved gap during the warning interval.
function cancel(){
 const t=makeTraffic(null,net);
 let changing;
 for(let i=0;i<1200&&!changing;i++){
  t.update(dt,i*dt,vehicle(road.entry,9.75));
  changing=t.actors.find(a=>a.indicator&&a.zone==='highway');
 }
 assert.ok(changing);
 const {roadS,roadR,dir,indicator}=changing;
 const ego=vehicle(roadS-dir*12,indicator>0?6.1:2.45,dir,31);
 t.update(dt,20,ego);
 assert.ok(t.actors.includes(changing));
 assert.equal(changing.indicator,0);assert.equal(changing.roadR,roadR);
}

encounter();
cancel();
console.log('Encounter handoff, lamp geometry, gap recheck and highway patrol passed',patrol());
