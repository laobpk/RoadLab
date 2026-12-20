const names={predict:'预判让行',react:'入道响应',human:'人工驾驶',mixed:'人机接管'};
const colors={predict:'#77f3d1',react:'#ada5ff',human:'#75bcff',mixed:'#75bcff'};
const orange='#ffad60',grey='#a2b6c9';
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—';
const speed=f=>f.v*3.6;
const markup=`
<div class="db-head">
 <div><small>ROADLAB　/　并线复盘</small><h2 data-db-title></h2></div>
 <div class="db-tools"><button data-db-another hidden>下一场盲测</button><button data-db-exit aria-label="退出复盘">退出　×</button></div>
</div>
<div class="db-body">
 <div class="db-road">
  <canvas aria-label="俯视图，车辆沿道路向上行驶，轨迹显示最近两秒"></canvas>
  <div class="db-tag"><b data-db-mode></b><span data-db-gap></span></div>
  <div class="db-state"><b data-db-action></b><span data-db-intent></span></div>
 </div>
 <div class="db-side">
  <div class="db-report"><div data-db-report></div><small data-db-compare></small><small data-db-learn hidden></small></div>
  <div class="db-table">
   <div><span>切换视角</span><span>首次让行 <i>s</i></span><span>最小净距 <i>m</i></span><span>峰值减速 <i>m/s²</i></span></div>
   <section></section>
  </div>
  <div class="db-values">
   <div>自车 <i>km/h</i><b data-db-v></b></div>
   <div>右车 <i>km/h</i><b data-db-u></b></div>
   <div>右车左移 <i>m</i><b data-db-shift></b></div>
   <div>制动踏板<b data-db-brake></b></div>
  </div>
  <canvas class="db-plot" aria-label="各模式自车速度及右车横移时序，可拖动选择时间"></canvas>
 </div>
</div>
<div class="db-control">
 <button data-db-play>播放</button><output data-db-time></output>
 <input aria-label="回放时间（秒）" type="range" min="0" step=".01">
 <button data-db-rate aria-label="切换回放倍速">1×</button>
 <button data-db-save>导出</button><button data-db-retry class="primary">再跑一次</button>
</div>`;

