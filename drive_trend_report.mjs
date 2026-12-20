// Save trendReport(cases, baseUrl) as UTF-8. The viewer only needs a local
// RoadLab server if someone chooses to re-run the selected case.
export function trendReport(cases,baseUrl){
 const json=JSON.stringify([cases,baseUrl]).replaceAll('<','\\u003c');
 return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>后车突然加速 · RoadLab 高速超车对照</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--muted:#a5b9ca;--faint:#7891a7;--line:#2b4051;--mint:#79f3d4;--warn:#ffcb80;--red:#ff9994}
body{margin:0;color:#eaf4fb;background:radial-gradient(ellipse at 20% 0,#18324566,transparent 65%),#08131e;font:14px/1.5 "Segoe UI","Microsoft YaHei UI",sans-serif;font-variant-numeric:tabular-nums;min-height:100vh}
button,a{font:inherit;color:inherit;cursor:pointer;text-decoration:none}
button{padding:0;border:0;background:none}
button:focus-visible,a:focus-visible{outline:2px solid white;outline-offset:2px}
main{width:min(1220px,94vw);margin:auto;padding:20px 0 16px}
header,.row,.tabs,.brand,.key,.stats,.bar,.caption,.tags{display:flex;align-items:center}
header,.row,.caption,.tags{justify-content:space-between;gap:10px}
header{color:var(--muted);font-size:13px}
.brand{gap:9px;font-weight:750;font-size:20px;letter-spacing:-.6px;color:white}
.brand span{margin-left:9px;padding-left:17px;border-left:1px solid var(--line);letter-spacing:0;color:var(--muted);font-size:14px;font-weight:500}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(24px,2.4vw,34px);letter-spacing:.25px;line-height:1.25;margin:19px 0}
h2{font-size:18px}
h3{font-size:14px;font-weight:500;color:var(--muted)}
.stats,article,aside{background:#101f2ee8;border:1px solid var(--line);border-radius:16px}
.stats{padding:17px 0;margin-bottom:17px}
.stats>div{padding:0 22px;flex:1}
.stats>div+div{border-left:1px solid var(--line)}
.stats .cost{flex:1.36}
.stats .distribution{flex:1.6}
.stats b{font-weight:660;font-size:30px;line-height:1.25}
.stats small{font-size:14px;color:var(--muted);font-weight:400}
.numbers{display:flex;align-items:baseline;gap:16px;white-space:nowrap;margin-top:3px}
.numbers i{font-size:23px;color:var(--faint);font-style:normal}
.mint{color:var(--mint)}.red{color:var(--red)}.amber{color:var(--warn)}
#slow{color:var(--warn);text-decoration:underline;text-decoration-color:#ffcb8066;text-underline-offset:5px}
#slow:hover{text-decoration-color:currentColor}
.bar{gap:3px;margin:10px 0 6px;height:9px;overflow:hidden;border-radius:4px}
.bar i{height:100%}
.sameBg{background:#8397a5}.briefBg{background:#84b8f8}.delayBg{background:#ffb359}
.gainBg{background:#2faba6}.quickBg{background:#79f3d4}
.caption{font-size:12px;color:var(--muted);flex-wrap:wrap;gap:2px 8px}
.caption span{white-space:nowrap}
.caption b{font-size:13px;color:white}
.caption i{display:inline-block;margin-right:5px;width:7px;height:7px;border-radius:2px}
.content{display:grid;grid-template-columns:minmax(0,2fr) minmax(310px,1fr);gap:17px}
article,aside{padding:19px 22px}
.tabs{background:#081421;padding:3px;gap:2px;border-radius:10px}
.tabs button{font-size:13px;color:var(--muted);padding:5px 14px;border-radius:7px}
.tabs [aria-pressed=true]{background:#2e4d5d;color:#fff}
.tags{margin:12px 0 7px;color:var(--muted);font-size:12px}
#grid{display:grid;grid-template-columns:30px repeat(var(--cols),minmax(0,1fr));gap:5px}
#grid span{display:grid;place-items:center;color:#b3c5d5;font-size:12px}
#grid span.marked{color:white;font-weight:700}
.cell,.key b{display:grid;place-items:center;font-size:16px;border-radius:5px;font-weight:650}
.cell{height:clamp(29px,4.6vh,42px);position:relative;line-height:1}
.cell:hover{filter:brightness(1.35)}
.cell[aria-pressed=true]{outline:2px solid #fff;outline-offset:1px;z-index:1;box-shadow:0 0 0 3px #06131f}
.cell:focus-visible{outline-color:#a2f6ff}
.hit{background:#873d4b;color:#ffd2ce}
.alert{background:#ff7e7e;color:#1c1025}
.same{background:#314356;color:#d3e3f7}
.brief{background:#235889;color:#c8e7ff}
.gain{background:#165555;color:#80e5d3}
.quick{background:#58cdb2;color:#063438}
.delay{background:#ab622c;color:#fff0b9}
.other{background:#475765;color:#ddd}
.key{font-size:12px;gap:6px 16px;flex-wrap:wrap;color:var(--muted);margin-top:14px}
.key span{display:flex;gap:6px;align-items:center}
.key b{width:20px;height:20px;font-size:13px}
aside{background:linear-gradient(145deg,#193143,#101f2e 62%);display:flex;flex-direction:column}
#road{color:var(--mint);font-size:13px}
#conditions{font-size:23px;font-weight:600;margin:12px 0 15px}
#conditions span{font-size:13px;font-weight:400;color:var(--muted)}
.outcome{padding:12px 0;border-top:1px solid #385064}
.outcome small{display:block;color:var(--muted);margin-top:1px;font-size:12px}
.outcome small b{color:#eef6ff;font-weight:600}
.outcome strong{font-size:19px;white-space:nowrap}
#remark{color:#c2d4e0;background:#07182680;border-radius:10px;padding:10px 12px;font-size:13px;margin:6px 0 15px}
#run{display:flex;justify-content:space-between;background:var(--mint);color:#0c292c;font-weight:700;padding:11px 16px;border-radius:10px;margin-top:auto}
#run:hover{background:#a3fae5}
footer{color:var(--muted);font-size:12px;margin-top:15px;line-height:1.8}
footer b{color:#d5e1ec;margin-right:8px}
@media(max-width:1080px){
 .stats>div{padding:0 14px}.numbers{gap:9px}.stats b{font-size:24px}.caption b{font-size:13px}.stats small{font-size:12px}
 article,aside{padding:15px}.content{gap:12px}.key{gap:6px 10px}#grid{gap:4px}
}
@media(max-width:880px){
 main{width:95vw;padding:14px 0}.content{grid-template-columns:100%}
 .stats{flex-wrap:wrap;gap:13px 0}.stats .distribution{flex:none;width:100%;border:none}
 .distribution h3{font-size:13px}#conditions{margin:4px 0 7px}
 .cell{height:34px}
}
@media(max-width:560px){
 .brand{font-size:17px}.brand span{display:none}header{font-size:12px}h1{margin:14px 0;font-size:21px}
 .stats{padding:10px 0;gap:8px 0;margin-bottom:11px}
 .stats>div{padding:0 9px}.stats b{font-size:21px}.stats small{font-size:11px}
 .stats h3{font-size:12px}.numbers{gap:4px}.numbers i{font-size:14px}.stats .cost{flex:1.22}
 .numbers small{display:block}.caption,.caption b{font-size:11px}.bar{margin:5px 0}
 article{padding:11px 8px}h2{font-size:16px}.tabs button{padding:4px 11px}
 #grid{gap:3px;grid-template-columns:22px repeat(var(--cols),minmax(0,1fr))}
 #grid span{font-size:10px}.cell{height:30px;font-size:14px;border-radius:4px}
 .cell[aria-pressed=true]{outline-offset:0}.key{display:grid;grid-template-columns:1fr 1fr;margin-top:10px;font-size:11px}
 .tags{font-size:11px}.outcome{padding:9px 0}#conditions{font-size:20px}
}
</style>
</head>
<body><main>
<header><div class="brand"><svg width="25" height="24" viewBox="0 0 25 24" aria-hidden="true"><path fill="#79f3d4" d="M9 1h2L6 23H0zm5 0h2l9 22h-6zM12 2h1v5h-1zm0 8h1v5h-1zm0 8h1v5h-1z"/></svg>RoadLab<span>高速超车对照</span></div><div id="total"></div></header>
<h1>左后车加速时，主动超车能节省多少时间？</h1>
<section class="stats" aria-label="干湿地总体结果">
 <div><h3>回右制动　跟车优先 → 主动超车</h3><div class="numbers" id="brakes"></div></div>
 <div class="cost"><h3 id="pairs"></h3><div class="numbers"><b id="avg"></b><small>平均</small><button id="slow" title="查看节省时间最多的工况"></button></div></div>
 <div class="distribution"><h3>主动超车用时变化</h3><div class="bar" id="bar"></div><div class="caption" id="counts"></div></div>
</section>
<div class="content">
 <article>
  <div class="row"><h2>选择工况</h2><div class="tabs"><button id="dry">干地</button><button id="wet">湿地</button></div></div>
  <div class="tags"><span>后车加速度 ↑　m/s²</span><span>左后车初始距离 →　m</span></div>
  <div id="grid" role="group" aria-label="工况热图"></div>
  <div class="key" id="key"></div>
 </article>
 <aside aria-live="polite">
  <div class="row"><h2>同场对照</h2><span id="road"></span></div>
  <div id="conditions"></div>
  <div class="outcome row"><div>跟车优先 · 1.15<small>回右制动峰值 <b id="oldPeak"></b></small></div><strong id="old"></strong></div>
  <div class="outcome row"><div>主动超车 · 1.17<small>回右制动峰值 <b id="currentPeak"></b></small></div><strong id="current"></strong></div>
  <p id="remark"></p>
  <a id="run" target="_blank" rel="noopener noreferrer">在本机 RoadLab 重跑<span>↗</span></a>
 </aside>
</div>
<footer><b>仿真条件</b>左后车初速约 97 km/h，从第 1.4 秒起按所选加速度提速，最高约 144 km/h。每组分别运行至完成超车、发生接触或达到 45 秒。<br>
<b>统计口径</b>回右制动统计从打右灯到完成变道期间制动峰值超过 1% 的场次，分母为有回右记录的场次。用时仅比较双方都无接触完成的工况。<br>
<b>模拟接触</b><span id="contacts"></span>。样本按参数组合选取，接触占比不能代表真实道路风险。重跑需本机服务在线。</footer>
</main><script>(${viewer.toString()})(...${json})</script></body>
</html>`;
}

// This function is embedded in the report. Keep it independent of the host API.
function viewer(cases,baseUrl){
 const $=id=>document.getElementById(id);
 const hit=(rows,key)=>rows.filter(c=>c[key].contact).length;
 const paired=c=>[c.old,c.current].every(p=>p.completed&&!p.contact);
 const delta=c=>c.old.time-c.current.time;
 const pairs=cases.filter(paired),max=pairs.reduce((m,c)=>!m||delta(c)>delta(m)?c:m,null);
 const mean=pairs.reduce((s,c)=>s+delta(c),0)/pairs.length;
 const spaces=[...new Set(cases.map(c=>c.space))].sort((a,b)=>a-b);
 const accels=[...new Set(cases.map(c=>c.accel))].sort((a,b)=>b-a);
 const difference=s=>s===0?'用时相同':(s>0?'节省 ':'多用 ')+Math.abs(s).toFixed(2)+' s';
 const peak=v=>!Number.isFinite(v)?'—':v===0?'0%':v<.001?'<0.1%':(v*100).toFixed(1)+'%';
 function braking(key,colour){
  const runs=cases.map(c=>c[key].returnBrake).filter(Number.isFinite);
  const count=runs.filter(b=>b>.01).length;
  return runs.length?`<b id="${key}Brakes" class="${colour}">${count}<small> / ${runs.length}</small></b>`:'<b>—</b>';
 }
 $('total').textContent=cases.length+' 组模拟　/　干地 + 湿地';
 $('brakes').innerHTML=braking('old','amber')+'<i>→</i>'+braking('current','mint');
 $('contacts').textContent=`跟车优先 ${hit(cases,'old')} 组，主动超车 ${hit(cases,'current')} 组`;
 $('pairs').textContent='主动超车节省时间 · '+pairs.length+' 组配对';
 $('avg').textContent=max?mean.toFixed(2)+' s':'—';
 $('slow').hidden=!max||delta(max)<=0;
 if(!$('slow').hidden)$('slow').innerHTML=`<b>${delta(max).toFixed(2)} s</b> <small>最大 ↗</small>`;
 const category=c=>c.current.contact?'alert':c.old.contact?'hit':!paired(c)?'other':
  delta(c)<0?'delay':delta(c)===0?'same':delta(c)<.1?'brief':delta(c)<5?'gain':'quick';
 const keys={
  quick:['»','省 ≥ 5 s'],gain:['›','省 0.1 至不足 5 s'],brief:['≈','省 < 0.1 s'],
  same:['=','用时相同'],delay:['+','耗时增加'],hit:['×','仅跟车优先接触'],
  alert:['!','主动超车接触'],other:['—','未完成']
 };
 for(const [key,[symbol,label]] of Object.entries(keys)){
  const rows=cases.filter(c=>category(c)===key),n=rows.length;
  if(!n)continue;
  $('key').insertAdjacentHTML('beforeend',`<span><b class="${key}">${symbol}</b>${label}</span>`);
  if(!paired(rows[0]))continue;
  $('bar').insertAdjacentHTML('beforeend',`<i class="${key}Bg" style="flex:${n}"></i>`);
  const times=rows.map(c=>Math.abs(delta(c))),lo=Math.min(...times).toFixed(2),hi=Math.max(...times).toFixed(2);
  const text=key==='same'?label:(key==='delay'?'多 ':'省 ')+(lo===hi?lo:lo+'–'+hi)+' s';
  $('counts').insertAdjacentHTML('beforeend',`<span><i class="${key}Bg"></i>${text} <b>${n}</b></span>`);
 }
 const grid=$('grid');
 grid.style.setProperty('--cols',spaces.length);
 const axes=new Map(),buttons=new Map();
 function header(name,text){
  const span=document.createElement('span');
  span.textContent=text;axes.set(name,span);grid.append(span);
 }
 header('','');
 for(const s of spaces)header('s'+s,s);
 for(const a of accels){
  header('a'+a,a.toFixed(1));
  for(const s of spaces){
   const button=document.createElement('button');
   buttons.set(s+'_'+a,button);grid.append(button);
  }
 }
 let selected;
 function choose(c){
  selected=c;
  $('dry').setAttribute('aria-pressed',!c.wet);
  $('wet').setAttribute('aria-pressed',c.wet);
  const subset=cases.filter(r=>r.wet===c.wet);
  for(const [name,span] of axes)span.classList.toggle('marked',name==='s'+c.space||name==='a'+c.accel);
  const missing=new Set(buttons.values());
  for(const r of subset){
   const button=buttons.get(r.space+'_'+r.accel),kind=category(r);
   missing.delete(button);
   button.className='cell '+kind;
   button.disabled=false;button.textContent=keys[kind][0];
   button.title=r.space+' m · '+r.accel+' m/s² · '+(paired(r)?difference(delta(r)):keys[kind][1]);
   button.setAttribute('aria-label',button.title);
   button.setAttribute('aria-pressed',r===c);
   button.onclick=()=>choose(r);
  }
  for(const button of missing){
   button.disabled=true;button.className='cell other';button.textContent='—';
   button.setAttribute('aria-pressed',false);button.setAttribute('aria-label','无记录');button.title='';
  }
  $('road').textContent=c.wet?'湿地':'干地';
  $('conditions').innerHTML=`${c.space} <span>m　/　</span>${c.accel.toFixed(1)} <span>m/s²</span>`;
  for(const v of ['old','current']){
   const p=c[v];
   $(v).className=p.contact?'red':p.completed?'mint':'amber';
   $(v).textContent=p.time.toFixed(2)+' s '+(p.contact?'接触':p.completed?'完成':'未完成');
   $(v+'Peak').textContent=peak(p.returnBrake);
  }
  $('remark').textContent=paired(c)?delta(c)===0?'两组均完成超车，用时相同。':
   '两组均完成超车，主动超车'+difference(delta(c))+'。':
   '至少一组发生接触或未能完成超车，本工况不计入用时统计。';
  $('run').href=baseUrl+'?v=117&reaction=far&space='+c.space+'&accel='+c.accel+'&wet='+(c.wet?1:0)+'#passing';
 }
 for(const wet of [false,true]){
  const button=$(wet?'wet':'dry'),rows=cases.filter(c=>c.wet===wet);
  button.disabled=!rows.length;
  button.onclick=()=>choose(rows.find(c=>c.space===selected.space&&c.accel===selected.accel)||rows[0]);
 }
 $('slow').onclick=()=>choose(max);
 choose(cases.find(c=>!c.wet&&c.space===100&&c.accel===3.5)||cases[0]);
}
