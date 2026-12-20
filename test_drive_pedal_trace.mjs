import test from 'node:test';
import assert from 'node:assert/strict';
import {pedalTrace} from './web/drive_pedal_trace.js';

const manual=(t,inputGas=0,inputBrake=0)=>({t,auto:false,inputGas,inputBrake});
const auto=t=>({...manual(t,.7,.9),auto:true});
const blank={firstLift:null,firstBrake:null,brakeGap:null,beganOff:null,intervals:[]};

test('automatic control and frames without a manual flag give no pedal evidence',()=>{
 assert.deepEqual(pedalTrace([]),blank);
 assert.deepEqual(pedalTrace([auto(0),{t:1,gas:1,brake:1},auto(2)]),blank);
});

test('manual input overrides actuator state, including recorded zeroes',()=>{
 const frames=[manual(0,.4),manual(.5),manual(.75),manual(1,0,.3),manual(1.5),manual(2)]
  .map(f=>Object.freeze({...f,gas:1,brake:1}));
 assert.deepEqual(pedalTrace(Object.freeze(frames)),{
  firstLift:.5,firstBrake:1,brakeGap:.5,beganOff:false,
  intervals:[{start:.5,end:1},{start:1.5,end:2}]
 });
});

test('starting with no throttle or only small signals does not create a lift',()=>{
 const frames=[manual(0),manual(.25,.02,.02),manual(.5,.06),manual(.75),manual(1,0,.021)];
 assert.deepEqual(pedalTrace(frames),{
  ...blank,beganOff:true,firstBrake:1,intervals:[{start:0,end:.5},{start:.75,end:1}]
 });
});

test('first lift and last uninterrupted lift before braking can differ',()=>{
 const frames=[manual(0,.5),manual(.25,.04),manual(.5,.02),manual(1,.6),manual(1.25),
  manual(1.5,0,.2),manual(2,.9),manual(3,0,1)];
 assert.deepEqual(pedalTrace(frames),{
  firstLift:.5,firstBrake:1.5,brakeGap:.25,beganOff:false,
  intervals:[{start:.5,end:1},{start:1.25,end:1.5}]
 });
 for(const gas of [.03,.5]){
  assert.equal(pedalTrace([manual(0,.9),manual(1),manual(2,gas),manual(3,gas,1)]).brakeGap,null);
 }
});

test('a change of driver ends idle intervals and clears both pending and completed lifts',()=>{
 const frames=[manual(0,.8),manual(.5),auto(1),manual(2,.5),auto(2.5),manual(3),manual(4,0,1)];
 assert.deepEqual(pedalTrace(frames),{
  firstLift:.5,firstBrake:4,brakeGap:null,beganOff:false,intervals:[{start:.5,end:1},{start:3,end:4}]
 });
});

test('legacy controls, missing readings and same-tick brake transitions',()=>{
 const old=[{t:0,auto:false,gas:1,brake:0},{t:.5,auto:false,gas:0,brake:1}];
 assert.deepEqual(pedalTrace(old),{...blank,firstLift:.5,firstBrake:.5,brakeGap:0,beganOff:false});
 assert.deepEqual(pedalTrace([old[0],{t:.25,auto:false},old[1]]),{...blank,firstBrake:.5,beganOff:false});
 assert.deepEqual(pedalTrace([manual(0,0,1),manual(1,.8),manual(2),manual(3,0,1)]),{
  ...blank,beganOff:true,firstLift:2,firstBrake:0,intervals:[{start:2,end:3}]
 });
});