// Select an observed frame. Do not interpolate through discrete decisions or contact.
function indexAt(frames,t){
 let i=0,j=frames.length;
 while(i+1<j){const k=(i+j)>>1;if(frames[k].t<=t+1e-7)i=k;else j=k}
 return i;
}
function paint(canvas,fn){
 const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,devicePixelRatio);
 if(!w||!h)return;
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
 }
 const g=canvas.getContext('2d');
 g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
 g.lineJoin='round';g.lineCap='round';
 fn(g,w,h);
}
function line(g,color,width,points){
 g.beginPath();
 for(const [x,y] of points)g.lineTo(x,y);
 g.lineWidth=width;g.strokeStyle=color;g.stroke();
}
function label(g,text,x,y,color=grey,align='left'){
 g.font='12px "Segoe UI","Microsoft YaHei UI",sans-serif';
 g.fillStyle=color;g.textAlign=align;g.fillText(text,x,y);
}
function vehicle(g,x,y,w,h,color,signal){
 g.save();g.translate(x,y);
 const box=(color,left,top,width,height,radius)=>{
  g.fillStyle=color;g.beginPath();g.roundRect(left*w,top*h,width*w,height*h,radius*w);g.fill();
 };
 g.shadowColor=color+'55';g.shadowBlur=14;
 box(color,-.5,-.5,1,1,.21);g.shadowBlur=0;
 box('#132539',-.43,-.28,.86,.6,.16);box(color,-.31,-.1,.62,.28,.09);
 box('#ffffff80',-.35,-.42,.7,.025,.04);
 for(const side of [-.4,.16])box('#ff6554',side,.425,.24,.043,.025);
 if(signal){
  g.shadowColor='#ffc250';g.shadowBlur=9;
  for(const edge of [-.43,.32])box('#ffd15d',-.59,edge,.23,.1,.06);
 }
 g.restore();
}
function drawRoad(g,w,h,run,k){
 const {frames,mode}=run,f=frames[k],color=colors[mode];
 const sx=Math.min(32,w/12),x=r=>w/2+(r-4.275)*sx;
 const front=Math.max(10,f.x+4),rear=Math.max(6,4-f.x);
 const sy=(h-84)/(front+rear),y=s=>42+sy*(front-s);
 const l=x(.625),m=x(4.275),r=x(7.925);
 g.fillStyle='#1a2a40';g.fillRect(l,0,r-l,h);
 for(const edge of [l,r]){
  line(g,'#334962',7,[[edge,0],[edge,h]]);
  line(g,'#9eb0c4',1,[[edge,0],[edge,h]]);
 }
 const spacing=Math.max(16,sy*5);
 g.setLineDash([spacing*.46,spacing*.54]);
 g.lineDashOffset=-run.station[k]*sy;
 line(g,'#93a5b6',1.5,[[m,0],[m,h]]);
 g.setLineDash([]);g.lineDashOffset=0;
 // Express both histories in the current ego frame along the road centreline.
 const start=indexAt(frames,f.t-2),trail=frames.slice(start,k+1);
 for(const other of [true,false]){
  const tint=other?orange:color;
  const points=trail.map((p,i)=>[x(other?p.r:p.egoR),y(run.station[start+i]-run.station[k]+(other?p.x:0))]);
  line(g,tint+'22',sx*.76,points);line(g,tint+'ba',2,points);
 }
 const carW=Math.min(sx*1.82,Math.max(13,sy*2.25)),carH=Math.min(carW*2.55,Math.max(26,sy*4.68));
 const tx=x(f.r),ty=y(f.x),ex=x(f.egoR),ey=y(0);
 vehicle(g,tx,ty,carW,carH,orange,f.signal===-1&&f.t%.8<.43);
 vehicle(g,ex,ey,carW,carH,color,false);
 label(g,f.signal===-1?'左转灯':'右车',w-10,ty+4,orange,'right');
 label(g,'自车',10,ey+4,color);
 if(f.contact)label(g,'接触',w/2,Math.max(48,ty-carH/2-7),'#ff887a','center');
}

