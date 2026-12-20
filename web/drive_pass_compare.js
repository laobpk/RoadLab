// Both runs use the same road coordinates and the same blue/yellow cars.
// Position and pedal playback covers only the common time window. The
// completion times and brake peaks come from each independent full run.
export function renderComparison(box,result){
 const old=result.comparison,frames=old?.frames;
 box.hidden=!frames?.length;box.replaceChildren();
 if(box.hidden)return;
 const last=frames.at(-1);
 const hit=last.baseline.contact||last.current.contact;
 const returning=frames.find(p=>p.current.phase==='right');
 const focus=!hit&&returning||last;
 const time=t=>t.toFixed(2)+' s';
 const percent=(v,digits=0)=>v==null?'—':v===0?'0%':
  v*100<10**-digits?'<'+10**-digits+'%':(v*100).toFixed(digits)+'%';
 const oldHit=old.firstContact!=null||last.baseline.contact;
 const newHit=!!result.contacts||last.current.contact;
 const delta=result.success&&old.at!=null?old.at-result.at:null;
 const title=oldHit&&newHit?'两组均发生接触':
  oldHit?'跟车优先组发生接触':newHit?'主动超车组发生接触':
  delta==null?'部分实验未完成':delta===0?'两组用时相同':
  '主动超车'+(delta>0?'快 ':'慢 ')+time(Math.abs(delta));
 const row=(id,name,version,run,contact)=>`
  <div data-ot-run="${id}">
   <div class="ot-outcome"><b>${name} <small>${version}</small></b>
    <strong data-ot-elapsed>${contact?'发生接触':run.at==null?'未完成':time(run.at)}</strong>
    <span>回右制动峰值 <b data-ot-peak>${percent(run.returnBrake,1)}</b></span>
   </div>
   <svg viewBox="0 0 460 56" role="img" aria-label="${name}组相对位置，橙色自车，蓝色后车，黄色慢车，向右行驶"></svg>
   <div class="ot-inputs"><span data-ot-phase></span><b data-ot-speed></b>
    <span>油门 <b data-ot-throttle></b></span><span>制动 <b data-ot-brake></b></span>
   </div>
  </div>`;
 box.innerHTML=`<div class="ot-replay-title"><b>同场对照</b><span></span><output></output></div>
  ${row('baseline','跟车优先','1.15',old,oldHit)}
  ${row('current','主动超车','1.16',result,newHit)}
  <div class="ot-replay-controls"><button type="button">起点</button>
   <input type="range" min="0" step="1" aria-label="同步回看两套决策">
   <button type="button">关键帧</button></div>`;
 const summary=box.querySelector('span'),scrub=box.querySelector('input');
 const rows=box.querySelectorAll('[data-ot-run]');
 summary.textContent=title;
 summary.classList.toggle('ot-contact',oldHit||newHit);
 scrub.max=frames.length-1;
 function draw(index){
  const f=frames[index],values=[f.blue,f.yellow,f.baseline.s,f.current.s];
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
   field('speed').textContent=ego.v==null?'—':(ego.v*3.6).toFixed(1)+' km/h';
   field('throttle').textContent=percent(ego.throttle);
   field('brake').textContent=percent(ego.braking);
   field('brake').classList.toggle('ot-contact',ego.braking>0);
   const y=16+(ego.r-2.45)*24/3.65;
   row.querySelector('svg').innerHTML=`<rect width="460" height="56" rx="7" fill="#24394b"/>
    <path d="M0 28h460" stroke="#8297a9" stroke-dasharray="12 9"/>
    <path d="M8 12l5 4-5 4m0 16 5 4-5 4" stroke="#9daebb" stroke-width="2" fill="none"/>
    ${car(f.blue,16,'#56b2ff')}${car(f.yellow,40,'#ffd568')}${car(ego.s,y,'#ff8a42',ego.signal)}
    ${ego.contact?`<circle cx="${x(ego.s)}" cy="${y}" r="14" stroke="#ff856d" stroke-width="2" fill="#ff826424"/>`:''}`;
  });
  scrub.value=index;
  const stamp=time(f.t);
  box.querySelector('output').textContent=stamp;
  scrub.setAttribute('aria-valuetext',stamp+'，跟车优先'+f.baseline.label+'，主动超车'+f.current.label);
 }
 scrub.oninput=()=>draw(+scrub.value);
 const [start,key]=box.querySelectorAll('button');
 start.onclick=()=>draw(0);
 key.onclick=()=>draw(frames.indexOf(focus));
 key.textContent=hit?'接触时刻':returning?'回右时刻':'对照末帧';
 draw(frames.indexOf(focus));
}
