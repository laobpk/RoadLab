import {district} from './district.js';
const $=id=>document.getElementById(id),render=district($('district'));
const names={all:'全部场景',ped:'行人横穿',bike:'电动车过街',red:'路口红灯',door:'路侧开门',cut:'急切入',merge:'匝道汇入',work:'施工改道'};
const tags={all:'全部对照',ok:'两组通过',fixed:'仅 A 失败',both:'两组失败',regression:'仅 B 失败'};
const colors={all:'#eaf2fe',ok:'#8abaff',fixed:'#65ebc1',both:'#ffb476',regression:'#ff8582'};
const verdict=k=>({contact:'接触',red:'闯红灯',edge:'越界'}[k]||'通过');
const stages={
 drop:['首次缺帧','10 Hz 模拟传感器的首次丢帧。缺帧期间仍保留上一条已交付观测。'],
 risk:['进入预警范围','按当前真值速度外推冲突区域和制动余量。仅供离线诊断。'],
 observation:['观测未反映风险','已进入预警范围，观测缺失、超过 500 ms 或按观测未能判断同一风险。'],
 decision:['决策未响应','观测已显示风险，仍未请求绕行或至少 0.5 m/s² 的减速。'],
 intent:['首次应对指令','首次请求绕行或至少 1 m/s² 的减速。可能早于参考预警。'],
 actuation:['执行仍在等待','风险存在且已有应对指令，执行队列或加速度变化率限制使车身尚未充分响应。'],
 motion:['车身响应','实测仿真减速度达到 1 m/s² 或绝对曲率超过 0.005 m⁻¹。'],
 failure:['首次失败','该策略在首次车身接触、红灯越线或越界时结束。']
};
const fmt=n=>n.toLocaleString('en-US'),seconds=i=>(i/50).toFixed(2)+' s';
const element=(name,txt,cls='')=>{const e=document.createElement(name);e.textContent=txt;e.className=cls;return e};
let batch,id,filter='all',filtered=[],page=0,choice,data,side='a',frame=0,view='chase',playing=false,
 revision=0,version=0,watch=null,handle,session;
