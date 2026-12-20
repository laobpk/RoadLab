// Both runs use the same road coordinates and the same traffic.
// Position and pedal playback covers only the common time window. The
// completion times and brake peaks come from each independent full run.
export function renderComparison(box,result){
 const old=result.comparison,frames=old?.frames;
 box.hidden=!frames?.length;box.replaceChildren();
 if(box.hidden)return;
 const last=frames.at(-1);
 const yielding=old.version==='1.16';
 const prior=yielding?'常规跟车':'跟车优先',current=yielding?'滑行让行':'主动超车';
 const tandem=Number.isFinite(frames[0].second);
 const hit=last.baseline.contact||last.current.contact;
 const frameAt=t=>t==null?null:frames.find(p=>p.t>=t);
 const left=frames.find(p=>p.current.phase==='left');
 const returning=frames.find(p=>p.current.phase==='right');
 const focus=hit?last:(yielding&&left)||returning||last;
 const time=t=>t.toFixed(2)+' s';
 const speed=v=>v==null?'—':(v*3.6).toFixed(1)+' km/h';
 // Match the pedal deadband used to count closed-throttle coasting.
 const percent=(v,digits=0)=>v==null?'—':v<1e-6?'0%':
  v*100<10**-digits?'<'+10**-digits+'%':(v*100).toFixed(digits)+'%';
 const oldHit=old.firstContact!=null||last.baseline.contact;
 const newHit=!!result.contacts||last.current.contact;
 const delta=result.success&&old.at!=null?old.at-result.at:null;
 const title=oldHit&&newHit?'两组均发生接触':
  oldHit?prior+'组发生接触':newHit?current+'组发生接触':
  delta==null?'部分实验未完成':delta===0?'两组用时相同':
  current+(delta>0?'快 ':'慢 ')+time(Math.abs(delta));
 function metrics(stats){
  if(!yielding||!stats)return '';
  const {minSpeed,peakBrake,clearedAt,leftAt,coastTime,entryGap}=stats;
  const delay=clearedAt!=null&&leftAt!=null&&leftAt>=clearedAt?time(leftAt-clearedAt):'—';
  return `<div class="ot-yield-stats">
   <span>最低车速<b data-ot-min-speed>${speed(minSpeed)}</b></span>
   <span>制动峰值<b data-ot-yield-peak>${percent(peakBrake,1)}</b></span>
   <span>滑行时长<b data-ot-coast>${coastTime==null?'—':time(coastTime)}</b></span>
   <span>车尾通过至左移<b data-ot-delay>${delay}</b></span>
   <span>越线净距<b data-ot-entry-gap>${entryGap==null?'—':entryGap.toFixed(1)+' m'}</b></span>
  </div>`;
 }
 const row=(id,name,version,run,contact)=>`
  <div data-ot-run="${id}">
   <div class="ot-outcome"><b>${name} <small>${version}</small></b>
    <strong data-ot-elapsed>${contact?'发生接触':run.at==null?'未完成':time(run.at)}</strong>
    <span>回右制动峰值 <b data-ot-peak>${percent(run.returnBrake,1)}</b></span>
   </div>
   <svg viewBox="0 0 460 56" role="img" aria-label="${name}组相对位置，橙色自车，蓝色后车，${tandem?'紫色第二辆快车，':''}黄色慢车，向右行驶"></svg>
   <div class="ot-inputs"><span data-ot-phase></span><b data-ot-speed></b>
    <span>油门 <b data-ot-throttle></b></span><span>制动 <b data-ot-brake></b></span>
   </div>
   ${metrics(run.yieldStats)}
  </div>`;
 box.innerHTML=`<div class="ot-replay-title"><b>同场对照</b><span></span><output></output></div>
  ${yielding?'<div class="ot-yield-note">统计到自车中心越线。净距从自车车头量到左侧最后一辆快车的车尾。</div>':''}
  ${row('baseline',prior,yielding?'1.16':'1.15',old,oldHit)}
  ${row('current',current,'1.17',result,newHit)}
  <div class="ot-replay-controls"><button type="button">起点</button>
   <input type="range" min="0" step="1" aria-label="同步回看两套决策"></div>`;
 const summary=box.querySelector('span'),scrub=box.querySelector('input');
 const rows=box.querySelectorAll('[data-ot-run]');
 summary.textContent=title;
 summary.classList.toggle('ot-contact',oldHit||newHit);
 scrub.max=frames.length-1;
 const controls=box.querySelector('.ot-replay-controls');
 controls.querySelector('button').onclick=()=>draw(0);
 function jump(key,label,frame){
  if(!frame)return;
  const button=document.createElement('button'),index=frames.indexOf(frame);
  button.type='button';button.dataset.otJump=key;button.value=index;
  button.textContent=label;button.title=label+' · '+time(frame.t);
  button.onclick=()=>draw(index);
  controls.append(button);
 }
 if(yielding){
  jump('clear','车尾通过',frameAt(result.yieldStats?.clearedAt));
  jump('left','开始左移',left);
  jump('cross','中心越线',frameAt(result.yieldStats?.crossedAt));
 }
 if(hit)jump('hit','接触时刻',last);
 else if(returning)jump('right','回右时刻',returning);
 else jump('end','对照末帧',last);
 function draw(index){
  const f=frames[index],values=[f.blue,f.yellow,f.baseline.s,f.current.s];
  if(Number.isFinite(f.second))values.push(f.second);
  const near=Math.min(...values),far=Math.max(...values);
  const scale=Math.min(7,412/Math.max(far-near,1)),x=s=>230+(s-(near+far)/2)*scale;
  const car=(s,y,colour,signal=0)=>{
   const w=4.6*scale;
   return `<g transform="translate(${x(s)} ${y})">
    <rect x="${-w/2}" y="-6" rx="3" width="${w}" height="12" fill="${colour}"/>
    <path d="M${-w*.3} -5v10 M${w*.22} -5v10" stroke="#061a28" stroke-width="${w*.14}"/>
    ${signal?`<circle cx="${-w*.45}" cy="${signal*5}" r="3" fill="#ffde67" stroke="#592e00"/>`:''}</g>`;
  };
  rows.forEach(row=>{
   const ego=f[row.dataset.otRun];
   const field=key=>row.querySelector('[data-ot-'+key+']');
   field('phase').textContent=ego.contact?'发生接触':ego.label;
   field('phase').classList.toggle('ot-contact',ego.contact);
   field('speed').textContent=speed(ego.v);
   field('throttle').textContent=percent(ego.throttle);
   field('brake').textContent=percent(ego.braking);
   field('brake').classList.toggle('ot-contact',ego.braking>=1e-6);
   const y=16+(ego.r-2.45)*24/3.65;
   row.querySelector('svg').innerHTML=`<rect width="460" height="56" rx="7" fill="#24394b"/>
    <path d="M0 28h460" stroke="#8297a9" stroke-dasharray="12 9"/>
    <path d="M8 12l5 4-5 4m0 16 5 4-5 4" stroke="#9daebb" stroke-width="2" fill="none"/>
    ${Number.isFinite(f.second)?car(f.second,16,'#ba9dff'):''}
    ${car(f.blue,16,'#56b2ff')}${car(f.yellow,40,'#ffd568')}${car(ego.s,y,'#ff8a42',ego.signal)}
    ${ego.contact?`<circle cx="${x(ego.s)}" cy="${y}" r="14" stroke="#ff856d" stroke-width="2" fill="#ff826424"/>`:''}`;
  });
  scrub.value=index;
  const stamp=time(f.t);
  box.querySelector('output').textContent=stamp;
  scrub.setAttribute('aria-valuetext',stamp+'，'+prior+f.baseline.label+'，'+current+f.current.label);
  for(const button of controls.querySelectorAll('[data-ot-jump]'))
   button.setAttribute('aria-current',+button.value===index?'time':'false');
 }
 scrub.oninput=()=>draw(+scrub.value);
 draw(frames.indexOf(focus));
}
