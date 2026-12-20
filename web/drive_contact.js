// The diagram uses the same frozen hulls and overlap that generated the event.
// Coordinates are ego-relative metres. No live actor lookup or second detector.
const names={car:'车辆',ped:'行人',bike:'骑行者'};
const css=`
#contacts[role=button]{cursor:pointer;padding:3px 0;text-decoration:underline dotted;text-underline-offset:4px}
#contacts[role=button]:hover,#contacts[role=button]:focus-visible{color:var(--a)}
#contacts[data-impact]{color:#ffac86}
#contactPanel{width:min(840px,96vw);font-variant-numeric:tabular-nums;color:#eaf4fa}
#contactPanel h2{margin:4px 0}
#contactPanel .ct-head small{color:var(--a);font:600 11px Consolas,monospace;letter-spacing:1.5px}
#contactPanel .ct-pick{display:flex;align-items:center;gap:10px;margin:16px 0}
#contactPanel .ct-pick select{flex:1;min-width:0;font-size:14px}
#contactPanel .ct-pick small{color:#93aaba;white-space:nowrap}
#contactPanel .ct-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(224px,35%);gap:18px;align-items:center}
#contactPanel .ct-plot{background:#0a141f;border:1px solid #2f424e;border-radius:12px;overflow:hidden}
#contactPanel canvas{display:block;width:100%}
#contactPanel .ct-key{display:flex;gap:20px;justify-content:center;padding:12px;font-size:13px;border-top:1px solid var(--line)}
#contactPanel .ct-key span:before{display:inline-block;content:'';width:9px;height:9px;border-radius:50%;background:currentColor;margin-right:6px}
#contactPanel .ct-ego{color:#69edce}#contactPanel .ct-other{color:#ffc470}#contactPanel .ct-overlap{color:#ff8d7c}
#contactPanel .ct-details small{color:#9fb7c8}
#contactPanel .ct-details h3{font-size:25px;letter-spacing:.04em;margin:5px 0;color:#f6f9fd}
#contactPanel .ct-details dl{margin:12px 0 0;display:grid;grid-template-columns:auto 1fr;gap:0;font-size:13px}
#contactPanel .ct-details :is(dt,dd){border-top:1px solid var(--line);padding:9px 0;margin:0}
#contactPanel dt{color:#98adbf}#contactPanel dd{text-align:right}
#contactPanel .ct-note{font-size:12px;margin:13px 0 0;line-height:1.7}
#contactPanel .ct-empty{padding:28px 0 8px;text-align:center}
@media(max-width:700px){
 #contactPanel{padding:14px}#contactPanel .ct-body{display:block}#contactPanel .ct-plot{margin:0 auto 12px;max-width:400px}
 #contactPanel .ct-pick small{display:none}#contactPanel .ct-details h3{font-size:21px}
 #contactPanel .ct-details :is(dt,dd){padding:6px 0}
}
`;

function diagram(canvas,hit){
 const g=canvas.getContext('2d');
 const W=480,H=362;
 g.setTransform(2,0,0,2,0,0);g.clearRect(0,0,W,H);
 const all=hit.egoHull.concat(hit.otherHull),xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
 const x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
 const scale=Math.min((W-70)/(x2-x1),(H-76)/(y2-y1),70);
 const X=x=>W/2+(x-(x1+x2)*.5)*scale,Y=y=>H/2-(y-(y1+y2)*.5)*scale;
 function line(x,y,u,v,color,width=1){
  g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke();
 }
 for(let x=X(0)%scale;x<W;x+=scale)line(x,0,x,H,'#182938');
 const bodyCentre=(hit.egoHull[0][1]+hit.egoHull[3][1])*.5;
 for(let y=Y(bodyCentre)%scale;y<H;y+=scale)line(0,y,W,y,'#182938');
 g.lineJoin='round';g.lineCap='round';
 function polygon(points,color,fill,weight){
  g.beginPath();for(const [x,y] of points)g.lineTo(X(x),Y(y));
  g.closePath();g.fillStyle=fill;g.fill();g.strokeStyle=color;g.lineWidth=weight;g.stroke();
 }
 function paint(hull,pose,color,car){
  polygon(hull,color,color+'2a',2.4);
  const at=(u,v)=>{
   const mix=i=>hull[0][i]+(hull[1][i]-hull[0][i])*u+(hull[3][i]-hull[0][i])*v;
   return [mix(0),mix(1)];
  };
  if(car){
   const cabin=[at(.10,.20),at(.90,.20),at(.88,.65),at(.77,.78),at(.23,.78),at(.12,.65)];
   polygon(cabin,color+'55','#102130',1.2);
   for(const u of [.14,.69]){
    const [x,y]=at(u,.94),[a,b]=at(u+.17,.94);
    line(X(x),Y(y),X(a),Y(b),color,3);
   }
  }
  const [x,y]=at(.5,.5),a=pose.yaw-hit.ego.yaw;
  g.save();g.translate(X(x),Y(y));g.rotate(a);
  const span=Math.min(15,pose.width*scale*.30);
  line(0,span,0,-span,color,2.5);
  line(0,-span,-span*.5,-span*.4,color,2.5);line(0,-span,span*.5,-span*.4,color,2.5);
  g.restore();
 }
 paint(hit.egoHull,hit.ego,'#69edce',true);
 paint(hit.otherHull,hit.other,'#ffc470',hit.type==='car');
 polygon(hit.patch,'#ff7c68','#ff634bca',2);
 const mid=i=>hit.patch.reduce((sum,p)=>sum+p[i],0)/hit.patch.length;
 const x=X(mid(0)),y=Y(mid(1));
 for(const [size,color,width] of [[10,'#08111b',5],[10,'#fff6ed',2],[4,'#ff6456',4]]){
  g.beginPath();g.arc(x,y,size,0,Math.PI*2);g.strokeStyle=color;g.lineWidth=width;g.stroke();
 }
 g.font='bold 13px "Segoe UI","Microsoft YaHei"';g.fillStyle='#9bb7c9';
 g.fillText('↑  自车前方',16,23);g.fillText('1 m',28+scale,H-15);
 line(17,H-19,17+scale,H-19,'#8da8b9',2);
 for(const px of [17,17+scale])line(px,H-23,px,H-15,'#8da8b9',2);
}