const per=32;
async function api(path,params){
 const r=await fetch('/city/'+path,params?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)}:{});
 if(!r.ok)throw Error(r.status===400?await r.json():'本机服务异常 '+r.status);
 return r.json();
}
function fail(e){$('alert').hidden=false;$('alert').textContent=e.message||String(e)}
function url(el,text,type){
 if(el.href.startsWith('blob:'))URL.revokeObjectURL(el.href);
 el.href=URL.createObjectURL(new Blob([text],{type}));
}
for(const [id,name] of Object.entries(names))for(const sel of ['kind','suite'])$(sel).add(new Option(name,id));
function cards(){
 $('summary').replaceChildren();
 for(const [key,label] of Object.entries(tags)){
  const n=key==='all'?batch.done:batch.counts[key]||0;
  const b=element('button','',key===filter?'active':'');b.dataset.tag=key;
  b.style.setProperty('--tone',colors[key]);const pct=100*n/Math.max(1,batch.done);
  const stripe=element('i','');stripe.style.width=pct+'%';
  b.append(element('span',label),element('b',fmt(n)),element('small',key==='all'?batch.seconds.toFixed(1)+' s':pct.toFixed(1)+'%'),stripe);
  b.onclick=()=>{filter=key;$('kind').value='all';$('seed').value='';cards();find(true)};
  $('summary').append(b);
 }
}
function find(select=false){
 const kind=$('kind').value,s=$('seed').value.trim();
 filtered=batch.rows.filter(r=>(filter==='all'||r[2]===filter)&&(kind==='all'||r[0]===kind)&&String(r[1]).includes(s));
 page=0;
 if(select&&filtered.length)pick(filtered[0]).catch(fail);
 list();
}
function list(){
 $('cases').replaceChildren();
 $('matches').textContent=fmt(filtered.length)+' 组';
 $('pages').textContent=(filtered.length?page+1:0)+' / '+Math.ceil(filtered.length/per);
 $('back').disabled=!page;$('more').disabled=(page+1)*per>=filtered.length;
 for(const row of filtered.slice(per*page,per*(page+1))){
  const [k,seed,tag]=row;
  const b=element('button','',choice===row?'active':'');
  const status=element('span',tags[tag]);status.style.color=colors[tag];
  b.append(element('b',names[k]),element('small','#'+seed),status,element('small',row[4]!=null||row[8]!=null?seconds(row[4]??row[8]):'9.00 s'));
  b.onclick=()=>pick(row).catch(fail);
  $('cases').append(b);
 }
 if(!filtered.length)$('cases').append(element('p','没有匹配的场景。'));
 $('cases').scrollTop=0;
}
function updateRoute(){
 history.replaceState(null,'','#'+[id,choice[0],choice[1],side].join('/'));
}
async function pick(row,preferred,check=false){
 pause();const rev=++revision;choice=row;
 const scroller=$('cases').scrollTop;list();$('cases').scrollTop=scroller;
 const d=await api('replay',{kind:row[0],seed:row[1],engine:batch.cfg.engine});
 if(rev!==revision)return;
 const got=[d.cfg.kind,d.cfg.seed,d.tag,...['a','b'].flatMap(k=>[d[k].failure,d[k].times.failure??null,d[k].speed,d[k].s])];
 if(JSON.stringify(got)!==JSON.stringify(row))throw Error('本次复算与存档摘要不一致');
 data=d;
 const c=d.cfg;
 $('params').textContent='交付 '+c.delay*20+' ms　执行 '+c.lag*20+' ms　丢帧窗口 '+c.gap*20+' ms';
 $('title').textContent=names[c.kind]+'　#'+c.seed;
 $('version').textContent='BUILD '+d.engine;
 $('save').download='roadlab-'+c.kind+'-'+c.seed+'.json';url($('save'),JSON.stringify(d),'application/json');
 $('rerun').textContent=check?'✓ 摘要一致':'↻ 复现本例';
 const checks=$('checks');checks.replaceChildren();
 const head=element('div','');
 for(const text of ['运行条件','A 反应','B 预测'])head.append(element('span',text));
 checks.append(head);
 for(const [key,title] of Object.entries({base:'当前',capture:'无丢帧',delay:'零交付延迟',lag:'零执行延迟',ideal:'三项清零'})){
  const r=key==='base'?row:d.checks[key],line=element('div','');
  line.append(element('span',title));
  for(const v of [r[3],r[7]])line.append(element('span',verdict(v),v?'bad':'seen'));
  checks.append(line);
 }
 const selected=preferred||((d.a.failure||!d.b.failure)?'a':'b');
 const focus=d[selected].times.failure??d[selected].times.intent??200;
 switchSide(selected,Math.max(0,focus-34));
}
function switchSide(k,index){
 if(!data)return;
 pause();side=k;updateRoute();
 for(const id of ['a','b'])$(id).classList.toggle('on',id===k);
 const d=data[k],times=d.times;
 $('time').max=d.rows.length-1;
 const v=$('verdict');
 v.replaceChildren(element('b',k.toUpperCase()+'　'+(d.failure?seconds(times.failure)+' '+verdict(d.failure):'9 秒内通过'),d.failure?'bad':'seen'),
 element('small','末速 '+(3.6*d.speed).toFixed(1)+' km/h　纵向进度 '+d.s.toFixed(1)+' m'));
 $('events').replaceChildren();
 for(const key of Object.keys(stages).sort((a,b)=>(times[a]??1e4)-(times[b]??1e4))){
  const i=times[key],b=element('button',stages[key][0]);
  b.disabled=i==null;b.title=stages[key][1];b.dataset.tick=i??-1;b.dataset.key=key;
  b.append(element('output',i==null?'—':seconds(i)));
  b.onclick=()=>{pause();paint(i);$('why').textContent=stages[key][1]};
  $('events').append(b);
 }
 paint(index);
}
function chart(rows){
 const el=$('chart'),g=el.getContext('2d'),w=el.clientWidth,h=el.clientHeight;
 if(!w)return;
 el.width=w*2;el.height=h*2;g.scale(2,2);
 const X=i=>34+(w-54)*i/(rows.length-1),Y=y=>10+(2.5-y)*(h-32)/10;
 g.font='11px Consolas';g.fillStyle='#9db1c5';
 const c=data.cfg;
 if(c.gap){g.fillStyle='#d9796238';g.fillRect(X(c.gapStart),3,X(c.gap)-X(0),h-20)}
 for(const v of [0,-3,-6]){g.fillStyle='#334356';g.fillRect(X(0),Y(v),w-54,1);g.fillStyle='#a1b4c8';g.fillText(v,10,Y(v)+4)}
 for(let t=0;t<rows.length;t+=w<550?100:50)g.fillText(t/50+'s',X(t)-5,h-4);
 for(const mode of [0,1]){
  g.beginPath();g.lineWidth=2.1;g.strokeStyle=mode?'#64ebc1':'#ffb476';
  rows.forEach((f,i)=>g.lineTo(X(i),Y(mode?f.ego[5]:f.request)));g.stroke();
 }
 g.fillStyle='#fff';g.fillRect(X(frame),4,1.5,h-20);
}
function paint(n){
 if(!data)return;
 const rows=data[side].rows;
 frame=Math.min(rows.length-1,Math.max(0,Math.round(n)));
 const f=rows[frame];
 render(data.cfg,f,view,$('outlines').checked);
 $('time').value=frame;$('stamp').textContent=seconds(frame)+' / '+seconds(rows.length-1);
 $('action').textContent=f.reason;
 $('velocity').textContent=(f.ego[2]*3.6).toFixed(1);
 $('age').textContent=f.age==null?'尚无观测':'观测年龄 '+f.age*20+' ms';
 const fail=frame===rows.length-1&&data[side].failure;
 $('flag').textContent=fail?'● '+verdict(fail):f.risk?'● 预警范围内':'● 模拟回放';
 $('flag').className=fail?'bad':f.risk?'truth':'seen';
 let current;
 for(const b of $('events').children){
  b.className=!b.disabled&&+b.dataset.tick<=frame?'past':'';
  if(b.className)current=b;
 }
 if(current)current.classList.add('current');
 $('why').textContent=current?stages[current.dataset.key][1]:'点击事件跳到对应时刻。灰色条目表示本次未触发。';
 chart(rows);
}
function pause(){cancelAnimationFrame(handle);playing=false;$('play').textContent='▶ 播放'}
function play(){
 if(!data||playing)return pause();
 if(frame===data[side].rows.length-1)paint(0);
 const at=performance.now(),start=frame,rate=+$('rate').value;
 $('play').textContent='Ⅱ 暂停';playing=true;
 function tick(now){
  const n=start+Math.floor((now-at)*rate/20);
  if(n>frame)paint(n);
  if(frame===data[side].rows.length-1)return pause();
  handle=requestAnimationFrame(tick);
 }
 handle=requestAnimationFrame(tick);
}
async function load(run,route=[]){
 pause();const v=++version;++revision;
 const d=await api(run+'/summary.json');if(version!==v)return;
 batch=d;id=run;$('history').value=id;
 $('range').textContent='种子 '+d.cfg.start+' – '+(d.cfg.start+d.cfg.count-1)+'　·　'+names[d.cfg.kind]+'　·　每类 '+fmt(d.cfg.count)+' 组';
 $('resume').hidden=d.done>=d.total;
 $('empty').hidden=!!d.done;document.querySelector('.workspace').hidden=!d.done;
 if(!d.done)return;
 $('kind').value='all';$('seed').value='';filter='all';
 const lines=d.rows.map(r=>r.join(',')).join('\n');
 $('csv').download='city-'+id+'.csv';
 url($('csv'),'kind,seed,outcome,A_failure,A_tick,A_mps,A_s_m,B_failure,B_tick,B_mps,B_s_m\n'+lines,'text/csv');
 cards();find();
 const chosen=d.rows.find(r=>r[0]===route[0]&&r[1]===+route[1])||d.rows.find(r=>r[2]==='regression')||d.rows.find(r=>r[2]==='fixed')||d.rows[0];
 if(!route.length&&chosen[2]==='regression'){filter='regression';cards();find()}
 page=Math.floor(filtered.indexOf(chosen)/per);
 await pick(chosen,['a','b'].includes(route[2])?route[2]:null);
 const selected=$('cases').querySelector('.active');
 if(selected)$('cases').scrollTop=selected.offsetTop-$('cases').offsetTop;
}
async function refresh(want,route){
 const history=await api('runs');
 $('history').replaceChildren();
 if(!history.length){$('empty').hidden=false;return}
 history.forEach((r,i)=>$('history').add(new Option('#'+(history.length-i)+'　'+names[r.cfg.kind]+' · '+fmt(r.done)+' / '+fmt(r.total),r.id)));
 await load(history.some(h=>h.id===want)?want:history[0].id,route);
}
async function monitor(){
 clearTimeout(watch);
 const s=await api('status'),busy=s.status==='running';
 $('progress').hidden=!busy;$('open').disabled=$('resume').disabled=busy;
 if(busy){
  session=s.id;const p=document.querySelector('progress');p.max=s.total;p.value=s.done;
  $('count').textContent=fmt(s.done)+' / '+fmt(s.total);
  watch=setTimeout(()=>monitor().catch(fail),500);
 }else if(session){
  session=null;
  if(s.status==='error')throw Error(s.error);
  await refresh(s.id);
 }
}
async function launch(cfg){
 $('alert').hidden=true;
 const s=await api('start',cfg);session=s.id;
 $('setup').close();await monitor();
}
function volume(){
 const total=+$('amount').value*($('suite').value==='all'?7:1);
 $('size').textContent='共 '+fmt(total)+' 组对照，'+fmt(total*2)+' 次独立仿真';
}
$('open').onclick=()=>{pause();volume();$('setup').showModal()};
$('suite').onchange=$('amount').oninput=volume;
$('close').onclick=()=>$('setup').close();
document.querySelector('form').onsubmit=e=>{
 e.preventDefault();$('submit').disabled=true;
 launch({kind:$('suite').value,start:+$('start').value,count:+$('amount').value}).catch(e=>{$('setup').close();fail(e)}).finally(()=>$('submit').disabled=false);
};
$('pause').onclick=()=>api('start',{cancel:session}).catch(fail);
$('resume').onclick=()=>launch({resume:id}).catch(fail);
$('history').onchange=()=>load($('history').value).catch(fail);
$('kind').onchange=()=>find(true);
$('seed').oninput=()=>find();
$('seed').onkeydown=e=>{if(e.key==='Enter'&&filtered.length)pick(filtered[0]).catch(fail)};
$('back').onclick=()=>{page--;list()};$('more').onclick=()=>{page++;list()};
for(const k of ['a','b'])$(k).onclick=()=>switchSide(k,frame);
$('time').oninput=e=>{pause();paint(+e.target.value)};
$('prev').onclick=()=>{pause();paint(frame-1)};$('next').onclick=()=>{pause();paint(frame+1)};
$('play').onclick=play;
$('rate').onchange=()=>{if(playing){pause();play()}};
$('outlines').onchange=()=>paint(frame);
$('chart').onpointerdown=e=>{pause();paint((e.offsetX-34)/(e.target.clientWidth-54)*Number($('time').max))};
$('rerun').onclick=()=>pick(choice,side,true).catch(fail);
for(const b of $('view').children)b.onclick=()=>{
 view=b.dataset.view;for(const btn of $('view').children)btn.classList.toggle('on',btn===b);paint(frame);
};
window.addEventListener('resize',()=>paint(frame));
window.addEventListener('hashchange',()=>{
 const [target,...args]=location.hash.slice(1).split('/');
 if(/^[0-9]{19}$/.test(target))refresh(target,args).catch(fail);
});
const [initial,...route]=location.hash.slice(1).split('/');
refresh(initial,route).then(monitor).catch(fail);

