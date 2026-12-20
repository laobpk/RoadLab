// Metric plan view. The crossing is at s=0, the inside lane at r=0.
// Keep the camera independent of actor presence, type and visibility.
const van=[[-7.7,2.51],[-1.7,2.51],[-1.7,4.69],[-7.7,4.69]];
const amber='#ffd078',mint='#76ffe0';

function box(g,color,x,y,w,h,r=0){
 g.fillStyle=color;
 if(!r){g.fillRect(x,y,w,h);return}
 g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
}
function line(g,color,width,...points){
 g.beginPath();for(const p of points)g.lineTo(...p);
 g.lineWidth=width;g.strokeStyle=color;g.stroke();
}
function fill(g,color,...points){
 g.beginPath();for(const p of points)g.lineTo(...p);
 g.closePath();g.fillStyle=color;g.fill();
}
function dot(g,color,x,y,r){
 g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fill();
}
function metal(g,y,h,...colors){
 const paint=g.createLinearGradient(0,y,0,y+h);
 colors.forEach((c,i)=>paint.addColorStop(i/(colors.length-1),c));
 return paint;
}

function street(g,L,R,T,B,px,wet){
 box(g,'#0b1721',L,T,R-L,B-T);
 box(g,metal(g,-9,14.4,'#142532','#1c3040',wet?'#304758':'#263b49','#1b2e3c'),L,-9,R-L,14.4);
 for(const y of [-9,5.4]){
  const top=y<0?y-2.25:y;
  box(g,'#344958',L,top,R-L,2.25);
  for(let x=Math.floor(L/2)*2;x<R;x+=2)box(g,'#253a48',x,top,px,2.25);
  box(g,'#a5bcca',L,y-.08,R-L,.16);
  box(g,'#efc470',-1.3,y+(y<0?-.6:.27),2.6,.33);
  for(let x=-1.1;x<1.3;x+=.29)box(g,'#996522',x,y+(y<0?-.6:.27),.063,.33);
 }
 for(const y of [-5.4,1.8]){
  for(let x=Math.floor(L/6)*6;x<R;x+=6)box(g,'#a5bdc98c',x+1.5,y-.065,3,.13);
 }
 for(const y of [-1.91,-1.69]){
  box(g,'#dca95dca',L,y-.05,-1.55-L,.1);
  box(g,'#dca95dca',1.55,y-.05,R-1.55,.1);
 }
 for(let i=0;i<18;i++)box(g,'#e1edf1ac',-1.3,-8.825+i*.8,2.6,.45,.04);
 for(let x=Math.floor(L/24)*24+10;x<R+2;x+=24){
  for(const y of [-7.2,-3.6,0,3.6]){
   const d=y<0?-1:1;
   box(g,'#c8dfed33',x-d*1.45,y-.115,d*2,.23);
   fill(g,'#c8dfed33',[x+d*.54,y-.49],[x+d*1.48,y],[x+d*.54,y+.49]);
  }
 }
 if(wet)for(let j=0;j<80;j++){
  const x=L+(R-L)*((j*.61803)%1),y=-8.97+14.3*((j*.2314)%1);
  box(g,'#c0edff12',x,y,.42+(j%10)*.29,px*.85);
 }
}

// Only the back-facing edges cast a shadow outside this convex obstacle.
// Extrude each one along its two eye rays. Their union starts at the far
// silhouette, so the hatch never covers the visible road in front of the van.
function shadow(g,x,y,L,R,T,B,px){
 const d=Math.hypot(Math.max(-7.7-x,x+1.7,0),Math.max(2.51-y,y-4.69,0));
 if(d<1e-5)return;
 const k=1+Math.hypot(R-L,B-T)/d;
 const far=van.map(([a,b])=>[a+(a-x)*k,b+(b-y)*k]);
 const cast=van.map(([a,b],i)=>{
  const [u,v]=van[(i+1)%4];
  return (a-x)*(v-y)-(b-y)*(u-x)>1e-9;
 });
 g.save();g.beginPath();
 for(let i=0;i<4;i++)if(cast[i]){
  const j=(i+1)%4;
  g.moveTo(...van[i]);g.lineTo(...van[j]);g.lineTo(...far[j]);g.lineTo(...far[i]);g.closePath();
 }
 g.clip();
 box(g,'#ffa51c44',L,T,R-L,B-T);
 const pitch=7*px;
 g.beginPath();
 for(let a=Math.floor(L/pitch)*pitch;a<R+B-T;a+=pitch){
  g.moveTo(a,T);g.lineTo(a-(B-T),B);
 }
 g.lineWidth=1.5*px;g.strokeStyle='#ffc45e91';g.stroke();g.restore();
 g.save();g.setLineDash([4*px,3*px]);
 for(let i=0;i<4;i++)if(cast[i]!==cast[(i+3)%4]){
  line(g,'#ffcf78bc',px,[x,y],van[i]);
  line(g,amber,1.35*px,van[i],far[i]);
 }
 g.restore();
}

