// Only raw 640x360 pixels and ego speed enter this estimator. No route or renderer data.
import {chassisSpec} from './drive_dynamics.js';
const f=180/Math.tan(29*Math.PI/180),pitch=Math.atan(.68/35.4);
const axis=320-f*.26/35.4;
const depth=y=>1.33/Math.tan(Math.atan((y-180)/f)+pitch);
function paintCenters(data,y,yellow,lo,hi){
 const row=y*640*4,centers=[];
 let begin=-1;
 for(let x=Math.max(1,Math.floor(lo));x<Math.min(638,hi);x++){
  const i=row+4*x,r=data[i],g=data[i+1],b=data[i+2];
  const on=yellow?r>118&&g>92&&r-g>12&&g-b>38:
   Math.min(r,g,b)>132&&Math.max(r,g,b)-Math.min(r,g,b)<37;
  if(on&&begin<0)begin=x;
  if(!on&&begin>=0){
   const width=x-begin;
   if(width>=2&&width<=.29*f/depth(y)+1)centers.push((begin+x)/2);
   begin=-1;
  }
 }
 return centers;
}
// Fit X = a + b D + c D² in the local ground plane by least squares.
function fit(points){
 const A=Array.from({length:3},()=>[0,0,0,0]);
 for(const {d,x} of points){
  const m=[1,d,d*d,x];
  for(let i=0;i<3;i++)for(let j=0;j<4;j++)A[i][j]+=m[i]*m[j];
 }
 for(let i=0;i<3;i++){
  const pivot=A[i][i];if(Math.abs(pivot)<1e-7)return null;
  for(let j=3;j>=i;j--)A[i][j]/=pivot;
  for(let k=0;k<3;k++)if(i!==k)for(let j=3;j>=i;j--)A[k][j]-=A[k][i]*A[i][j];
 }
 return d=>A[0][3]+A[1][3]*d+A[2][3]*d*d;
}
export function lanesFromPixels(data,v){
 const rows=[];
 for(let y=291;y>=199;y-=2){
  const d=depth(y),px=f/d,origin=axis+.26*px;
  const yellow=paintCenters(data,y,true,origin-2.8*px,origin+.42*px);
  if(!yellow.length)continue;
  const white=paintCenters(data,y,false,origin+.1*px,origin+4.45*px);
  let best=null;
  for(const l of yellow)for(const r of white){
   const span=(r-l)/px;
   const score=Math.abs(span-3.524);
   if(score>.38||score>=(best?.score??Infinity))continue;
   const m=l+.4892*(r-l);
   best={l,r,y,d:d+.6,x:(m-origin)/px,score};
  }
  if(best)rows.push(best);
 }
 const invalid={confidence:0,steer:0,points:[]};
 if(rows.length<18)return invalid;
 const first=fit(rows);
 if(!first)return invalid;
 const samples=rows.filter(p=>Math.abs(p.x-first(p.d))<.16);
 if(samples.length<17||samples.at(-1).d<10||samples[0].d>6)return invalid;
 const curve=fit(samples);if(!curve)return invalid;
 const residual=Math.sqrt(samples.reduce((sum,p)=>sum+(p.x-curve(p.d))**2,0)/samples.length);
 const look=Math.max(6,Math.min(12,3+v*.52)),x=curve(look);
 const steer=Math.atan(2*chassisSpec.wheelbase*x/(look*look+x*x))/.62;
 const confidence=Math.min(1,samples.length/37)*Math.max(0,1-residual*3);
 return {confidence,steer,points:samples.map(({l,r,y})=>[l,r,y])};
}
export function drawLanes(g,measurement){
 if(measurement.confidence<.64)return;
 const rows=measurement.points;
 g.save();g.beginPath();
 for(const [l,,y] of rows)g.lineTo(l,y);
 for(let i=rows.length-1;i>=0;i--)g.lineTo(rows[i][1],rows[i][2]);
 g.closePath();g.fillStyle='#54eaca34';g.fill();
 g.lineWidth=3;g.strokeStyle='#59ffd1';
 for(let i=0;i<2;i++){
  g.beginPath();for(const p of rows)g.lineTo(p[i],p[2]);g.stroke();
 }
 g.restore();
}

