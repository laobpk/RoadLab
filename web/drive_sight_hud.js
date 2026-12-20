// Compact plan view of the crossing, using only the driver's observed tracks.
const css=`
#sightHud{display:flex;align-items:center;gap:12px;padding:8px 14px 8px 8px;width:270px;pointer-events:none;
 font-variant-numeric:tabular-nums;white-space:nowrap;--sight:var(--a)}
#sightHud canvas{width:86px;height:72px;border-radius:10px;box-shadow:0 0 0 1px #a2c1d51f}
#sightHud>div{flex:1;min-width:0}
#sightHud p{display:flex;align-items:center;gap:6px;margin:0;line-height:20px;font-size:13px}
#sightHud p+p{margin-top:7px;padding-top:7px;border-top:1px solid var(--line);font-size:12px;color:#c1d3e0}
#sightHud small{font-size:11px;color:#a7d3f6}
#sightHud b,#sightHud strong{margin-left:auto}
#sightHud b{font-size:17px}
#sightHud strong{font-size:14px;color:var(--sight);overflow:hidden;text-overflow:ellipsis}
#sightHud i{color:#cad9e4;font:12px Consolas,monospace;margin-left:4px}
@media(max-width:780px),(max-height:600px){
 #sightHud{padding:6px 10px 6px 6px;width:215px;gap:8px;border-radius:12px}
 #sightHud canvas{width:62px;height:52px;border-radius:7px}
 #sightHud p{font-size:12px;gap:4px}#sightHud b{font-size:14px}
 #sightHud p+p{margin-top:4px;padding-top:4px;font-size:11px}#sightHud strong{font-size:12px}
}
@media(max-width:375px),(max-height:480px){
 #sightHud{width:146px;padding:6px 9px}#sightHud canvas{display:none}
}
@media(max-width:425px) and (min-height:481px){
 #sightHud{margin-top:21px}
}
/* Leave the right-hand stack free for camera and wheel-load monitors. */
@media(min-width:781px){
 #sightHud:has(~#monitor:not([hidden])){position:fixed;left:var(--pad);top:calc(179px + var(--pad))}
}
@media(max-height:510px) and (min-width:530px){
 #sightHud:has(~#monitor:not([hidden])){position:absolute;left:auto;right:calc(100% + 8px);top:0}
}
@media(max-height:510px) and (max-width:529px){
 #sightHud:has(~#monitor:not([hidden])){position:fixed;left:var(--pad);top:174px;margin:0}
}
`;

const mint='#6ef6d8',amber='#ffca7b',coral='#ffa687';

function draw(g,{room,entry,blind,blocker,subject,van}){
 // Compress distant features longitudinally so the near field stays legible.
 const x=r=>43+r*Math.min(5.6,37/Math.max(1,Math.abs(entry)));
 const y=s=>14-Math.sign(s)*(3.7*Math.min(6,Math.abs(s))+16*(1-Math.exp(-Math.max(0,Math.abs(s)-6)/13)));
 const box=(color,l,t,w,h,r=0)=>{
  g.fillStyle=color;
  if(r){g.beginPath();g.roundRect(l,t,w,h,r);g.fill()}
  else g.fillRect(l,t,w,h);
 };
 const line=(color,width,a,b,c,d)=>{
  g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(a,b);g.lineTo(c,d);g.stroke();
 };
 const dot=(color,a,b,r)=>{g.fillStyle=color;g.beginPath();g.arc(a,b,r,0,Math.PI*2);g.fill()};
 box('#314558',0,0,86,72);
 box('#1c3040',8,0,70,72);
 for(const i of [8,78])line('#94aebfaa',1,i,0,i,72);
 for(const i of [-1.8,1.8])for(let j=23;j<72;j+=13)line('#93aabd9c',1,x(i),j,x(i),j+7);
 for(let i=11;i<76;i+=5)box('#c8dceab3',i,9,3.5,10,.55);
 const front=y(-room),eye=front+5,tip=x(entry),ray=blind?amber:mint;
 if(room>0){
  if(blind){
   g.fillStyle='#ffa52b42';g.beginPath();g.moveTo(42,eye);g.lineTo(tip-10,0);g.lineTo(tip+10,0);g.fill();
   g.setLineDash([3,2]);
  }
  line(ray,1.6,42,eye,tip,14);g.setLineDash([]);
  dot('#122231',tip,14,4);dot(ray,tip,14,2.7);
 }
 if(blocker){
  const w=Math.max(8,x(blocker.width)-43),h=Math.max(13,blocker.length*3.7);
  const l=x(blocker.r)-w/2,t=y(blocker.s)-h/2;
  box('#0b1824',l-1,t-1,w+2,h+2,2.6);
  box(blind?amber:'#b6c8d5',l,t,w,h,1.8);
  box('#213c4b',l+1,t+2,w-2,3,1);
  box(van?'#f8efdf':'#688599',l+1,t+6,w-2,h-7,1);
 }
 box('#091923',37,front-1,12,19,4);
 box(mint,38,front,10,17,3);
 box('#124452',39,front+3,8,4,1.6);
 box('#124452',39.5,front+12,7,2,1);
 // No glyph for an unobserved pedestrian, even inside the shaded region.
 if(subject){
  const px=x(subject.r);
  dot('#fc71484a',px,14,8);dot('#371e1c',px,14,5);dot(coral,px,14,3.5);
 }
}

export function createSightHud(){
 const style=document.createElement('style');style.textContent=css;document.head.append(style);
 const hud=document.createElement('section');
 hud.id='sightHud';hud.className='glass';hud.hidden=true;
 hud.setAttribute('aria-label','斑马线视野');
 hud.innerHTML=`<canvas width="172" height="144" aria-hidden="true"></canvas>
  <div><p>斑马线<small></small><b><span></span><i>m</i></b></p>
  <p><span></span><strong></strong></p></div>`;
 document.getElementById('mode').after(hud);
 const g=hud.querySelector('canvas').getContext('2d');
 g.scale(2,2);
 const [distance,reason]=hud.querySelectorAll('span');
 const unit=hud.querySelector('i'),weather=hud.querySelector('small'),action=hud.querySelector('strong');
 const put=(el,value)=>{if(el.textContent!==value)el.textContent=value};
 return (state,manual)=>{
  if(!state){if(!hud.hidden)hud.hidden=true;return}
  hud.hidden=false;
  const {room,blind,blocker,subject,wet,night,label,cover,checking}=state;
  const side=(blocker?.r??state.entry)<0?'左':'右';
  const cause=subject?(subject.type==='bike'?'骑行者':'行人'):blind?side+'侧遮挡':checking?'观察入口':'入口可见';
  hud.style.setProperty('--sight',subject?coral:(blind||cover||checking)?amber:mint);
  put(weather,wet?night?'雨夜':'雨天':night?'夜间':'');
  put(distance,room>0?room.toFixed(room<10?1:0):'通过中');unit.hidden=room<=0;
  put(reason,cause);put(action,(manual?'建议':'')+label);
  draw(g,state);
 };
}