function truck(g,t){
 g.save();g.translate(-4.7,3.6);
 box(g,'#06121dd1',-2.98,-1.01,6.14,2.32,.22);
 box(g,'#061822',-2.78,-.72,5.63,1.44,.16);
 box(g,metal(g,-1,2,'#aec3c8','#fffef1','#c3d2d5','#78919c'),1.28,-1.03,1.72,2.06,.26);
 box(g,'#193446',2.24,-.93,.54,1.86,.21);
 box(g,'#486b7a',2.29,-.82,.21,1.44,.1);
 for(const side of [-1,1]){
  box(g,'#0e1c2b',2.14,1.08*side-.13,.14,.26,.04);
  box(g,'#fffece',2.87,.73*side-.13,.12,.26,.04);
 }
 box(g,metal(g,-1.09,2.18,'#fbf8e8','#9bb3bc','#cad6da'),-3,-1.09,4.42,2.18,.09);
 box(g,'#07556a',-2.87,-1.01,4.16,2.02,.06);
 for(let i=0;i<12;i++)box(g,'#d5f5ff18',-2.72+i*.345,-.91,.075,1.82);
 box(g,'#ff8a41',-2.86,.82,4.14,.12);
 for(const x of [-1.31,-.62])line(g,'#89ffe1',.22,[x,-.56],[x+.49,-.07],[x,.42]);
 for(const y of [-.88,.88]){
  box(g,'#c03c2b',-3,y-.16,.14,.32,.04);
  if(t%.76<.38)dot(g,'#ffbe40',-2.94,y,.125);
 }
 g.restore();
}

function sedan(g,f){
 g.save();g.translate(f.s,f.r);g.rotate(f.yaw||0);g.translate(f.centerForward||0,0);
 g.scale((f.length||4.684)/4.684,(f.width||1.843)/1.843);
 box(g,'#03101cd1',-2.34,-.84,4.8,2.01,.4);
 box(g,'#ff9037',-2.342,-.9215,4.684,1.843,.42);
 box(g,metal(g,-.89,1.78,'#ffd995','#ff7e19','#ff9139','#c15314'),-2.29,-.89,4.59,1.78,.38);
 box(g,'#0a1722',-1.67,-.8,3.05,1.6,.43);
 box(g,metal(g,-.73,1.46,'#6a96ab','#335065','#172c3f'),-1.56,-.72,2.85,1.44,.36);
 box(g,'#101e28',-1.05,-.77,1.75,1.54,.21);
 box(g,'#3e5966',-.9,-.65,1.46,1.29,.16);
 fill(g,'#668391',[-.82,-.59],[.45,-.59],[-.37,.58],[-.82,.58]);
 box(g,'#243e52',-.22,-.67,.076,1.32);
 box(g,'#0d1b27',-2.11,-.84,.155,1.68,.06);
 for(const side of [-1,1]){
  box(g,'#ff482b',-2.285,side*.573-.207,.13,.414,.06);
  box(g,'#fdfce2',2.137,side*.61-.15,.14,.3,.07);
  box(g,'#0a1c2a',.81,side*.934-.113,.21,.226,.07);
  line(g,'#ffd593',.069,[1.4,side*.5],[2.05,side*.59]);
 }
 g.restore();
}

function crossing(g,person,visible,contact,t,px){
 const ride=person.type==='bike',radius=Math.max(ride?1.12:.71,6.1*px);
 g.save();g.translate(0,person.r);
 const color=contact?'#ff5549':visible?mint:amber;
 dot(g,'#08131ee8',0,0,radius);
 g.lineWidth=3.8*px;g.strokeStyle='#0c1a23c9';g.stroke();
 g.lineWidth=1.65*px;g.strokeStyle=color;
 if(!visible)g.setLineDash([3*px,2.2*px]);
 g.stroke();g.setLineDash([]);
 // Treat the halo as a locator at distant zoom. Keep the figure inside it
 // legible even when a pedestrian's physical width spans only two pixels.
 const size=Math.max(1,px*(ride?5.45:11.2));
 g.scale(size,size);
 if(ride){
  box(g,'#08121b',-.089,-.91,.178,1.82,.08);
  line(g,'#bbd0d6',.083,[0,-.8],[0,.81]);
  line(g,'#ccd7df',.069,[-.37,-.51],[.37,-.51]);
  line(g,'#ff6939',.125,[-.32,-.49],[-.2,-.02],[.2,-.02],[.32,-.49]);
  box(g,'#ff673d',-.207,-.31,.414,.65,.16);
  dot(g,'#ffe458',0,-.28,.188);
 }else{
  const gait=person.v===0?0:.21*Math.sin(t*10);
  for(const d of [-1,1]){
   box(g,'#b9cde0',d*.113-.067,-d*gait-.099,.134,.238,.051);
   line(g,'#ff8043',.147,[d*.196,0],[d*.292,d*gait]);
  }
  box(g,'#ff673d',-.265,-.156,.53,.357,.132);
  dot(g,'#ffcf91',0,-.074,.146);
  dot(g,'#542f22',0,.021,.118);
 }
 g.restore();
}

export function drawBlindMap(canvas,frame,{truth=false}={}){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h||!frame)return;
 const dpr=Math.min(3,globalThis.devicePixelRatio||1);
 const width=Math.round(w*dpr),height=Math.round(h*dpr);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
 const g=canvas.getContext('2d');
 const left=Math.min(-11,frame.s-5.6),right=Math.max(6.6,frame.s+5);
 // Cover both sidewalks, including the final waiting point at r=-9.5.
 const px=Math.max((right-left)/w,18.2/h);
 const cx=(right+left)/2,cy=-2.05;
 const L=cx-px*w/2,R=cx+px*w/2,T=cy-px*h/2,B=cy+px*h/2;
 g.save();
 g.setTransform(width/(R-L),0,0,height/(B-T),-L*width/(R-L),-T*height/(B-T));
 g.lineCap='round';g.lineJoin='round';
 street(g,L,R,T,B,px,frame.wet);
 if(!frame.openView){
  shadow(g,frame.eyeS,frame.eyeR,L,R,T,B,px);
  truck(g,frame.t);
 }
 sedan(g,frame);
 dot(g,'#052b34',frame.eyeS,frame.eyeR,3.1*px);
 dot(g,mint,frame.eyeS,frame.eyeR,1.9*px);
 if((truth||frame.visible)&&frame.person){
  crossing(g,frame.person,frame.visible,frame.contact,frame.t,px);
 }
 g.restore();
}
