import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceVehicle,vehicleSpecs} from './web/drive_dynamics.js';
import {createCar,stepCar} from './web/race/driving.js';
import {alignment,damperForce,suspensionFields} from './web/race/suspension.js';
import {kerbHeight,raisedKerb,sample,LENGTH} from './web/race/track.js';

const h=1/240, rad=Math.PI/180, spec=vehicleSpecs['2025'];
const close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e, a+' vs '+b);
const build=(suspension={},tuning={},v=20)=>createCar(0,v,{tuning,suspension,esp:false});
const step=(d,steer=0,terrain='flat')=>advanceVehicle(d,h,steer,0,0,null,false,'sport',terrain);

test('advanced suspension is per car, opt-in and independent of thermal tyres',()=>{
  for(const options of [{},{tuning:{}},{tuning:{},dynamicTyres:true},{suspension:{}},
    {tuning:{},suspension:true},{tuning:{},suspension:[]}]){
    assert.equal(createCar(0,20,options).dynamics.suspension,undefined);
  }
  const a=build(), b=build();
  assert.equal(a.dynamics.tyres,undefined);
  a.dynamics.heave=-.02;
  step(a.dynamics);
  assert.ok(a.dynamics.suspension.camber[0]<0);
  assert.deepEqual(b.dynamics.suspension.camber,[0,0,0,0]);
  assert.equal(b.setup.suspension.barF,11.2);
});

test('calibration moves each wheel from its own static setting, limiting only extrapolation',()=>{
  const {tuning,suspension}=build({toeGainF:.09,camberGainF:-1},{toeF:.05,camberF:-1.3}).setup;
  for(const mm of [-115,-50,0,35,50,100]){
    const values=alignment(tuning,suspension,'F',mm);
    const u=Math.max(-1.6,Math.min(1.6,mm/50));
    close(values.camber,-1.3-u);
    close(values.toe,.05+.09*u);
  }
  const d=build({camberGainF:-1,toeGainF:.1},{camberF:-1,toeF:.08}).dynamics;
  d.heave=-.05;
  step(d);
  // The first contact evaluation uses the initial 50 mm compression.
  close(d.slipAngle[0],.18*rad);
  close(d.slipAngle[1],-.18*rad);
  assert.ok(d.wheelFy[0]>200);
  close(d.wheelFy[0],-d.wheelFy[1]);
  close(d.yawRate,0);
});

test('roll, bump steer and wheel visuals share the sensor pose without double-counting body lean',()=>{
  const c=build({camberGainF:-.8,toeGainF:-.05},{camberF:-1.2,toeF:.13,ackermann:70});
  const d=c.dynamics, state=d.suspension;
  d.steer=.17;d.roll=.048;d.rollRate=.13;
  d.wheelRate[0]=.45;
  step(d,.17/.62);
  for(let i=0;i<2;i++){
    const side=i?1:-1, travel=d.wheelTravel[i];
    close(state.camber[i],(-1.2-.8*travel/.05)*rad-side*d.roll);
    close(state.toe[i],(.13-.05*travel/.05)*rad);
    close(d.wheelTilt[i],-side*state.camber[i]);
    const ideal=Math.atan(Math.tan(d.steer)/(1-side*spec.track/2*Math.tan(d.steer)/spec.wheelbase));
    close(d.wheelSteer[i],.7*ideal+.3*d.steer-side*state.toe[i]);
    close(state.barForce[i],11200*(travel-d.wheelTravel[i^1]));
    close(state.damperForce[i],damperForce(c.setup.tuning,c.setup.suspension,'F',state.speed[i]));
  }
  assert.ok(d.wheelTilt[0]>0 && d.wheelTilt[1]>0);
});

test('independent low and high slopes are continuous, dissipative and reach the vertical solver',()=>{
  const rates={bumpF:70,reboundF:130,fastBumpF:50,fastReboundF:90};
  for(const v of [-1,-.55,-.3,-.1000001,-.1,-.02,0,.02,.1,.1000001,.3,.55,1]){
    const c=build(rates,{damperF:3000},0), d=c.dynamics;
    const force=damperForce(c.setup.tuning,c.setup.suspension,'F',v);
    assert.ok(force*v>=0);
    const low=Math.min(.1,Math.abs(v)),high=Math.abs(v)-low;
    const ordinary=3000*(low*(v<0?1.3:.7)+high*(v<0?.9:.5));
    if(Math.abs(v)<=.55)close(Math.abs(force),ordinary);
    else assert.ok(Math.abs(force)>ordinary);
    d.wheelRate[0]=v;
    step(d);
    close(d.vertical,force/(spec.mass-4*41));
  }
});