const width=x=>Number(x.toFixed(3))+' m';
const length=x=>x.toFixed(2)+' m',speed=v=>(Math.abs(v)*3.6).toFixed(1)+' km/h';
function stamp(t){
 const hundredths=Math.round(t*100);
 return [Math.floor(hundredths/6000),Math.floor(hundredths/100)%60].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(hundredths%100).padStart(2,'0');
}
const offset=(x,pos,neg)=>Math.abs(x)<.005?'居中':(x>0?pos:neg)+' '+length(Math.abs(x));

export function createContact(){
 const entry=document.getElementById('contacts'),settings=document.getElementById('contactReview');
 const style=document.createElement('style');style.textContent=css;document.head.append(style);
 const modal=document.createElement('dialog');modal.id='contactPanel';modal.className='panel';
 modal.setAttribute('aria-labelledby','contactTitle');
 modal.innerHTML=`
  <div class="row ct-head"><div><small>ROADLAB　/　CONTACT</small><h2 id="contactTitle">接触复盘</h2></div><button data-close>返回</button></div>
  <p class="ct-empty">本次行程还没有模拟接触。发生接触后，点这里可以查看当时的俯视图。</p>
  <div data-history hidden>
   <div class="ct-pick"><select aria-label="接触记录"></select><small>本次行程最近 32 次</small></div>
   <div class="ct-body">
    <div class="ct-plot"><canvas width="960" height="724" aria-label="接触时刻的等比例车身轮廓，自车朝上"></canvas>
     <div class="ct-key"><span class="ct-ego">自车</span><span class="ct-other">对方</span><span class="ct-overlap">重叠区域</span></div>
    </div>
    <div class="ct-details"><small data-mode></small><h3></h3><small data-id></small><dl></dl></div>
   </div>
   <p class="ct-note">白圈标出首次重叠的位置。偏移量从自车车身中心量到对方轮廓中心。平面重叠量是分开两个轮廓所需的最小平移距离，与车损无关。</p>
  </div>`;
 document.body.append(modal);
 const q=s=>modal.querySelector(s),pick=q('select');
 let history=[],count=0;
 function paint(){
  const c=history[Number(pick.value)];
  if(!c)return;
  q('.ct-key .ct-ego').textContent=c.ego.modelId?'自车 · '+c.ego.modelId:'自车';
  q('[data-mode]').textContent=[stamp(c.time),c.zone,c.auto?'智驾':'人工'].join('　·　');
  q('h3').textContent=c.side+'接触';
  q('[data-id]').textContent=(names[c.type]||'目标')+'　/　'+c.id;
  q('dl').replaceChildren();
  for(const [text,value,cls] of [
   ['自车速度',speed(c.ego.v),'ct-ego'],['对方速度',speed(c.other.v),'ct-other'],
   ['自车宽度',width(c.ego.width)],['对方宽度',width(c.other.width)],
   ['横向偏移',offset(c.rightM,'右','左')],['纵向偏移',offset(c.forwardM,'前','后')],
   ['中心距',length(c.centerM)],['平面重叠',(c.overlapM*100).toFixed(1)+' cm','ct-overlap']
  ]){
   const dt=document.createElement('dt'),dd=document.createElement('dd');
   dt.textContent=text;dd.textContent=value;if(cls)dd.className=cls;q('dl').append(dt,dd);
  }
  diagram(q('canvas'),c);
 }
 function open(){
  if(modal.open)return;
  q('.ct-empty').hidden=!!history.length;q('[data-history]').hidden=!history.length;
  pick.replaceChildren();
  history.forEach((c,i)=>pick.add(new Option('#'+(count-i)+'　'+stamp(c.time)+'　'+c.side+' · '+(names[c.type]||'目标'),String(i))));
  if(history.length)paint();
  modal.showModal();modal.scrollTop=0;
 }
 function reset(){
  history=[];count=0;entry.removeAttribute('data-impact');
  if(modal.open)modal.close();
 }
 function record(trip){
  if(!trip.lastContact||trip.contacts===count)return;
  const fresh=trip.events.filter(e=>e.contact).slice(-Math.min(32,trip.contacts-count)).map(e=>e.contact);
  history=fresh.reverse().concat(history).slice(0,32);
  count=trip.contacts;entry.setAttribute('data-impact','');
 }
 pick.onchange=paint;q('[data-close]').onclick=()=>modal.close();
 entry.setAttribute('role','button');entry.setAttribute('aria-haspopup','dialog');
 entry.tabIndex=0;entry.title='查看接触时刻的俯视图';entry.onclick=open;
 entry.onkeydown=e=>{
  if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();open()}
 };
 if(settings)settings.onclick=open;
 return {modal:()=>modal.open,reset,record};
}

