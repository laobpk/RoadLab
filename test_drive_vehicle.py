"""Check the player vehicle and sensor image in a fresh, isolated WebGL context."""
from pathlib import Path

from playwright.sync_api import sync_playwright


WEB = Path(__file__).resolve().parent / 'web'
ORIGIN = 'http://localhost/'


def serve(route):
    name = route.request.url.removeprefix(ORIGIN)
    if name == 'test':
        route.fulfill(content_type='text/html', body='<canvas style="width:920px;height:520px"></canvas>')
    elif name.endswith('.js') and '/' not in name:
        route.fulfill(content_type='text/javascript', path=WEB / name)
    else:
        route.abort()


CHECKS = """
async id => {
 const T=await import('./three.js');
 const {createVehicle,driverEye}=await import('./drive_vehicle.js');
 const physics=await import('./drive_dynamics.js');
 const {advanceVehicle,resetDynamics,selectChassis,applyChassis}=physics;
 const chassisSpec=selectChassis(id);
 const {createView}=await import('./drive_view.js');
 const {createCockpit}=await import('./drive_cockpit.js');
 const {makeNet}=await import('./drive_net.js');
 const {RoadTrip,contactGeometry}=await import('./drive_sim.js');
 const net=makeNet(),trip=new RoadTrip(net,23,'mountain'),scene=new T.Scene();
 const car=createVehicle(scene),c=trip.car,cam=new T.PerspectiveCamera();
 const root=scene.getObjectByName('ego'),ghost=scene.getObjectByName('ghost');
 const body=root.getObjectByName('body'),wheels=['FL','FR','RL','RR'].map(n=>root.getObjectByName(n));
 const check=(condition,why)=>{if(!condition)throw new Error(id+' '+why)};
 const near=(a,b)=>Math.abs(a-b)<1e-7;
 const champion=id==='2025',other=champion?'2027':'2025';
 const half=champion?.7985:.806,radius=champion?.32705:.335,centerForward=champion?-.086:0;
 const nose=champion?2.256:2.350,tail=champion?2.428:2.350;
 check(c.modelId===id&&near(c.centerForward,centerForward),'wrong body offset');
 check(near(c.length,nose+tail)&&near(c.width,champion?1.843:1.901)&&near(c.height,champion?1.460:1.456),'wrong envelope');
 check(near(chassisSpec.wheelbase,2.730)&&near(chassisSpec.track,2*half)&&near(chassisSpec.radius,radius),'wrong chassis geometry');
 // Exercise the real switch cache, then measure the rig after restoring it.
 Object.assign(c,{x:0,y:0,z:0,grade:0,yaw:0});
 cam.position.set(0,2,7);
 for(const model of [other,id]){
  const prior=car.base;
  selectChassis(model);applyChassis(c);car.draw(trip,.016,cam,false);
  check(prior.parent===null&&car.base!==prior&&car.base.parent===scene,'stale vehicle');
  check(['ego','ghost'].every(n=>scene.children.filter(obj=>obj.name===n).length===1),'duplicate pair');
  const hub=car.base.getObjectByName('FL');
  check(near(hub.position.x,-physics.chassisSpec.track/2)&&near(hub.position.y,physics.chassisSpec.radius),'stale wheel rig');
 }
 check(car.base===root&&scene.getObjectByName('ghost')===ghost,'pair not restored');
 scene.updateMatrixWorld(true);
 // Measure the actual quantized vertices used by WebGL, in the static body frame.
 // The mirrors extend past the waist. Do not count those as bodywork.
 const skin=new T.Box3(),p=new T.Vector3();
 body.traverse(o=>{
  if(!o.isMesh)return;
  const pos=o.geometry.attributes.position;
  for(let i=0;i<pos.count;i++){
   p.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);
   if(Math.abs(p.x)>.918&&p.y>.947&&p.y<1.17&&p.z>-.88&&p.z<-.52)continue;
   skin.expandByPoint(p);
  }
 });
 const matches=(a,b,label)=>check(Math.abs(a-b)<.001,label+' mesh '+a+' m, physics '+b+' m');
 const {egoHull}=contactGeometry(c,{...c,id:'probe'});
 for(const side of [-1,1]){
  const v=side<0?skin.min:skin.max;
  matches(v.x,side*c.width/2,'flank');
  matches(v.z,side<0?-nose:tail,'bumper');
  matches(v.z,side*c.length/2-c.centerForward,'collision origin');
  matches(v.z,-egoHull[side<0?3:0][1],'contact replay');
 }
 matches((skin.min.z+skin.max.z)/2,-centerForward,'body centre');
 matches(-skin.min.z-1.365,chassisSpec.frontOverhang,'front overhang');
 matches(skin.max.z-1.365,chassisSpec.rearOverhang,'rear overhang');
 matches(skin.max.y,c.height,'roof');
 for(const w of wheels){
  const tyre=w.getObjectByName('Tyre').geometry;
  tyre.computeBoundingBox();
  for(const axis of ['y','z']){
   matches(tyre.boundingBox.max[axis],radius,'outer tyre radius');
   matches(tyre.boundingBox.min[axis],-radius,'inner tyre radius');
  }
 }
 Object.assign(c,{x:0,y:0,z:0,grade:0,yaw:0,steer:.35,v:15,pitch:.031,roll:.04,heave:.023,
  wheelHeight:[.012,.003,-.004,.02],wheelRoad:[.009,.001,-.006,.016],
  wheelTravel:[.028,-.007,.03,-.011],wheelSpin:[1,2,3,4]});
 cam.position.set(0,2,7);car.draw(trip,.016,cam,false);
 const localY=(x,z)=>body.localToWorld(new T.Vector3(x,chassisSpec.cgHeight,z)).y;
 check(localY(-half,0)<localY(half,0),'right turn should compress the left side');
 check(localY(0,-1.365)>localY(0,1.365),'positive pitch should raise the nose');
 check(near(localY(0,-.16),chassisSpec.cgHeight+c.heave),'heave at chassis pivot');
 for(const [i,w] of wheels.entries()){
  check(near(w.position.x,(i%2?1:-1)*half)&&near(w.position.z,(i<2?-1:1)*1.365),'wheel centers');
  check(near(w.position.y,radius+c.wheelHeight[i]),'independent unsprung height '+i);
  check(near(w.getObjectByName('rotor').rotation.x,-c.wheelSpin[i]),'rolling angle '+i);
 }
 check(wheels[1].rotation.y<wheels[0].rotation.y&&wheels[0].rotation.y<0,'inside front turns further');
 check(wheels[2].rotation.y===0&&wheels[3].rotation.y===0,'fixed rear axle');
 c.wheelSteer=[.28,.31,.002,-.002];c.wheelTilt=[-.03,.03,-.01,.01];
 car.draw(trip,.01,cam,false);
 for(const [i,w] of wheels.entries()){
  check(near(w.rotation.y,-c.wheelSteer[i])&&near(w.rotation.z,c.wheelTilt[i]),'configured wheel pose '+i);
 }
 delete c.wheelSteer;delete c.wheelTilt;
 trip.ghost={...c,z:-7};car.draw(trip,.01,cam,false);
 check(wheels.every(w=>w.rotation.z===0)&&wheels[2].rotation.y===0,'cleared wheel alignment');
 check(ghost.visible&&root.visible,'distinct cars should both render');
 trip.ghost={...c};car.draw(trip,.01,cam,false);
 check(!ghost.visible,'coincident ghost should fade');
 trip.ghost=null;delete c.wheelHeight;car.draw(trip,.01,cam,false);
 check(!ghost.visible&&near(wheels[1].position.y,radius+c.wheelRoad[1]),'road height fallback');
 delete c.wheelRoad;delete c.wheelTravel;delete c.wheelSpin;car.draw(trip,.01,cam,true);
 check(!root.visible&&near(wheels[0].position.y,radius),'legacy pose with no wheel channels');

 // Drive the actual force model, then measure the rig in world space. A car
 // facing east is a common place to accidentally switch world and local axes.
 function simulate(v=11,gear=1,yaw=0){
  return resetDynamics({modelId:id,x:0,y:0,z:0,v,gear,yaw,steer:0,accel:0,grade:0});
 }
 function draw(c){
  car.draw({car:c,time:1},1/60,cam,false);
  scene.updateMatrixWorld(true);
  const seat=body.localToWorld(new T.Vector3(-.26,1.33,-.6));
  check(driverEye(c,new T.Vector3()).distanceTo(seat)<1e-7,'driver eye detached from chassis');
 }
 let cabin;
 const cockpit=createCockpit({
  getSize:v=>v.set(1366,768),clearDepth(){},render(scene){cabin=scene}
 });
 for(const gear of [-1,1]){
  const moving=simulate(gear*4,gear,Math.PI/2);
  advanceVehicle(moving,1/60,0,0,0,0,false,'road','flat');
  draw(moving);
  check(moving.x*gear>0&&Math.abs(moving.z)<1e-7,'yaw sign or longitudinal travel');
  const nose=body.localToWorld(new T.Vector3(0,0,-2));
  check(nose.x>moving.x,'car nose must be local -Z');
  const rotor=wheels[0].getObjectByName('rotor');
  const contact=rotor.localToWorld(new T.Vector3(0,-chassisSpec.radius,0));
  const center=rotor.getWorldPosition(new T.Vector3());
  check((contact.x-center.x)*gear<0,'bottom of tyre rolls opposite the hub velocity');
 }
 for(const d of [-1,1]){
  const corner=simulate();
  for(let i=0;i<90;i++)advanceVehicle(corner,1/60,d*.15,0,0,0,false,'road','flat');
  draw(corner);
  check(corner.x*d>0&&corner.z<0&&corner.yaw*d>0,'wrong side of corner');
  cockpit.draw({car:corner,time:1.5});
  const wheel=cabin.getObjectByName('steeringWheel');
  const sweep=(champion?3:2.5)*Math.PI;
  check(near(wheel.rotation.z,-corner.steer/.62*sweep),'steering direction and range');
  cockpit.draw({car:{...corner,steer:d*.62},time:1.5});
  check(near(wheel.rotation.z,-d*sweep),'steering lock');
  cockpit.draw({car:{...corner,handwheelDeg:-d*117.45},time:1.5});
  check(near(wheel.rotation.z,d*117.45*Math.PI/180),'physical wheel angle override');
  check(d*(localY(half,0)-localY(-half,0))>0,'lateral load transfer');
  check(d*(corner.wheelTravel[0]-corner.wheelTravel[1])>0,'outside suspension should compress');
  for(const [i,w] of wheels.entries()){
   const dir=new T.Vector3(0,0,-1).transformDirection(w.matrixWorld);
   const delta=i<2?Math.atan(Math.tan(corner.steer)/(1-w.position.x*Math.tan(corner.steer)/chassisSpec.wheelbase)):0;
   check(near(Math.atan2(dir.x,-dir.z),corner.yaw+delta),'wheel heading '+i);
   const height=localY(w.position.x,w.position.z)-chassisSpec.cgHeight;
   check(Math.abs(height+corner.wheelTravel[i]-corner.wheelHeight[i])<.0003,'sprung/unsprung mismatch '+i);
  }
  const straight=simulate(14);
  for(let i=0;i<45;i++)advanceVehicle(straight,1/60,0,d>0?1:0,d<0?1:0,null,false,'road','flat');
  draw(straight);
  check(d*(localY(0,-1.365)-localY(0,1.365))>0,'brake dive or acceleration squat');
  check(body.getObjectByName('brake').visible===(d<0),'brake lamp under load');
  straight.grade=d*.085;
  draw(straight);
  const front=wheels[0].getWorldPosition(new T.Vector3());
  const rear=wheels[2].getWorldPosition(new T.Vector3());
  const dz=chassisSpec.wheelbase*Math.sin(Math.atan(straight.grade));
  const wheelOffset=(straight.wheelHeight[0]-straight.wheelHeight[2])*Math.cos(Math.atan(straight.grade));
  check(near(front.y-rear.y,dz+wheelOffset),'road grade applied twice or to wrong axle');
 }
 const idle=simulate(0);
 advanceVehicle(idle,1/60,0,0,.65,null);
 draw(idle);
 check(body.getObjectByName('brake').visible,'brake held at standstill');

 // Render each player view before the next capture to catch stale player
 // objects, guidance, ghost depth or cockpit state leaking into perception.
 const view=createView(document.querySelector('canvas'),net),test=new RoadTrip(net,23,'mountain');
 view.traffic.reset(0);
 const read=()=>view.draw(test,.016,true,false).getContext('2d').getImageData(0,0,640,360).data;
 const base=read();
 check(base.length===921600&&base.some(x=>x<55)&&base.some(x=>x>220),'empty sensor');
 const deltas={};
 for(const mode of ['chase','cabin','driver','air','swap','restore']){
  if(mode==='swap'||mode==='restore'){
   selectChassis(mode==='swap'?other:id);applyChassis(test.car);
   view.camera('chase');
  }else view.camera(mode);
  test.ghost=net.express.at(test.car.roadS+11,1.85);
  Object.assign(test.car,{roll:-.06,pitch:-.055,heave:.036,steer:.37,
   wheelHeight:[.04,.031,-.02,0],wheelSpin:[12,13,14,15]});
  view.draw(test,.016,false,true);
  const current=read();
  let changed=0;
  for(let i=0;i<base.length;i++)if(base[i]!==current[i])changed++;
  deltas[mode]=changed;
  check(!changed,mode+' sensor bytes changed: '+changed);
 }
 return {bounds:[skin.min.z,skin.max.z,skin.min.x,skin.max.x,skin.max.y].map(x=>+x.toFixed(5)),sensorByteChanges:deltas};
}
"""


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True, args=['--enable-unsafe-swiftshader'])
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
        page.route('**/*', serve)
        for model in ('2027','2025'):
            page.goto(ORIGIN + 'test')
            print(model, page.evaluate(CHECKS,model))
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    run()

