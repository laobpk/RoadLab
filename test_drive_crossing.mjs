// Check that changing destination at the pass or the bridge can return to the city
// without respawning, resetting the clock, or replacing the nearby NPCs.
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {makeNet} from './web/drive_net.js';
import {RoadTrip} from './web/drive_sim.js';
import {makeTraffic} from './web/drive_traffic.js';
import {selectChassis} from './web/drive_dynamics.js';
const modelId=selectChassis(process.argv.includes('--model=2025')?'2025':'2027').id;
const net=makeNet(),dt=1/60,report=[];
for(const stops of [[31,23],[33,19]]){
 const traffic=makeTraffic(null,net),trip=new RoadTrip(net,stops[0]),legs=[];
 for(const node of stops){
  if(node!==trip.goal)trip.navigate(node);
  for(let i=0;i<54000&&!trip.arrived;i++){
   traffic.update(dt,trip.time,trip.car);
   trip.tick(dt,traffic.actors);
  }
  assert.ok(trip.arrived);
  legs.push({node,ids:trip.route.ids,at:trip.time,odometer:trip.meters});
 }
 assert.equal(trip.contacts+trip.reds,0);
 assert.equal(trip.events.filter(e=>e.label==='回到车道').length,0);
 assert.ok(legs[1].ids.at(-1)<30&&legs[1].ids.some(k=>k>=30));
 report.push({modelId,legs,events:trip.events,contacts:trip.contacts,redCrossings:trip.reds});
 console.log(stops,trip.meters.toFixed(2),'m',trip.time.toFixed(2),'s');
}
const folder=new URL('build/',import.meta.url);
mkdirSync(folder,{recursive:true});
writeFileSync(new URL(modelId==='2025'?'drive-crossing-2025.json':'drive-crossing.json',folder),JSON.stringify(report,null,2));

