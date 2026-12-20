// Both runs use the same road coordinates and the same blue/yellow cars.
// Playback stops at first contact, before the collision speed clamp matters.
export function renderComparison(box,result){
 const frames=result.comparison?.frames;
 box.hidden=!frames?.length;box.replaceChildren();
 if(box.hidden)return;
 const last=frames.at(-1);
 const withdrawal=key=>frames.find((p,i)=>i&&(
  p[key].phase==='waiting'&&frames[i-1][key].phase==='signalLeft'||
  p[key].phase==='cancel'&&frames[i-1][key].phase==='left'));
 const now=withdrawal('current'),old=withdrawal('baseline');
 const hit=last.baseline.contact||last.current.contact;
 const focus=hit?last:now||frames.find(p=>p.current.phase==='left')||last;
 const time=t=>t.toFixed(2)+' s';
 const extra=result.success&&result.comparison.at!=null?result.at-result.comparison.at:0;
 const title=hit?(last.baseline.contact?'即时判断组发生接触':'趋势预判组发生接触'):
  extra>.1?'两组均完成 · 预判组多用 '+time(extra):
  now&&old&&now.t<old.t?'提前 '+time(old.t-now.t)+' 取消':
  now&&!old?'趋势预判组先取消':frames.every(f=>f.current.phase===f.baseline.phase)?
  '两组决策一致':'两组并线时机不同';
 box.innerHTML=`<div class="ot-replay-title"><b>同场对照</b><span></span><output></output></div>
  <div class="ot-pair">
   <div><b>即时判断</b><small></small></div>
   <div><b>趋势预判</b><small></small></div>
   <svg viewBox="0 0 460 118" role="img" aria-label="两组自车相对位置，橙色自车，蓝色后车，黄色慢车，前进方向向右"></svg>
  </div>
  <div class="ot-replay-controls"><button type="button">起点</button>
   <input type="range" min="0" step="1" aria-label="同步回看两套决策">
   <button type="button">关键帧</button></div>`;
 const summary=box.querySelector('span'),scrub=box.querySelector('input');
 const svg=box.querySelector('svg'),labels=box.querySelectorAll('small');
 summary.textContent=title;
 summary.classList.toggle('ot-contact',hit);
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
  svg.innerHTML=[f.baseline,f.current].map((ego,i)=>{
   labels[i].textContent=ego.contact?'发生接触':ego.label;
   labels[i].classList.toggle('ot-contact',ego.contact);
   const y=16+(ego.r-2.45)*24/3.65;
   return `<g transform="translate(0 ${62*i})">
    <rect width="460" height="56" rx="7" fill="#24394b"/>
    <path d="M0 28h460" stroke="#8297a9" stroke-dasharray="12 9"/>
    <path d="M8 12l5 4-5 4m0 16 5 4-5 4" stroke="#9daebb" stroke-width="2" fill="none"/>
    ${car(f.blue,16,'#56b2ff')}${car(f.yellow,40,'#ffd568')}${car(ego.s,y,'#ff8a42',ego.signal)}
    ${ego.contact?`<circle cx="${x(ego.s)}" cy="${y}" r="14" stroke="#ff856d" stroke-width="2" fill="#ff826424"/>`:''}</g>`;
  }).join('');
  scrub.value=index;
  const stamp=time(f.t);
  box.querySelector('output').textContent=stamp;
  scrub.setAttribute('aria-valuetext',stamp+'，即时判断'+labels[0].textContent+'，趋势预判'+labels[1].textContent);
 }
 scrub.oninput=()=>draw(+scrub.value);
 const [start,key]=box.querySelectorAll('button');
 start.onclick=()=>draw(0);
 key.onclick=()=>draw(frames.indexOf(focus));
 key.textContent=hit?'接触时刻':now?'取消时刻':'左移时刻';
 draw(frames.indexOf(focus));
}
