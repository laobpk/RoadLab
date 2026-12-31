import {LENGTH,SECTIONS,sample} from './track.js';
import {atDistance,csv} from './timing.js';
import {groupsOf} from './instruments.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const place=s=>SECTIONS.findLastIndex(section=>section.s<=s);
const km=s=>(s/1000).toFixed(3);
function signed(x,d=1){
 const value=x.toFixed(d);
 return +value===0?(0).toFixed(d):x>0?'+'+value:value;
}
function clock(t){
 const ms=Math.round(t*1000);
 return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
function download(lap,setup){
 const a=document.createElement('a');
 a.download='RoadLab-Nordschleife-'+setup.id+'-'+Math.round(lap.time*1000)+'ms.csv';
 a.href=URL.createObjectURL(new Blob([csv(lap,setup)],{type:'text/csv;charset=utf-8'}));
 a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function terrain(){
 const count=Math.ceil(LENGTH/7);
 const route=Array.from({length:count+1},(_,i)=>{
  const s=LENGTH*i/count;
  const {x,y,z,grade}=sample(s);
  return {s,x,y,z,grade};
 });
 const range=k=>{
  const values=route.map(r=>r[k]);
  return [Math.min(...values),Math.max(...values)];
 };
 const [x0,x1]=range('x'),[z0,z1]=range('z');
 const scale=Math.min(312/(x1-x0),210/(z1-z0));
 function xy(p){return [180+scale*(p.x-(x0+x1)/2),121+scale*(p.z-(z0+z1)/2)]}
 const path=route.map(p=>xy(p).map(x=>x.toFixed(2)).join(',')).join(' ');
 return {route,xy,path,height:range('y'),slope:range('grade')};
}
function path(rows,get,start,end,lo,hi){
 const coords=[];
 for(const r of rows){
  if(r.s<start||r.s>end)continue;
  const x=(r.s-start)/(end-start)*1000,y=100-100*(clamp(get(r),lo,hi)-lo)/(hi-lo);
  coords.push(x.toFixed(2)+' '+y.toFixed(2));
 }
 return 'M'+coords.join('L');
}

const channels=[
 {name:'车速',unit:'km/h',get:p=>p.speed*3.6,range:[0,240],color:'#ff5942'},
 {name:'油门',unit:'%',get:p=>100*p.throttle,range:[0,100],color:'#73e495'},
 {name:'制动',unit:'%',get:p=>100*p.brake,range:[0,100],color:'#ff8355'},
 {name:'转向',unit:'%',get:p=>100*p.steer,range:[-100,100],color:'#c5b1ff',signed:true}
];

function graph({name,unit,get,range:[lo,hi],color},i,rows,reference,start,end,speedLine){
 const line=path(rows,get,start,end,lo,hi);
 const base=100-100*(clamp(0,lo,hi)-lo)/(hi-lo);
 return `<div class="ra-channel" style="--line:${color}">
  <div class="ra-read"><span>${name}</span><b data-val="${i}"></b><small>${unit}</small>
   ${reference?`<em data-ref="${i}"></em>`:''}</div>
  <div class="ra-chart">
   <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient x1="0" y1="0" x2="0" y2="1" id="ra-fill${i}">
      <stop stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity=".035"/>
    </linearGradient></defs>
    <path d="M250 0V100M500 0V100M750 0V100M0 50H1000" stroke="#3c4149" fill="none"/>
    <path d="${line}L1000 ${base}H0Z" fill="url(#ra-fill${i})"/>
    ${speedLine?`<path d="${speedLine}" stroke="#fff" stroke-width="1.5" stroke-dasharray="2 3" fill="none"/>`:''}
    ${reference?`<path d="${path(reference,get,start,end,lo,hi)}" stroke="#50d6da" stroke-width="1.4" stroke-dasharray="5 4" fill="none"/>`:''}
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
   </svg>
   <i class="ra-cross"><i></i></i>
  </div>
 </div>`;
}
function clipped(lap,start,end){
 const rows=[atDistance(lap,start)];
 for(const r of lap.rows)if(r.s>start&&r.s<end&&r.s>=rows.at(-1).s)rows.push(r);
 rows.push(atDistance(lap,end));
 return rows;
}

// Share one scale across all wheels and both laps for the selected window.
const scaleStep={
 '胎面温度':5,'胎体温度':5,'热态胎压':5,'轮胎磨损':.1,'有效侧偏角':2,'抓地倍率':1,
 '动态外倾角':.5,'动态束角':.02,'减振器速度':.05,'减振器力':100,'防倾杆力':100,
 '轮周速度':5,'纵向滑移率':1,'ABS 减压':5,'制动转矩':100
};
function sharedRange(metrics,step,current,reference,group){
 if(group==='ABS 减压')return [0,100];
 let min=Infinity,max=-Infinity;
 for(const rows of [current,reference])if(rows){
  for(const row of rows)for(const metric of metrics){
   const value=metric.get(row);
   min=Math.min(min,value);max=Math.max(max,value);
  }
 }
 const bound=value=>+(Math.ceil(value/step+.05)*step).toFixed(3);
 if(group==='轮周速度'){
  // Four locked wheels can all show zero while the car is still moving.
  for(const row of current)max=Math.max(max,row.speed*3.6);
  return [min<0?-bound(-min):0,bound(max)];
 }
 if(group==='制动转矩')return [0,bound(max)];
 if(metrics[0].signed){
  const abs=Math.min(metrics[0].range[1],bound(Math.max(Math.abs(min),Math.abs(max))));
  return [-abs,abs];
 }
 const low=metrics[0].range[0]<0?-Infinity:0;
 return [Math.max(low,-bound(-min)),bound(max)];
}

export function showAnalysis(root,hotlap,session=true){
 const available=groupsOf(hotlap.setup);
 const {route,xy,path:mapPath,height,slope}=terrain();
 const live=hotlap.snapshot(),last=hotlap.last,best=hotlap.best;
 const tabs=[
  ['赛道剖面',null],['本圈',live?.distance>0?live:null],['上一圈',last],['个人最佳',best]
 ];
 const [low,high]=height,gradeLimit=Math.max(5,Math.ceil(Math.max(-slope[0],slope[1])*20)*5);
 const profile=[
  {name:'海拔',unit:'m',get:p=>p.y,range:[Math.floor(low/50)*50,Math.ceil(high/50)*50],color:'#ff5942'},
  {name:'坡度',unit:'%',get:p=>p.grade*100,range:[-gradeLimit,gradeLimit],color:'#50d6da',signed:true,d:1}
 ];
 const $=selector=>root.querySelector(selector);
 root.innerHTML=`<div class="ra-wrap">
  <div class="ra-top">
   <h1>遥测分析</h1>
   <div class="ra-tabs" role="group" aria-label="分析对象">${tabs.map(([title,data],i)=>
    `<button data-tab="${i}" ${i&&!data?'disabled':''}>${title}</button>`).join('')}</div>
   <button class="ra-export" disabled>
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
     <path d="M10 1v11M5 8l5 5 5-5M2 12v5h16v-5"/></svg>导出 CSV
   </button>
  </div>
  <div class="ra-main">
   <div class="ra-panel ra-plots">
    <div class="ra-engineering" hidden>
     <select aria-label="工程遥测通道"><option>驾驶输入</option>
      ${Object.keys(available).map(name=>`<option>${name}</option>`).join('')}
     </select>
     <span></span>
    </div>
    <div class="ra-summary"></div>
    <div class="ra-channels"></div>
    <div class="ra-axis"></div>
    <div class="ra-tools">
     <b class="ra-position"></b><span class="ra-time"></span><strong class="ra-delta"></strong>
     <button class="ra-zoom"></button>
    </div>
   </div>
   <div class="ra-panel ra-side">
    <div class="ra-loc"><span>赛道位置</span><b class="ra-sector"></b></div>
    <select class="ra-select" aria-label="跳转到赛段"></select>
    <svg class="ra-map" viewBox="0 0 360 242" aria-label="纽博格林北环，点击赛道定位">
     <path d="M332 32L336 14L340 32L336 29Z" fill="#c1c8d0"/><text x="332" y="46" fill="#c1c8d0" font-size="11">N</text>
     <polyline points="${mapPath}" fill="none" stroke="#69747f" stroke-width="4" stroke-linejoin="round"/>
     <polyline class="ra-trace" fill="none" stroke="#f4f6f8" stroke-width="4" stroke-linejoin="round"/>
     <path class="ra-origin" d="M-4 -4h8v8h-8z" fill="#fff" stroke="#111" stroke-width="1.6"/>
     <g class="ra-marker"><circle r="12" fill="#ff442c" opacity=".28"/><circle r="6" fill="#ff442c" stroke="white" stroke-width="2"/></g>
    </svg>
    <div class="ra-table"></div>
   </div>
  </div>
  <p class="ra-note"></p>
  <div class="ra-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
   · © GeoBasis-DE / LVermGeoRP 2026, <a href="https://www.govdata.de/dl-de/by-2-0" target="_blank" rel="noopener">dl-de/by-2-0</a>,
   <a href="https://www.lvermgeo.rlp.de/" target="_blank" rel="noopener">www.lvermgeo.rlp.de</a> [Daten bearbeitet]</div>
 </div>`;
 const map=$('.ra-map'),select=$('.ra-select'),zoom=$('.ra-zoom'),save=$('.ra-export');
 const buttons=[...root.querySelectorAll('[data-tab]')];
 const transform=p=>'translate('+xy(p).join(' ')+')';
 $('.ra-origin').setAttribute('transform',transform(route[0]));
 let lap,ref,metrics,limit,pos,focus=false,start,end;
 const engineering=$('.ra-engineering'), group=$('.ra-engineering select');
 function chooseChannels(current,previous){
  engineering.hidden=!lap?.rows[0]?.lab;
  metrics=lap?(engineering.hidden?channels:available[group.value]??channels):profile;
  if(engineering.hidden)return;
  const note=$('.ra-engineering span');
  note.textContent=({
   '过弯响应':'利用率取左右轮较高值，包含制动和驱动。横向向右为正，侧倾向左为正。',
   'ESP 干预':'正横摆向右。单轮制动取最大干预请求，不含脚刹。'+
    (hotlap.setup.wheels?'减扭包含前轮打滑时的牵引控制。':'目标为控制器参考。'),
   '轮胎侧偏角':'车轮指向与实际行进方向之差，向右为正。',
   '车轮转角':'包含阿克曼和单轮束角，向右为正。',
   '垂向轮荷':'轮胎受到的地面支持力，离地时为零。',
   '悬架行程':'相对静态平衡位置，压缩为正。',
   '进气与动力':'增压为表压，动力倍率相对同转速、同负荷下的基准稳态。',
   '胎面温度':'轮胎接地表层的估算温度。转弯滑移和制动会使胎面升温。',
   '胎体温度':'轮胎内部的估算温度，变化比胎面慢，影响热态胎压。',
   '热态胎压':'各轮相对当地大气压的实时表压。设置中填写的是冷胎表压。',
   '轮胎磨损':'从发车起累计的磨损百分比，0% 为新胎，100% 为完全磨损。',
   '有效侧偏角':'考虑轮胎松弛后的等效角度，可与同一里程的轮胎侧偏角对照。向右为正。',
   '抓地倍率':'温度、胎压和磨损共同作用下的峰值倍率。100% 为标称值，未计入轮荷和外倾。',
   '动态外倾角':'相对路面，轮顶向外为正。包含静态外倾、悬架行程和车身侧倾。',
   '动态束角':'各轮前端向内为正。包含静态束角与悬架行程引起的变化，不含转向。',
   '减振器速度':'轮端相对车身的运动速度，压缩为正，回弹为负。',
   '减振器力':'减振器作用在车身上的轮端等效力，压缩为正，回弹为负。',
   '防倾杆力':'防倾杆作用在车身上的轮端等效力，向上为正，同轴左右等大反向。',
   '轮周速度':'白色点线代表车速。直线刹车时，车还在走而轮速降到零，说明车轮抱死了。',
   '纵向滑移率':'向前直行时，正值表示车轮转得偏快，负值表示偏慢。重刹时接近 −100% 表示快抱死了。',
   'ABS 减压':hotlap.setup.abs?'为避免抱死，ABS 会单独松开某个轮子的刹车。数值越大，松得越多。每秒采样 10 次，可能漏掉瞬间变化。':'本圈关闭了 ABS。即使车轮抱死，也不会自动减压。',
   '制动转矩':'刹车施加在轮子上的实际转矩。脚刹不动时，可对照 ABS 减压，看哪个轮子的刹车被松开了。'
  })[group.value]??'转向向右为正。导出包含全部工程通道和发车参数。';
  const step=scaleStep[group.value];
  if(step){
   const range=sharedRange(metrics,step,current,previous,group.value);
   metrics=metrics.map(m=>({...m,range}));
   note.textContent+='　四轮共用纵轴 '+range.join(' 至 ')+' '+metrics[0].unit;
  }
 }
 group.onchange=plots;
 const cuts=[0,...hotlap.sectors,LENGTH];
 function move(s){
  pos=clamp(s,start,end);
  const p=sample(pos),r=lap?atDistance(lap,pos):p,previous=atDistance(ref,pos);
  const sector=1+hotlap.sectors.filter(d=>d<=pos).length;
  select.value=String(place(pos));
  $('.ra-sector').textContent='S'+sector;
  $('.ra-marker').setAttribute('transform',transform(p));
  $('.ra-position').textContent=km(pos)+' km';
  const speedView=group.value==='轮周速度'||group.value==='纵向滑移率';
  $('.ra-time').textContent=lap?clock(r.t)+'  ·  '+(speedView?'车速 '+(r.speed*3.6).toFixed(1)+' km/h':
   r.gear+' 挡  ·  '+Math.round(r.rpm)+' rpm'):'';
  if(previous){
   const delta=r.t-previous.t;
   $('.ra-delta').textContent='Δ '+signed(delta,3)+' s';
   $('.ra-delta').style.color=delta<=0?'#73e495':'#ff725f';
  }
  const slider=$('.ra-range');
  slider.value=pos;
  slider.setAttribute('aria-valuetext',select.selectedOptions[0]?.text+' '+km(pos)+' km');
  $('.ra-channels').style.setProperty('--cursor',100*(pos-start)/(end-start)+'%');
  metrics.forEach(({get,d=0,signed:sign,range:[lo,hi]},i)=>{
   const format=x=>sign?signed(get(x),d):get(x).toFixed(d);
   const value=$('[data-val="'+i+'"]');
   value.textContent=format(r);
   if(previous)$('[data-ref="'+i+'"]').textContent=format(previous);
   value.closest('.ra-channel').querySelector('.ra-cross i').style.top=clamp(100-100*(get(r)-lo)/(hi-lo),0,100)+'%';
  });
 }
 function plots(){
  const index=place(pos);
  start=focus?SECTIONS[index].s:0;
  end=focus?Math.min(SECTIONS[index+1]?.s??LENGTH,limit):limit;
  if(end<=start){focus=false;start=0;end=limit}
  zoom.textContent=focus?'查看全程':'放大当前路段';
  const current=lap?clipped(lap,start,end):[{...sample(start),s:start},...route.filter(p=>p.s>start&&p.s<end),{...sample(end),s:end}];
  const previous=ref?clipped(ref,start,end):null;
  chooseChannels(current,previous);
  const speedLine=lap&&!engineering.hidden&&group.value==='轮周速度'?
   path(current,r=>r.speed*3.6,start,end,...metrics[0].range):null;
  $('.ra-channels').innerHTML=metrics.map((m,i)=>graph(m,i,current,previous,start,end,speedLine)).join('')+
    `<input class="ra-range" type="range" min="${start}" max="${end}" step="any" aria-label="查看里程点">`;
  const slider=$('.ra-range');
  slider.oninput=()=>move(+slider.value);
  slider.onpointermove=e=>{
   if(e.pointerType==='mouse'){
    const box=slider.getBoundingClientRect();
    move(start+(end-start)*(e.clientX-box.left)/box.width);
   }
  };
  slider.onkeydown=e=>{
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();
    move(pos+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?50:1));
   }
  };
  $('.ra-axis').innerHTML=[0,1,2,3,4].map(i=>`<span>${(start+(end-start)*i/4).toFixed(0)} m</span>`).join('');
  const points=[sample(start),...route.filter(p=>p.s>start&&p.s<end),sample(end)];
  $('.ra-trace').setAttribute('points',points.map(p=>xy(p).join(',')).join(' '));
  move(pos);
 }
 function jump(s){pos=clamp(s,0,limit);if(focus)plots();else move(pos)}
 function show(i){
  lap=tabs[i][1];ref=lap?.reference??null;
  limit=lap?lap.rows.reduce((n,r)=>Math.max(n,r.s),0):LENGTH;
  pos=i===1?limit:0;focus=false;
  select.replaceChildren(...SECTIONS.map((p,n)=>new Option(p.name,n)));
  for(const option of select.options)option.disabled=SECTIONS[+option.value].s>limit;
  buttons.forEach((button,n)=>button.setAttribute('aria-pressed',i===n));
  save.disabled=!lap;
  $('.ra-delta').textContent='';
  $('.ra-plots').classList.toggle('ra-profile',!lap);
  $('.ra-summary').innerHTML=lap?
   `<strong>${clock(lap.time)}</strong><span class="ra-state"></span>${ref?'<em>对照 · 出发前最佳</em>':''}`:
   '<strong>Nordschleife</strong><span>纽博格林北环</span><em>'+km(LENGTH)+' km</em>';
  if(lap)$('.ra-state').textContent=lap.invalid?'无效圈 · '+lap.invalid:i===1?(session?'进行中':'未完成'):lap.pb?'个人最佳':'有效圈';
  const table=$('.ra-table');
  if(lap){
   table.innerHTML='<div><span>计时区间</span><span>用时</span><span>与最佳差值</span></div>'+
    cuts.slice(1).map((_,k)=>{
     const t=lap.splits[k],pb=ref?.splits[k],delta=t-pb;
     return `<div><span>S${k+1}</span><b>${t?clock(t):'—'}</b><b style="color:${!Number.isFinite(delta)?'#a8b0bb':delta>0?'#ff725f':'#73e495'}">${Number.isFinite(delta)?signed(delta,3)+' s':'—'}</b></div>`;
    }).join('');
  }else{
   table.innerHTML=[['最低海拔',Math.round(low)+' m'],['最高海拔',Math.round(high)+' m'],
    ['最大上坡',signed(100*slope[1])+' %'],['最大下坡',signed(100*slope[0])+' %']].map(
     ([label,value])=>'<div><span>'+label+'</span><b>'+value+'</b></div>').join('');
  }
  $('.ra-note').textContent=hotlap.setup.label+'　'+(lap?
    '移动光标或点击赛道查看同一里程的数据。转向负值为左，正值为右。'+(ref?'青色虚线为出发前最佳圈，负时间差表示领先。':'')+
    (!hotlap.stored&&best?' 本次最佳圈仅保存在内存中，请及时导出。':''):
    '移动光标或点击赛道查看海拔与坡度。通过起点后，可在这里查看车速、油门、制动和转向。');
  plots();
 }
 select.onchange=()=>jump(SECTIONS[+select.value].s);
 zoom.onclick=()=>{focus=!focus;plots()};
 save.onclick=()=>download(lap,hotlap.setup);
 map.onclick=e=>{
  const click=new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse());
  let best=Infinity,target=0;
  for(const r of route){
   if(r.s>limit)break;
   const [x,y]=xy(r),d=(x-click.x)**2+(y-click.y)**2;
   if(d<best){best=d;target=r.s}
  }
  jump(target);
 };
 buttons.forEach((button,i)=>button.onclick=()=>show(i));
 show(last&&(!live||live.time<15)?2:tabs[1][1]?1:best?3:0);
}
