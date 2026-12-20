import {createPassing,makePassTraffic} from './drive_passing.js';
import {resetDynamics} from './drive_dynamics.js';
import {standard,RoadTrip} from './drive_sim.js';
import {renderComparison} from './drive_pass_compare.js';

// Keep deep links, interface and headless runs on the same scale.
function parameters(space,accel){
 const distance=Number(space),rate=Number(accel);
 return {space:distance>=45&&distance<=140?Math.round(distance):100,
  accel:rate>=.9&&rate<=3.7?Math.round(rate*10)/10:3.7};
}
const frontDistance=value=>value>=44&&value<=140?Math.round(value):124;

// Measure at physics rate, independently of the planner and the 10 Hz plots.
// A pair is clear only once the last bumper has passed the nose.
function yieldMetrics(){
 return {clearedAt:null,leftAt:null,crossedAt:null,entryGap:null,minSpeed:31,peakBrake:0,coastTime:0};
}
function measureYield(stats,trip,tail,time){
 if(!stats||stats.crossedAt!=null)return;
 const c=trip.car;
 const gap=(tail.roadS-c.roadS)*c.dir-(tail.length+c.length)/2-c.centerForward;
 if(gap>=0)stats.clearedAt??=time;
 if(trip.passing.phase==='left')stats.leftAt??=time;
 stats.minSpeed=Math.min(stats.minSpeed,c.v);
 // Ignore round-off in the subtraction of engine drag at a closed pedal.
 if(c.braking>=1e-6)stats.peakBrake=Math.max(stats.peakBrake,c.braking);
 if(c.throttle<1e-6&&c.braking<1e-6)stats.coastTime+=1/60;
 if(c.roadR*c.dir<=4.275){
  stats.crossedAt=time;
  stats.entryGap=gap;
 }
}
function prepare(trip,options){
 const road=trip.net.express,c=trip.car,s=road.entry+1275,r=6.10,q=road.at(s,r);
 Object.assign(c,{roadS:s,roadR:r,x:q.x,y:q.y,z:q.z,dir:1,yaw:q.yaw,grade:q.grade/(1-q.k*r),gear:1,v:31,steer:0,accel:0});
 resetDynamics(c);trip.auto=true;trip.passingEnabled=true;trip.navigate(34);
 trip.wet=options.wet;trip.weather=trip.wet?'rain':'sunset';
}

