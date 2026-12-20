import {lane,nose} from './drive_split.js';
import {drawSplitCar} from './drive_split_cars.js';

const ink='#f2f8ff',orange='#ff994d',gold='#ffd16b',cyan='#53d6ff',green='#69eed1';
function box(g,x,y,w,h,fill,r=0){
 g.fillStyle=fill;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
}
function stroke(g,pts,color,width=1,dots=[]){
 g.beginPath();
 for(const [x,y] of pts)g.lineTo(x,y);
 g.setLineDash(dots);g.strokeStyle=color;g.lineWidth=width;g.stroke();g.setLineDash([]);
}
function text(g,value,x,y,size,col=ink,weight=600,align='center'){
 g.font=weight+' '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
 g.textAlign=align;g.textBaseline='middle';g.fillStyle=col;g.fillText(value,x,y);
}
function ring(g,x,y,r,col,width){
 g.beginPath();g.arc(x,y,r,0,2*Math.PI);
 if(width){g.lineWidth=width;g.strokeStyle=col;g.stroke()}else{g.fillStyle=col;g.fill()}
}
function bush(g,x,y,r,i){
 ring(g,x+r*.2,y+r*.28,r,'#071d27a3');
 ring(g,x,y,r,i%2?'#1f5547':'#205b49');
 for(let j=0;j<8;j++){
  const a=i*1.12+j*2.4,cx=x+Math.cos(a)*r*.52,cy=y+Math.sin(a)*r*.48;
  ring(g,cx,cy,r*(.32+.13*Math.cos(a*2)),['#31745b','#3b8762','#28745c','#439265'][j%4]);
  ring(g,cx-.08*r,cy-.11*r,.15*r,'#a3d77246');
 }
 ring(g,x-.08*r,y-.14*r,.38*r,'#529665');
 ring(g,x-.17*r,y-.27*r,.2*r,'#76ad69');
}
function overview(g,f,h,x,hidden){
 const top=64,y0=h-50,U=(y0-top)/112,w=Math.min(91,16*U+20),k=w/20;
 const X=r=>x+w/2+r*k+3.6*k,Y=s=>y0-s*U;
 box(g,x-8,top-32,w+16,h-top-1,'#07131feb',11);
 text(g,'100 m',x+w/2,top-12,12,'#c4dacd');
 box(g,x,top,w,y0-top+8,'#334250',3);
 for(let j=0;j<=5;j++)stroke(g,[[X((j-3.5)*lane),top],[X((j-3.5)*lane),y0]],'#b4c8d566',1,j===0||j===5?[]:[5,4]);
 box(g,X(-1.8),top,lane*k,Y(100)-top,'#518e61',2);
 for(let i=0;i<12;i++)box(g,x+1+i*w/12,y0,w/19,5,'#dfebefab');
 const car=(a,color)=>box(g,X(a.x)-a.width*k/2,Y(-a.z)-a.length*U/2,a.width*k,a.length*U,color,2);
 for(const a of f.queue)if(-a.z>-2&&-a.z<111)car(a,gold);
 if(!hidden&&f.blue&&-f.blue.z>0&&-f.blue.z<111)car(f.blue,cyan);
 if(f.reserve){
  for(const [dist,col] of [[f.reserve.firm,gold],[f.reserve.normal,green]]){
   const y=Y(nose-dist);
   stroke(g,[[x,y],[x+w,y]],col,1.5,[3,2]);
   ring(g,x,y,2.5,col);
  }
 }
 car(f.ego,orange);
 const py=Y(-f.ego.z);
 stroke(g,[[x-4,py],[x+w+4,py]],'#ffb576ab',1,[3,3]);
 text(g,'路口出口',x+w/2,y0+23,11,'#c0d2db');
}
function contactZoom(g,f,k,w,h,px,py){
 const r=Math.min(h*.138,w*.136,98),x=w*.335,y=h*.76;
 const hit=f.hit;
 if(hit.id==='median'||w<495)return;
 stroke(g,[[x+r*.85,y],[px-24,y],[px,py]],'#ffc4ad',1.35);
 g.save();g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.clip();
 box(g,x-r,y-r,2*r,2*r,'#1c2a36');
 const scale=k*3.2;
 for(const a of [f.ego,f.blue,...f.queue].filter(Boolean)){
  const cx=x+(a.x-hit.x)*scale,cy=y+(a.z-hit.z)*scale;
  drawSplitCar(g,{kind:a.id==='ego'?'ego':a.id==='blue'?'suv':'queue',x:cx,y:cy,yaw:a.yaw,w:scale*a.width,h:scale*a.length,brake:a.brake});
  g.save();g.translate(cx,cy);g.rotate(a.yaw);g.strokeStyle='#f5fafbc2';g.lineWidth=1.1;
  g.setLineDash([4,4]);g.strokeRect(-scale*a.width/2,-scale*a.length/2,scale*a.width,scale*a.length);g.restore();
 }
 ring(g,x,y,12,'#ff685844');ring(g,x,y,7,'#ff7b65',2);ring(g,x,y,3,'white');
 g.restore();ring(g,x,y,r,'#f2f9ffb3',1.5);
 box(g,x-50,y+r-14,100,24,'#111d28',6);
 text(g,'接触点  × 3.2',x,y+r-2,12,'#ffceb2');
}
// Paint the physical front-bumper limit on lane 4. The overview remains
// visible when both limits are still outside the follow camera.
function limits(g,f,X,Y,k,w,h){
 if(!f.reserve)return;
 const {normal,firm}=f.reserve;
 const crowded=Math.abs(normal-firm)*k<32;
 const ax=X(-1.8),bx=X(1.8),x=X(-12);
 for(const [dist,col,label] of [[normal,green,'平稳线'],[firm,gold,'强刹线']]){
  const y=Y(nose-dist);
  if(y<61||y>h-15||crowded&&dist===firm)continue;
  const size=w<495?10:12,tw=Math.min(k*6.2,116);
  const words=label+'  '+dist.toFixed(1)+' m';
  const fs=Math.min(size,tw/9.2);
  stroke(g,[[x+tw,y],[ax,y]],col+'ae',1.5,[4,4]);
  const fade=g.createLinearGradient(0,y,0,y+Math.min(k*1.5,30));
  fade.addColorStop(0,col+'42');fade.addColorStop(1,col+'00');
  box(g,ax,y,lane*k,Math.min(k*1.5,30),fade);
  stroke(g,[[ax,y+6],[ax,y],[bx,y],[bx,y+6]],col,2.8);
  box(g,x,y-12,tw,24,'#081921f5',5);
  text(g,words,x+tw/2,y,fs,col);
 }
}
export function splitMap(canvas,run,index,hidden=false){
 const f=run.frames[index],g=canvas.getContext('2d'),{width:w,height:h}=canvas.getBoundingClientRect();
 if(!w||!h)return;
 const dpr=Math.min(2,window.devicePixelRatio||1);
 if(canvas.width!==Math.round(w*dpr))canvas.width=Math.round(w*dpr);
 if(canvas.height!==Math.round(h*dpr))canvas.height=Math.round(h*dpr);
 g.setTransform(dpr,0,0,dpr,0,0);
 const compact=w<495,rail=compact?0:Math.min(116,w*.18);
 const k=Math.min((w-rail)/20.5,h/33),base=(rail+w)/2+3.6*k,y0=h*.69;
 const X=r=>base+r*k,Y=s=>y0-(s+f.ego.z)*k;
 const left=X(-12.6),right=X(5.4),start=Y(0),end=Y(nose);
 box(g,0,0,w,h,'#152d33');
 for(const edge of [left,right]){
  const sign=edge===left?-1:1;
  const kerb=edge+(sign<0?-2.3*k:0);
  box(g,kerb,0,2.3*k,h,'#71828a');
  for(let j=-10;j<130;j+=1.3)if(Y(j)>-3&&Y(j)<h+4)
   stroke(g,[[kerb,Y(j)],[kerb+2.3*k,Y(j)]],'#273b465c',.7);
  for(let j=0;j<135;j+=4.6)if(Y(j)>-2*k&&Y(j)<h+2*k)bush(g,edge+sign*2.45*k,Y(j),1.52*k,j);
 }
 const asphalt=g.createLinearGradient(left,0,right,0);
 for(let c=0;c<5;c++){
  asphalt.addColorStop(c/5,'#394754');
  asphalt.addColorStop((c+.27)/5,'#323e4a');asphalt.addColorStop((c+.5)/5,'#37444e');
  asphalt.addColorStop((c+.73)/5,'#323e4a');
 }
 asphalt.addColorStop(1,'#394754');
 box(g,left,0,right-left,h,asphalt);
 box(g,X(-1.8),Math.max(0,end),3.6*k,Math.min(h,start)-Math.max(0,end),'#e7a35d17');
 for(const edge of [left,right])stroke(g,[[edge,0],[edge,h]],'#d6dcddce',k*.105);
 for(let j=1;j<5;j++){
  const x=X((j-3.5)*lane);
  for(let s=-10;s<140;s+=6)stroke(g,[[x,Y(s)],[x,Y(s+2.65)]],'#e6edf0c2',k*.095);
 }
 if(start<h+1){
  box(g,0,start,w,h-start+1,'#303d4a');
  for(let j=-12.6;j<5.4;j+=.82)box(g,X(j),start,k*.42,k*2,'#ecf3efd4');
  for(const x of [left,right]){
   const xs=x+(x===right?1:-1)*k;
   box(g,xs-8,start-31,16,38,'#10212a',4);
   for(let j=0;j<3;j++)ring(g,xs,start-24+j*12,4,j===2?'#63f6b3':'#354556');
  }
 }
 // The squared cap agrees with the physical divider footprint.
 if(end>0){
  box(g,X(-1.8),0,lane*k,end,'#dee2d4');
  box(g,X(-1.64),0,3.28*k,Math.max(0,end-.18*k),'#315d40');
  for(let s=101.4;s<=142;s+=2.42)if(Y(s)>-k*2&&Y(s)<h+k*2)bush(g,X(.14*Math.sin(s)),Y(s),1.25*k,s);
  for(let j=0;j<8;j++)box(g,X(-1.8+j*.45),end-.18*k,k*.45,.18*k,j%2?'#fcce6a':'#202832');
 }
 // Tail traces use the recorded centre line, never a predicted trajectory.
 const path=run.frames.slice(Math.max(0,index-155),index+1).map(p=>[X(p.ego.x),Y(-p.ego.z)]);
 if(path.length>1){
  stroke(g,path,'#ff8b3444',.55*k);stroke(g,path,'#ffaf69',.105*k,[6,5]);
 }
 const shade=g.createLinearGradient(0,0,0,h);
 shade.addColorStop(0,'#06121ad9');shade.addColorStop(.17,'#06121a00');shade.addColorStop(.81,'#06121a00');shade.addColorStop(1,'#06121a91');
 box(g,0,0,w,h,shade);
 const zone=hidden||index>=run.decision&&f.action==='observe';
 if(zone){
  box(g,X(1.8),Y(-f.ego.z+2.8),lane*k,12.4*k,'#63c5ec23',5);
  stroke(g,[[X(1.8),Y(-f.ego.z+2.8)],[right,Y(-f.ego.z+2.8)],[right,Y(-f.ego.z-9)]],'#90d7f8',1,[4,4]);
 }
 limits(g,f,X,Y,k,w,h);
 function draw(a,kind){
  drawSplitCar(g,{x:X(a.x),y:Y(-a.z),yaw:a.yaw,w:a.width*k,h:a.length*k,kind,brake:a.brake,lights:true});
 }
 f.queue.forEach(a=>draw(a,'queue'));
 if(!hidden&&f.blue)draw(f.blue,'suv');
 draw(f.ego,'ego');
 if(hidden){
  ring(g,X(lane),y0+k*3.5,16,'#112331db');text(g,'?',X(lane),y0+k*3.5,20,cyan);
 }
 const mx=X(-2*lane);
 for(let j=-3;j<=1;j++){
  const x=X(j*lane);
  text(g,String(4+j),x,22,13,j===0?orange:'#d6e2e9',700);
 }
 stroke(g,[[X(-3.5*lane)+6,39],[X(-.5*lane)-6,39]],'#c3dee581');
 box(g,mx-26,29,52,20,'#172533',6);text(g,'主路',mx,39,12);
 const stripe=lane*k-5;
 for(const j of [0,1]){
  const x=X(j*lane);
  box(g,x-stripe*.5,29,stripe,20,j?'#144465':'#50402e',5);
  text(g,j?'辅路':end>0?'绿带':'至绿带',x,39,Math.min(12,stripe/3.15),j?cyan:gold);
 }
 if(!compact)overview(g,f,h,20,hidden);
 if(f.hit){
  const x=X(f.hit.x),y=Y(-f.hit.z);
  contactZoom(g,f,k,w,h,x,y);
  ring(g,x,y,17,'#ff746641');ring(g,x,y,11,'#ff8e79',2.3);ring(g,x,y,4,'#fff2cf');
 }else if(f.aeb&&!hidden&&f.blue){
  const bx=X(f.blue.x),by=Math.min(h-20,Y(-f.blue.z)+3.2*k);
  box(g,bx-31,by-11,62,22,'#102337',6);text(g,'自动制动',bx,by,12,cyan);
 }
}