test('bars act only on differential travel and do not change whole-axle heave',()=>{
  function push(barF,heave){
    const d=build({barF},{},0).dynamics;
    d.wheelHeight[0]=.01;
    if(heave)d.wheelHeight[1]=.01;
    step(d);
    return d;
  }
  const a=push(0,false), b=push(20,false);
  close(a.heave,b.heave);
  close(a.pitch,b.pitch);
  close(b.wheelRate[1]-a.wheelRate[1],200*h/41);
  close(b.rollRate-a.rollRate,-200*spec.track*h/620);
  const paired=push(20,true);
  assert.deepEqual(paired.wheelRate,push(0,true).wheelRate);
  close(paired.suspension.barForce[0],0);
});

test('one-sided bump excites the correct wheel before the rear axle, then settles',()=>{
  const d=build().dynamics,seen=[false,false,false,false];
  let compression=0,rebound=0;
  for(let j=0;j<1500;j++){
    step(d,0,'left');
    for(let i=0;i<4;i++)if(d.wheelRoad[i]>0)seen[i]=true;
    if(!seen[2]){
      compression=Math.max(compression,d.suspension.speed[0]);
      rebound=Math.min(rebound,d.suspension.speed[0]);
    }
    close(d.suspension.barForce[0],-d.suspension.barForce[1]);
    close(d.suspension.barForce[2],-d.suspension.barForce[3]);
  }
  assert.deepEqual(seen,[true,false,true,false]);
  assert.ok(compression>.1 && rebound<-.1);
  assert.ok(Math.abs(d.roll)<.001 && d.wheelTravel.every(x=>Math.abs(x)<.001));
});

test('kerb contact matches painted strips, repeats across T13 and follows heading at each corner',()=>{
  for(let s=0;s<LENGTH;s+=2){
    const paint=s<132||s>LENGTH-16||Math.abs(sample(s).curvature)>.0022||Math.abs(sample(s+2).curvature)>.0022;
    assert.equal(raisedKerb(s),paint);
    close(kerbHeight(s+1,sample(s+1).width*.5+.62),paint?.062:0,1e-5);
  }
  for(const side of [-1,1]){
    close(kerbHeight(-.1,side*4.78),kerbHeight(LENGTH-.1,side*4.78));
    close(kerbHeight(250,side*4.44),0);
    close(kerbHeight(250,side*4.78),.031);
    close(kerbHeight(250,side*5.12),.062);
    close(kerbHeight(250,side*5.36),0);
    const run=suspension=>{
      const c=createCar(250,15,{tuning:{},suspension});
      c.angle=side*.2;c.offset=side*3.7;
      assert.equal(stepCar(c,h,{},sample),'');
      return c.dynamics;
    };
    const current=run({}), old=run(null),outer=side<0?0:1;
    assert.ok(current.wheelRoad[outer]>.02);
    assert.ok(current.wheelLoad[outer]>old.wheelLoad[outer]+4000);
    for(let i=0;i<4;i++)if(i!==outer)close(current.wheelRoad[i],old.wheelRoad[i]);
  }
});

test('extreme springs, rates, tyre pressures and bars stay finite on broken roads',()=>{
  for(const bound of ['min','max']){
    const suspension=Object.fromEntries(suspensionFields.map(f=>[f.key,f[bound]]));
    const soft=bound==='min',springF=soft?18:75,damperF=soft?1100:6000;
    const tuning={springF,springR:springF,damperF,damperR:damperF,pressureF:310,pressureR:310,mu:1.45};
    const d=createCar(0,45,{chassis:'track',suspension,tuning,dynamicTyres:true}).dynamics;
    for(let i=0;i<720;i++){
      const brake=i%180>=125;
      advanceVehicle(d,1/60,.33*Math.sin(i/21),brake?0:.68,brake?.74:0,null,false,'sport','broken');
      assert.ok(Math.abs(d.roll)<.35 && Math.abs(d.heave)<.15);
      for(let j=0;j<4;j++){
        assert.ok(Math.abs(d.wheelTravel[j])<.2 && d.wheelLoad[j]>=0);
        assert.ok(d.suspension.damperForce[j]*d.suspension.speed[j]>=0);
        assert.ok(Math.hypot(d.wheelFx[j]/(d.wheelLongGrip[j]||1),d.wheelFy[j]/(d.wheelGrip[j]||1))<=1+1e-8);
      }
    }
  }
});