export function createPassTrial(trip,options){
 prepare(trip,options);
 const road=trip.net.express,c=trip.car;
 // Only the traffic generator knows the response and its trigger.
 const reaction=['follow','press','yield','feint','far','steady'].includes(options.reaction)?options.reaction:'classic';
 const follow=reaction==='follow',pair=follow&&!!options.pair;
 const active=reaction!=='classic'&&!follow,far=reaction==='far'||reaction==='steady';
 const yielding=follow||!active&&!!options.fast;
 const duration=far||follow?45:30;
 const scenario=parameters(options.space,options.accel);
 if(reaction==='steady')scenario.accel=0;
 const front=follow?frontDistance(options.front):!active&&options.near?44:82;
 const flow=makePassTraffic(road,c,active||yielding,front);
 const initial=flow(0,0,c),rear=initial[1];
 if(pair){
  initial.push({...rear,id:'pass-second',tint:0xba9dff,roadS:rear.roadS-54});
  flow(0,0,c);
 }
 let signalled=null;
 if(active){
  rear.roadS=c.roadS-(far?scenario.space:60);rear.v=far?27:31;
  flow(0,0,c);
 }
 function update(dt,time,ego,advance=flow,blue=rear){
  if(far){
   if(reaction==='far'&&time>=1.4-1e-8)blue.v=Math.min(39.95,blue.v+scenario.accel*dt);
  }else if(active&&dt>0){
   if(trip.passing.indicator<0)signalled??=time;
   const age=signalled==null?-1:time-signalled-.28;
   if(age>=0){
    const backOff=reaction==='yield'||reaction==='feint'&&age>=1.05;
    const v=backOff?Math.max(19,blue.v-3*dt):Math.min(41,blue.v+3.6*dt);
    blue.braking=v<blue.v;blue.v=v;
   }
  }
  return advance(dt,time,ego);
 }
 // Run an independent ego on exactly the same traffic snapshots. The
 // comparison neither steers live traffic nor supplies planner observations.
 const baseline=active||yielding?new RoadTrip(trip.net,34,'highway'):null;
 if(baseline){
  baseline.passing=createPassing({proactive:!!yielding,yieldFollow:false});
  baseline.setup=trip.setup;baseline.terrain=trip.terrain;
  prepare(baseline,options);
 }
 const pedals=t=>({v:t.car.v,throttle:t.car.throttle,braking:t.car.braking,gear:t.car.driveGear});
 const paired=[],pose=t=>({s:t.car.roadS,r:t.car.roadR,...pedals(t),label:t.passing.label||'右道巡航',
  phase:t.passing.phase,signal:t.passing.indicator,contact:t.collision});
 const config={...options,...(far?scenario:{}),reaction,duration,model:c.modelId,setup:trip.setup,terrain:trip.terrain,
  front,pair,near:front===44,fast:!!rear,profile:{...standard}};
 const currentStats=yielding?yieldMetrics():null,oldStats=yielding?yieldMetrics():null;
 const events=[],frames=[];
 let i=0,done=null,previous='',everManual=false;
 let returnBrake=null,oldBrake=null;
 const peak=(prior,t)=>['signalRight','right','done'].includes(t.passing.phase)?
  Math.max(prior??0,t.car.braking):prior;
 function followBaseline(traffic){
  baseline.wet=trip.wet;baseline.weather=trip.weather;
  baseline.tick(1/60,traffic,{},config.profile);
  measureYield(oldStats,baseline,traffic.at(-1),Math.round(baseline.time*60)/60);
  oldBrake=peak(oldBrake,baseline);
 }
 function after(){
  i++;const a=trip.passing,phase=trip.auto?a.phase:'manual';
  everManual||=!trip.auto;
  measureYield(currentStats,trip,initial.at(-1),i/60);
  returnBrake=peak(returnBrake,trip);
  if(previous!==phase){
   previous=phase;
   events.push({t:i/60,phase,label:trip.auto?a.label||'右道巡航':'人工接管',reason:a.reason,trend:a.trend?{...a.trend}:null});
  }
  if(i%6===0)frames.push({t:i/60,s:c.roadS,r:c.roadR,...pedals(trip),approach:a.approach?.speed??null,
   lift:!!a.glide?.lift,phase,reason:a.reason,trend:a.trend?{...a.trend}:null,warning:a.warning,
   reserve:a.reserve?{...a.reserve}:null,front:a.frontGap,rear:a.rearGap,signal:a.indicator,contact:trip.collision});
  // Keep the reference in sync during the live post-roll. Display
  // only the portion when neither car had finished its pass.
  if(baseline&&!everManual&&!baseline.contacts&&!baseline.passing.completed&&!paired.at(-1)?.current.contact){
   followBaseline(initial);
   if(!done&&(i%6===0||currentStats?.clearedAt===i/60||currentStats?.crossedAt===i/60||
      baseline.contacts||trip.collision||baseline.passing.completed||a.completed||
      paired.at(-1)?.current.phase!==phase||paired.at(-1)?.baseline.phase!==baseline.passing.phase))
    paired.push({t:i/60,blue:rear.roadS,yellow:initial[0].roadS,second:initial[2]?.roadS??null,current:pose(trip),baseline:pose(baseline)});
  }
  if(a.completed>0)done??=i;
  return i>=duration*60||done!==null&&i-done>=90;
 }
 function finish(){
  // The live car can be home before the reference car even signals
  // right. Continue just the reference on a private copy of the traffic.
  if(baseline&&!everManual&&!trip.contacts&&!baseline.contacts&&!baseline.passing.completed){
   const advance=makePassTraffic(road,baseline.car,true);
   const copy=advance(0,0,baseline.car);
   copy.splice(0,copy.length,...initial.map(o=>({...o})));
   for(let j=i;j<duration*60&&!baseline.contacts&&!baseline.passing.completed;j++)
    followBaseline(update(1/60,j/60,baseline.car,advance,copy[1]));
  }
  return {schema:'roadlab.pass.2',config,events,frames,manual:everManual,completed:trip.passing.completed,returnBrake,
   version:'1.17',yieldStats:everManual?null:currentStats,
   comparison:baseline&&!everManual?{version:yielding?'1.16':'1.15',yieldStats:oldStats,frames:paired,
    firstContact:baseline.lastContact?.time??null,returnBrake:oldBrake,
    completed:baseline.passing.completed,at:baseline.passing.completed?Math.round(baseline.time*60)/60:null}:null,
   success:done!=null&&!everManual&&!trip.contacts,contacts:trip.contacts,time:i/60,at:done===null?null:done/60};
 }
 return {pass:true,initial,mode:'predict',config,update,after,events,finish};
}

