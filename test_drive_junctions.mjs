import assert from 'node:assert/strict';
import test from 'node:test';
import {makeNet,pavementAt} from './web/drive_net.js';
import {buildRoute} from './web/drive_sim.js';

test('manual pavement admits each signed junction movement from both approach lanes',t=>{
 const net=makeNet(),counts={left:0,right:0,straight:0};
 let connectors=0,samples=0,blocked=0;
 const failures=[];
 // The two northern junctions also link to the regional road. Its intermediate
 // checkpoints are never junctions. Start far enough back to finish a lane change.
 for(const {id:b} of net.nodes){
  const links=net.all[b].links;
  for(const a of links)for(const c of links){
   if(a===c)continue;
   for(const lane of [1.8,5.4]){
    const start=net.on(a,b,net.length(a,b)-80,lane);
    const route=buildRoute(net,start,c,true),turn=route.turns[0];
    assert.deepEqual(route.ids,[a,b,c]);
    counts[turn.action]++;
    if(net.outside(a,b)||net.outside(b,c))connectors++;
    // Cover the whole curve and the pavement seams either side of it.
    const from=turn.s-9,to=turn.exit+9,steps=Math.ceil((to-from)/.2);
    assert.ok(from>=0&&to<=route.total&&steps>0);
    let first=null;
    for(let i=0;i<=steps;i++){
     const pose=route.at(from+(to-from)*i/steps);
     const {outside}=pavementAt(net,pose);
     assert.equal(typeof outside,'boolean');
     samples++;
     if(!outside)continue;
     blocked++;
     first??=`${a}→${b}→${c} ${turn.action}, lane ${lane}, x=${pose.x.toFixed(3)}, z=${pose.z.toFixed(3)}`;
    }
    if(first)failures.push(first);
   }
  }
 }
 const paths=counts.left+counts.right+counts.straight;
 t.diagnostic(JSON.stringify({paths,counts,connectors,samples,blocked,blockedPaths:failures.length}));
 assert.equal(paths,488);
 assert.equal(connectors,16);
 assert.equal(failures.length,0,failures.slice(0,8).join('\n'));
});