export function createDebrief({retry,exit,save,another}){
 const d=document.createElement('dialog');
 d.id='debrief';d.setAttribute('aria-label','并线复盘');d.innerHTML=markup;document.body.append(d);
 const q=s=>d.querySelector(s),get=s=>q('[data-db-'+s+']'),write=(s,v)=>get(s).textContent=v;
 const bar=q('input'),plot=q('.db-plot'),play=get('play'),rows=q('section');
 let runs=[],selected=0,end=0,t=0,raf=0,last=0,rate=1,top=0,base=0,previous=-1;
 function chart(g,w,h){
  const run=runs[selected],x=t=>6+(w-12)*t/end;
  const scale=h*.52,baseline=h-21;
  const high=f=>scale-(scale-21)*(speed(f)-base)/(top-base);
  const low=f=>baseline-(baseline-scale-21)*(run.frames[0].r-f.r)/4;
  const cross=run.stats.crossing;
  if(cross!=null){
   g.fillStyle='#ffad6010';g.fillRect(x(cross),0,w-x(cross),baseline);
   g.setLineDash([3,4]);line(g,orange+'aa',1,[[x(cross),16],[x(cross),baseline]]);g.setLineDash([]);
   label(g,'切入',Math.min(w-90,Math.max(106,x(cross)+5)),12,orange);
  }
  for(const y of [scale,baseline])line(g,'#ffffff24',1,[[6,y],[w-6,y]]);
  for(let i=0;i<=4;i++){
   const time=end*i/4;
   label(g,+time.toFixed(1)+' s',x(time),h-3,grey,!i?'left':i===4?'right':'center');
  }
  label(g,'自车速度  km/h',6,12);label(g,'右车左移  m',6,scale+16,orange);
  label(g,base+' – '+top,w-6,12,grey,'right');
  for(const r of runs){
   const color=colors[r.mode],active=r===run;
   line(g,color+(active?'':'a0'),active?2.6:1.6,r.frames.map(f=>[x(f.t),high(f)]));
   if(r.stats.firstYield!=null){
    const f=r.frames[indexAt(r.frames,r.stats.firstYield)];
    g.fillStyle=color;g.fillRect(x(f.t)-3,high(f)-3,6,6);
   }
  }
  line(g,orange,2,run.frames.map(f=>[x(f.t),low(f)]));
  line(g,'#ecfaffac',1,[[x(t),16],[x(t),baseline]]);
  const f=run.frames[indexAt(run.frames,t)];
  for(const [v,c] of [[high(f),colors[run.mode]],[low(f),orange]]){
   g.fillStyle=c;g.beginPath();g.arc(x(t),v,4,0,Math.PI*2);g.fill();
  }
 }
 function render(force=false){
  if(!d.open)return;
  const r=runs[selected],k=indexAt(r.frames,t),f=r.frames[k];
  bar.value=t;write('time',fmt(t)+' / '+fmt(end)+' s');
  if(!force&&k===previous)return;
  previous=k;
  write('mode',r.mode==='mixed'?(f.auto?'智驾中':'人工接管'):names[r.mode]);
  get('mode').style.color=colors[r.mode];
  write('gap',Number.isFinite(f.gap)?(f.gap>=0?'纵向净距 '+fmt(f.gap)+' m':f.x>0?'纵向重叠':'已驶过右车'):'中心纵距 '+fmt(f.x)+' m');
  write('action',f.contact?'模拟接触':f.action);
  write('intent','并线特征 '+fmt(f.prediction*100,0)+' / 100');
  write('v',fmt(speed(f)));write('u',fmt(f.u*3.6));write('shift',fmt(r.frames[0].r-f.r,2));
  write('brake',fmt(f.brake*100,0)+'%');
  paint(q('canvas'),(g,w,h)=>drawRoad(g,w,h,r,k));paint(plot,chart);
 }
 function choose(index){
  selected=index;
  const {stats:s,mode}=runs[index];
  const lead=s.firstYield==null||s.crossing==null?null:s.crossing-s.firstYield;
  const summary=!s.merging&&s.crossing!=null?'两车横向接近，右车未完成并入':s.crossing==null?(s.merging?'右车未在前方切入':s.firstYield==null?'右车未切入，未让行':'右车未切入，已让行'):
   lead==null?'右车切入前未让行':lead===0?'切入时开始让行':'切入'+(lead>0?'前':'后')+' '+fmt(Math.abs(lead),2)+' 秒开始让行';
  write('report',summary+(s.contact?' · 发生接触':''));
  const p=runs.find(r=>r.mode==='predict')?.stats,a=runs.find(r=>r.mode==='react')?.stats;
  if(mode==='human'&&p?.firstYield!=null&&s.firstYield!=null){
   const diff=p.firstYield-s.firstYield;
   const timing=Math.abs(diff)<.01?'你和预判模式同时让行':'你比预判模式'+(diff>0?'早':'晚')+' '+fmt(Math.abs(diff),2)+' 秒让行';
   const gap=s.minGap!=null&&p.minGap!=null?s.minGap-p.minGap:null;
   write('compare',timing+(gap==null||s.contact?'':' · 最小净距'+(gap>=0?'多 ':'少 ')+fmt(Math.abs(gap),2)+' m'));
  }else{
   write('compare',p?.firstYield!=null&&a?.firstYield!=null&&Math.abs(p.firstYield-a.firstYield)>.005?
    '相比入道响应，预判'+(p.firstYield<a.firstYield?'早':'晚')+' '+fmt(Math.abs(p.firstYield-a.firstYield),2)+' 秒让行':
    '净距仅统计右车在前方且两车横向重叠的时段');
  }
  get('report').style.color=s.contact?'#ff978b':colors[mode];
  Array.from(rows.children).forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
  render(true);
 }
 function stop(){cancelAnimationFrame(raf);raf=0;play.textContent='播放'}
 function step(now){
  t=Math.min(end,t+(now-last)*rate/1000);last=now;render();
  if(t>=end||!d.open)return stop();
  raf=requestAnimationFrame(step);
 }
 play.onclick=()=>{
  if(raf)return stop();
  if(t>=end)t=0;
  play.textContent='暂停';last=performance.now();raf=requestAnimationFrame(step);
 };
 get('rate').onclick=()=>{rate=rate===1?.5:rate===.5?2:1;write('rate',rate+'×')};
 function seek(time){stop();t=Math.max(0,Math.min(end,time));render(true)}
 bar.oninput=()=>seek(+bar.value);
 function drag(e){
  const box=plot.getBoundingClientRect();seek(end*(e.clientX-box.left-6)/(box.width-12));
 }
 plot.onpointerdown=e=>{plot.setPointerCapture(e.pointerId);drag(e)};
 plot.onpointermove=e=>{if(plot.hasPointerCapture(e.pointerId))drag(e)};
 function close(){stop();if(d.open)d.close()}
 get('exit').onclick=()=>{close();exit()};
 get('retry').onclick=()=>{close();retry()};
 get('another').onclick=()=>{close();another?.()};
 get('save').onclick=()=>save();
 d.oncancel=e=>{e.preventDefault();get('exit').click()};
 d.onkeydown=e=>{
  e.stopPropagation();
  if(e.key==='Escape'){e.preventDefault();get('exit').click()}
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   e.preventDefault();seek(t+(e.key==='ArrowRight'?.1:-.1));
  }
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 new ResizeObserver(()=>render(true)).observe(plot);
 function show(result,note=''){
  const blind=result.config?.blind;
  get('another').hidden=!blind||!another;
  write('learn',note);get('learn').hidden=!note;
  stop();write('title',(blind?'盲测 · ':'')+result.title);rows.replaceChildren();
  runs=result.runs.map((run,i)=>{
   const b=document.createElement('button'),s=run.stats,station=[0];
   b.style.setProperty('--run',colors[run.mode]);b.onclick=()=>choose(i);
   b.innerHTML='<span>'+names[run.mode]+(i?'':' <i>本次</i>')+'</span><span>'+fmt(s.firstYield,2)+'</span><span>'+
    fmt(s.minGap,2)+'</span><span>'+fmt(s.peakBrake,2)+'</span>';
   rows.append(b);
   const fs=run.frames;
   for(let j=1;j<fs.length;j++)station.push(Number.isFinite(fs[j].s)&&Number.isFinite(fs[0].s)?
    fs[j].s-fs[0].s:station[j-1]+(fs[j].t-fs[j-1].t)*(fs[j].v+fs[j-1].v)/2);
   return {...run,station};
  });
  end=Math.max(.1,...runs.map(r=>r.frames.at(-1).t));bar.max=end;
  const velocities=runs.flatMap(r=>r.frames.map(speed));
  top=Math.ceil((Math.max(...velocities)+2)/5)*5;
  base=Math.floor((Math.min(...velocities)-2)/5)*5;
  if(base<0&&Math.min(...velocities)>=0)base=0;
  t=runs[0].stats.crossing??runs[0].stats.firstYield??end/2;
  if(!d.open)d.showModal();
  d.scrollTop=0;choose(0);
 }
 return {show,close,note:value=>{write('learn',value);get('learn').hidden=!value},modal:()=>d.open};
}