export function createOvertake({start,leave,grip}){
 const d=document.createElement('dialog');d.id='passLab';d.setAttribute('aria-label','自主超车实验');
 d.innerHTML=`<div class="pf-head"><div><small>ROADLAB　/　高速决策</small><h2>自主超车</h2></div>
 <button data-ot-close>返回驾驶　×</button></div>
 <section data-ot-summary hidden>
  <div class="pf-sub"><b data-ot-verdict></b><button data-ot-save>导出本次数据</button></div>
  <div data-ot-config></div>
  <div data-ot-compare hidden></div>
  <div data-ot-review hidden>
   <b data-ot-decision></b>
   <div class="ot-key"><span>当前余量</span><span>预测余量</span><span>0 m 为并线门槛</span></div>
   <canvas data-ot-plot aria-label="左后车的间距余量随时间变化，横轴为实验时间，纵轴为米"></canvas>
   <input data-ot-scrub type="range" min="0" step="1" aria-label="查看左后车观测记录">
   <output data-ot-reading></output>
  </div>
  <details data-ot-history><summary>完整决策时间线</summary><div data-ot-steps></div></details>
 </section>
 <div class="ot-track" data-ot-track>
  <div class="ot-lane"><div data-ot-second hidden><b></b>第二辆快车</div><div data-ot-blue><b></b><span></span></div></div>
  <div class="ot-lane"><div><b></b>自车　112 km/h</div><div><b></b>慢车　72 km/h</div></div>
 </div>
 <div class="ot-settings">
  <label>左后车反应<select data-ot-reaction>
   <option value="classic">经典场景</option>
   <option value="follow">让快车先行</option>
   <option value="press">打灯后加速</option>
   <option value="yield">主动减速让行</option>
   <option value="feint">先加速再让行</option>
   <option value="far">远处突然加速</option>
   <option value="steady">远处保持匀速</option>
  </select></label>
  <label title="固定低附着压力测试，独立于行车天气策略"><input data-ot-wet type="checkbox"> 雨天低附着</label>
 </div>
 <div data-ot-follow hidden>
  <label>前方慢车距离<input data-ot-front type="range" min="44" max="140" step="1"><output data-ot-range></output></label>
  <div class="ot-presets"><button type="button" data-distance="44">44 m</button>
   <button type="button" data-distance="82">82 m</button><button type="button" data-distance="124">124 m</button>
   <label><input data-ot-pair type="checkbox"> 再来一辆快车</label></div>
 </div>
 <div data-ot-adjust hidden>
  <label>初始车距<input data-ot-space type="range" min="45" max="140" step="1"><output data-ot-meters></output></label>
  <label data-ot-boost>后车加速度<input data-ot-accel type="range" min="0.9" max="3.7" step="0.1"><output data-ot-rate></output></label>
 </div>
 <div class="pf-group ot-options" data-ot-options>
  <label><input data-ot-fast type="checkbox" checked> 左后方有快车</label>
  <label><input data-ot-near type="checkbox"> 慢车距我 44 米</label>
 </div>
 <p data-ot-intro>前方 <b data-ot-distance>82</b> 米有慢车。<span data-ot-hint></span>最多 <span data-ot-limit></span> 秒，按 F 接管。</p>
 <div class="pf-group"><button data-ot-grip>极限试车场</button><button class="primary" data-ot-start>开始超车实验　→</button></div>`;
 const hud=document.createElement('section');hud.id='passHud';hud.className='glass';hud.hidden=true;
 hud.innerHTML=`<div><b></b><small></small></div><strong></strong>
 <canvas width="460" height="126" aria-label="两条车道上的邻车位置，前进方向朝右"></canvas>
 <output></output><small data-ot-pedals></small><small data-ot-reserve hidden></small>
 <section data-ot-trend hidden><div></div><span></span><span></span></section>`;
 document.body.append(d,hud);
 const get=n=>d.querySelector('[data-ot-'+n+']'),g=hud.querySelector('canvas').getContext('2d');
 const reaction=get('reaction'),query=new URLSearchParams(location.search);
 const plot=get('plot'),scrub=get('scrub');
 let last,samples=[];
 const close=()=>d.close();
 const open=()=>{if(!d.open)d.showModal();d.scrollTop=0};
 const distant=name=>name==='far'||name==='steady';
 const space=get('space'),accel=get('accel');
 const front=get('front'),pair=get('pair'),presets=d.querySelectorAll('[data-distance]');
 front.value=frontDistance(query.get('front'));pair.checked=query.get('pair')==='1';
 front.oninput=pair.onchange=setup;
 for(const button of presets)button.onclick=()=>{front.value=button.dataset.distance;setup()};
 const defaults=parameters(query.get('space'),query.get('accel'));
 space.value=defaults.space;accel.value=defaults.accel;
 get('wet').checked=query.get('wet')==='1';
 space.oninput=accel.oninput=setup;
 function setup(){
  const classic=reaction.value==='classic',far=distant(reaction.value),follow=reaction.value==='follow';
  get('options').hidden=!classic;
  get('follow').hidden=!follow;
  get('range').textContent=front.value+' m';
  for(const button of presets)button.setAttribute('aria-pressed',button.dataset.distance===front.value);
  const tandem=follow&&pair.checked;
  get('second').hidden=!tandem;
  get('track').classList.toggle('ot-pair',tandem);
  get('adjust').hidden=!far;get('boost').hidden=reaction.value!=='far';
  get('meters').textContent=space.value+' m';
  get('rate').textContent=(+accel.value).toFixed(1)+' m/s²';
  get('track').style.setProperty('--ot-offset',(80*space.value/(+space.value+95))+'%');
  get('track').classList.toggle('ot-far',far);
  get('blue').hidden=classic&&!get('fast').checked;
  get('blue').querySelector('span').textContent=classic||follow?'左后快车　140 km/h':far?'左后车　97 km/h':'左后车　112 km/h';
  get('distance').textContent=follow?front.value:classic&&get('near').checked?'44':'82';
  get('limit').textContent=far||follow?'45':'30';
  get('hint').textContent=follow?'蓝车从左后方 38 米驶来。'+(tandem?'紫车以相同车速跟在它后面 54 米。':'')+
   '观察松油、制动和并线时机，结束后可与 1.16 同步回看。':classic?'观察智驾如何先评估留在原道跟车的余量，再决定何时向左并线。':far?
   (reaction.value==='far'?'蓝车在第 1.4 秒开始加速，直到 144 km/h。':'蓝车始终保持 97 km/h。')+'结束后可拖动时间轴对照两套决策。':
   '蓝车从左后方 60 米等速起步。换一种反应再跑，看看智驾何时取消打灯、何时重新尝试。';
  if(last){
   const c=last.config;
   const same=c.reaction===reaction.value&&c.wet===get('wet').checked&&
    (!classic||c.fast===get('fast').checked&&c.near===get('near').checked)&&
    (!follow||c.front===+front.value&&c.pair===pair.checked)&&
    (!far||+space.value===c.space&&(reaction.value==='steady'||+accel.value===c.accel));
   get('intro').hidden=same;
   get('start').textContent=same?'再跑一次　→':'按新设置开始　→';
  }
 }
 if(query.get('reserve')==='1'){get('near').checked=true;get('fast').checked=false}
 if([...reaction.options].some(o=>o.value===query.get('reaction')))reaction.value=query.get('reaction');
 for(const field of [reaction,get('near'),get('fast'),get('wet')])field.onchange=setup;
 setup();
 get('close').onclick=close;get('grip').onclick=()=>{close();grip()};
 get('start').onclick=()=>{
  const classic=reaction.value==='classic';
  const scenario=distant(reaction.value)?{space:+space.value,accel:+accel.value}:
   reaction.value==='follow'?{front:+front.value,pair:pair.checked}:{};
  close();start({pass:true,reaction:reaction.value,...scenario,near:classic&&get('near').checked,
   wet:get('wet').checked,fast:!classic||get('fast').checked});
 };
 get('save').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(last)],{type:'application/json'}));
  a.download='roadlab-pass-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 const signed=v=>(v>0?'+':'')+v.toFixed(1);
 const status=t=>({watch:'观察中',steady:'维持车速',press:'加速',yield:'减速'})[t.status]||'观察中';
 const observed=t=>(t.lane==='left'?'左':'右')+'后车'+status(t)+'　'+Math.round(t.speed*3.6)+' km/h';
 const forecast=t=>t.horizon.toFixed(1)+' s 后 '+signed(t.forecast)+' m';
 const withdrew=(e,previous)=>previous?.phase==='signalLeft'&&e?.phase==='waiting'||
  previous?.phase==='left'&&e?.phase==='cancel';
 // Keep the two lanes separate. A right-rear observation on the return
 // manoeuvre would otherwise look like the blue car changed speed abruptly.
 function plotReview(){
  if(!samples.length||!plot.clientWidth)return;
  const w=plot.clientWidth,h=plot.clientHeight,k=window.devicePixelRatio||1;
  plot.width=w*k;plot.height=h*k;
  const ctx=plot.getContext('2d');ctx.scale(k,k);
  const values=samples.flatMap(f=>[f.trend.margin,f.trend.forecast]);
  const high=Math.max(5,...values),low=Math.min(-5,...values);
  const first=samples[0].t,end=samples.at(-1).t;
  const x=f=>5+(w-10)*(f.t-first)/Math.max(.01,end-first);
  const y=m=>6+(h-27)*(high-m)/(high-low);
  const focus=samples[+scrub.value],t=focus.trend;
  ctx.fillStyle='#ff8e6410';ctx.fillRect(0,y(0),w,h-16-y(0));
  ctx.fillStyle='#a8bfcc';ctx.font='11px Consolas, sans-serif';
  ctx.fillText(first.toFixed(1)+' s',3,h-3);ctx.textAlign='right';ctx.fillText(end.toFixed(1)+' s',w-3,h-3);
  ctx.fillStyle='#abcde377';ctx.fillRect(0,y(0),w,1);ctx.fillRect(x(focus),0,1,h-16);
  for(const [key,color] of [['margin','#77f2d4'],['forecast','#ffba6a']]){
   ctx.strokeStyle=ctx.fillStyle=color;ctx.lineWidth=2;
   ctx.setLineDash(key==='margin'?[]:[5,3]);ctx.beginPath();
   let prev;
   for(const f of samples){
    if(!prev||f.t-prev.t>.15||f.trend.id!==prev.trend.id)ctx.moveTo(x(f),y(f.trend[key]));
    else ctx.lineTo(x(f),y(f.trend[key]));
    prev=f;
   }
   ctx.stroke();ctx.beginPath();ctx.arc(x(focus),y(t[key]),3,0,2*Math.PI);ctx.fill();
  }
  get('reading').textContent=focus.t.toFixed(2)+' s　'+observed(t)+'　余量 '+signed(t.margin)+' m　→　'+forecast(t);
  scrub.setAttribute('aria-valuetext',get('reading').textContent);
 }
 scrub.oninput=plotReview;
 new ResizeObserver(plotReview).observe(plot);
 function review(result){
  const {frames,events}=result;
  const index=events.findIndex((e,i)=>withdrew(e,events[i-1]));
  const stop=events[index],retry=stop&&events.slice(index+1).find(e=>e.phase==='signalLeft');
  const left=events.find(e=>e.phase==='left'&&(!stop||e.t>stop.t));
  const visible=f=>f.phase!=='manual'&&f.trend?.lane==='left';
  samples=frames.filter(visible);
  // The event is sampled at the physics tick and can fall between 10 Hz frames.
  const focus=[stop,left].find(e=>e&&visible(e));
  if(focus&&!samples.some(f=>f.t===focus.t))samples.push(focus);
  samples.sort((a,b)=>a.t-b.t);
  get('review').hidden=!samples.length;
  if(!samples.length)return;
  const describe=e=>e.t.toFixed(2)+' s ';
  const parts=[];
  if(stop)parts.push(describe(stop)+(stop.phase==='cancel'?'撤回左移':'取消左转灯')+(stop.reason?' · '+stop.reason:''));
  if(retry)parts.push(describe(retry)+'再次打灯');
  if(left)parts.push(describe(left)+'开始左移');
  else if(stop&&!retry)parts.push(result.manual?'随后人工接管':'未再次打灯');
  get('decision').textContent=parts.join('　→　')||'左后车间距余量';
  scrub.max=samples.length-1;
  scrub.value=focus?samples.findIndex(f=>f.t===focus.t):0;
 }
 function finish(result){
  leave();last=result;
  get('summary').hidden=false;get('track').hidden=true;
  const verdict=result.contacts?'发生接触':result.manual?'含人工接管':result.success?'已超车并回到右道':'未完成超车';
  get('verdict').textContent=verdict+'　·　'+(result.at??result.time).toFixed(1)+' s';
  const config=result.config;
  const response=[...reaction.options].find(o=>o.value===config.reaction).text;
  const detail=distant(config.reaction)?'　·　'+config.space+' m　·　'+config.accel.toFixed(1)+' m/s²':
   config.fast&&config.reaction==='classic'||config.reaction==='follow'?'　·　前车 '+config.front+' m　·　'+(config.pair?'双快车':'单快车'):'';
  get('config').textContent=config.model+' 款 03　·　'+(config.wet?'雨天低附着':'干地')+'　·　'+response+detail;
  get('history').open=!result.comparison;
  const list=get('steps');list.replaceChildren();
  for(const [i,e] of result.events.entries()){
   const item=document.createElement('span');
   item.textContent=e.t.toFixed(2)+' s　'+(withdrew(e,result.events[i-1])?(e.phase==='cancel'?'撤回左移':'撤灯跟车'):e.label);
   list.append(item);
  }
  renderComparison(get('compare'),result);
  review(result);setup();open();plotReview();
 }
 function update(trip,trial){
  hud.hidden=!trial?.pass;
  if(hud.hidden)return;
  const a=trip.passing,c=trip.car,events=trial.events,far=distant(trial.config.reaction);
  const stop=withdrew(events.at(-1),events.at(-2))?events.at(-1):null;
  const waiting=a.phase==='waiting'&&a.glide;
  const label=waiting?(c.braking>.01?'减速让行':c.throttle<.001?'松油滑行':'跟车观察'):a.label;
  hud.querySelector('b').textContent=trip.auto?stop?(stop.phase==='cancel'?'撤回左移 · 恢复跟车':'已撤灯 · 跟车观察'):label||'观察前车':'人工接管';
  hud.querySelector('small').textContent=trip.time.toFixed(1)+' / '+trial.config.duration+' s';
  hud.querySelector('strong').textContent=trip.auto?a.reason||a.warning||(a.indicator<0?'← 左转灯':a.indicator>0?'右转灯 →':a.completed?'已回到右道':'监测相邻车道'):'F 恢复智驾';
  const dist=v=>v==null?'—':Math.round(v)+' m';
  const yielding=a.glide&&trial.config.fast;
  hud.querySelector('output').textContent=yielding?'原道前车 '+dist(trip.gap)+'　左前 '+dist(a.frontGap)+'　左后 '+dist(a.rearGap):
   '目标道　前 '+dist(a.frontGap)+'　后 '+dist(a.rearGap);
  hud.querySelector('[data-ot-pedals]').textContent='油门 '+Math.round(c.throttle*100)+'%　制动 '+Math.round(c.braking*100)+'%';
  const reserve=hud.querySelector('[data-ot-reserve]');
  reserve.hidden=!trip.auto||a.reserve?.front==null;
  if(!reserve.hidden){
   const m=a.reserve.front;
   reserve.textContent='取消超车后　前方'+(m<0?'还差 ':'多出 ')+Math.abs(m).toFixed(1)+' m';
   reserve.style.color=m<0?'#ffbf89':'#73ebcf';
  }
  const panel=hud.querySelector('[data-ot-trend]'),t=a.trend;
  panel.hidden=!trip.auto||!t;
  if(!panel.hidden){
   panel.children[0].textContent=observed(t);
   panel.children[1].textContent='余量 '+signed(t.margin)+' m';
   panel.children[2].textContent=forecast(t);
   panel.children[1].style.color=t.margin<0?'#ffba6a':'#77f2d4';
   panel.children[2].style.color=t.forecast<0?'#ffba6a':'#77f2d4';
  }
  g.clearRect(0,0,460,126);g.fillStyle='#24394c';g.fillRect(0,5,460,116);
  g.fillStyle='#70889a';for(let j=0;j<460;j+=40)g.fillRect(j,62,22,2);
  function vehicle(car,col){
   const factor=far?Math.min(2.35,215/trial.config.space):Math.min(trial.config.pair?1.9:2.8,240/trial.config.front);
   const x=(far?240:195)+(car.roadS-c.roadS)*factor,y=34+(car.roadR-2.45)*16;
   g.beginPath();g.roundRect(x-17,y-10,34,20,5);g.fillStyle=col;g.fill();
   g.fillStyle='#0d2234';g.fillRect(x+4,y-8,6,16);g.fillRect(x-10,y-8,4,16);
  }
  for(const o of trial.initial)vehicle(o,o.id==='pass-rear'?'#53b5ff':o.id==='pass-second'?'#ba9dff':'#ffcf5e');
  vehicle(c,'#ff8d46');
 }
 return {open,close,modal:()=>d.open,update,finish};
}

