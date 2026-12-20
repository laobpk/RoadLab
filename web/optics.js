// Local coordinates: X right, Y up, -Z forward. Texture V points upward.
import * as T from './three.js';
import {makeScene} from './scene.js';

export const rad=Math.PI/180;
export const limits={right:[-2,2,.01],forward:[-3,3,.01],height:[.4,2,.01],yaw:[-225,225,.5],pitch:[-10,70,.5],roll:[-25,25,.5],fov:[180,200,10],k:[-.22,.25,.005],shade:[0,.8,.01]};
export function validate(rig){
 if(!Array.isArray(rig)||rig.length!==4)throw Error('需要前、后、左、右四路参数');
 return rig.map(c=>Object.fromEntries(Object.entries(limits).map(([k,[min,max]])=>{
  if(!Number.isFinite(c?.[k])||c[k]<min||c[k]>max||(k==='fov'&&c[k]%10))throw Error('相机参数无效 '+k);
  return [k,c[k]];
 })));
}
export function basis(c){
 const a=c.yaw*rad,p=c.pitch*rad,r=c.roll*rad;
 const right=new T.Vector3(Math.cos(a),0,Math.sin(a));
 const forward=new T.Vector3(Math.sin(a)*Math.cos(p),-Math.sin(p),-Math.cos(a)*Math.cos(p));
 const up=right.clone().cross(forward);
 right.applyAxisAngle(forward,r);up.applyAxisAngle(forward,r);
 return new T.Matrix3().set(right.x,up.x,forward.x,right.y,up.y,forward.y,right.z,up.z,forward.z);
}
export function project(c,x,s){
 const q=new T.Vector3(x-c.right,-c.height,c.forward-s).applyMatrix3(basis(c).transpose());
 const m=Math.hypot(q.x,q.y),t=Math.atan2(m,q.z)/(c.fov*rad/2);
 if(t>1)return null;
 const d=250*t*(1+c.k*t*t)/(1+c.k)/Math.max(1e-9,m);
 return [256+d*q.x,256-d*q.y];
}
export function ground(c,u,v){
 const x=u-256,y=256-v,m=Math.hypot(x,y);
 if(m>250.00001)return null;
 let h=m/250;
 for(let i=0;i<7;i++)h-=(h+c.k*h*h*h-m/250*(1+c.k))/(1+3*c.k*h*h);
 const a=h*c.fov*rad/2,d=Math.sin(a)/Math.max(1e-9,m);
 const p=new T.Vector3(x*d,y*d,Math.cos(a)).applyMatrix3(basis(c));
 if(p.y>=-1e-5)return null;
 return [c.right-c.height*p.x/p.y,c.forward+c.height*p.z/p.y];
}
// The same ground targets are used for the point and seam scores.
export function measure(actual,calib){
 let n=0,visible=0,seams=[],err=[],px=[],lost=0;
 for(let ix=-10;ix<=10;ix++)for(let iz=-14;iz<=14;iz++){
   const x=ix*.5,z=iz*.5;
   if(Math.abs(x)<1.05&&Math.abs(z)<2.35)continue;
   n++;const points=[];let covered=false;
   actual.forEach((a,i)=>{
    const p=project(a,x,z);
    if(!p)return;
    covered=true;
    const c=calib[i],q=project(c,x,z),s=ground(c,...p);
    if(!q||!s){lost++;return}
    err.push(Math.hypot(s[0]-x,s[1]-z));
    px.push(Math.hypot(q[0]-p[0],q[1]-p[1]));
    for(const b of points)seams.push(Math.hypot(b[0]-s[0],b[1]-s[1]));
    points.push(s);
   });
   if(covered)visible++;
 }
 const rms=arr=>arr.length?Math.sqrt(arr.reduce((a,b)=>a+b*b,0)/arr.length):null;
 return {coverage:100*visible/n,targets:n,valid:err.length,overlap:seams.length,lost,position:rms(err),pixels:rms(px),seam:rms(seams)};
}

const vertexShader='varying vec2 q; void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}';
const rawShader=`
 varying vec2 q;
 uniform samplerCube env;
 uniform mat3 B;
 uniform vec3 lens;
 void main(){
  vec2 v=(q-.5)*512./250.;
  float r=length(v);
  if(r>1.){gl_FragColor=vec4(.002,.004,.008,1.);return;}
  float t=r,k=lens.y;
  for(int j=0;j<6;j++)t-=(t+k*t*t*t-r*(1.+k))/(1.+3.*k*t*t);
  vec3 ray=B*vec3(v*sin(t*lens.x)/max(.000001,r),cos(t*lens.x));
  gl_FragColor=vec4(textureCube(env,ray).rgb*(1.-lens.z*pow(r,3.)),1.);
 }`;
const outputShader=`
 varying vec2 q;
 uniform sampler2D fish;
 uniform samplerCube ideal;
 uniform int mode,channel;
 uniform bool sources;
 uniform vec3 opticalAxis;
 uniform mat3 B[4];
 uniform vec3 pos[4],lens[4];
 vec2 centre(int i){return vec2(i==1||i==3?.75:.25,i<2?.75:.25);}
 vec4 sampleEye(int i,vec3 ray){
   vec3 local=ray*B[i];
   float m=length(local.xy);
   float t=atan(m,local.z)/lens[i].x;
   if(t>=.999)return vec4(0.);
   float rho=t*(1.+lens[i].y*t*t)/(1.+lens[i].y);
   vec2 uv=centre(i)+local.xy/max(.000001,m)*rho*(250./1024.);
   vec3 c=texture2D(fish,uv).rgb/(1.-lens[i].z*pow(rho,3.));
   float weight=pow(1.-t*t,3.)/(.5+dot(ray,ray));
   return vec4(c,weight);
 }
 void main(){
   vec3 col;
   if(mode==0)col=texture2D(fish,q).rgb;
   else if(mode==1||mode==3){
     // A level virtual pinhole view with 100 degrees horizontal field of view.
     vec2 xy=(q-.5)*vec2(2.383507,1.340723);
     vec3 f=opticalAxis;
     vec3 ray=f+vec3(-f.z,0.,f.x)*xy.x+vec3(0.,xy.y,0.);
     vec4 p=sampleEye(channel,ray);
     col=mode==3?textureCube(ideal,ray).rgb:(p.w>0.?p.rgb:vec3(.003,.006,.012));
   }else{
     vec3 point=vec3((q.x-.5)*10.,0.,(.5-q.y)*14.);
     vec3 acc=vec3(0.);float weight=0.;
     for(int i=0;i<4;i++){
       vec4 p=sampleEye(i,point-pos[i]);
       vec3 tint=i==0?vec3(.05,1.,.7):i==1?vec3(.97,.4,.15):i==2?vec3(.23,.55,1.):vec3(.8,.3,1.);
       acc+=p.w*(sources?mix(p.rgb,tint,.44):p.rgb);weight+=p.w;
     }
     col=weight<.00000001?vec3(.006,.012,.02):acc/weight;
   }
   gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
 }`;

export function markers(){
 const pts=[];
 for(const a of [-1,1]){
   for(const z of [2.75,3.55,4.65,6.1])for(const x of [-2,-.85,.3,1.45,2.6]){
     if(Math.abs(x)>2&&z>3&&z<5)continue;
     pts.push([x,a*z]);
   }
   for(const x of [1.86,2.65,3.7,4.75])for(const z of [-2.3,-1.15,0,1.15,2.3])pts.push([x*a,z]);
 }
 return pts;
}
function court(){
 const group=new T.Group(),map=document.createElement('canvas');map.width=map.height=1536;
 const g=map.getContext('2d');g.fillStyle='#404b55';g.fillRect(0,0,1536,1536);
 g.translate(768,768);g.scale(96,96);
 for(let n=-8;n<=8;n++){
   g.fillStyle=n%2?'#596978':'#738290';g.fillRect(n-.01,-8,.02,16);g.fillRect(-8,n-.01,16,.02);
 }
 for(const s of [-1,1]){
  g.fillStyle='#f6e6bc';g.fillRect(1.55*s-.05,-5.5,.10,11);g.fillRect(-4.6,s*3-.05,9.2,.1);
  for(const u of [-1,1]){
   for(let j=0;j<5;j++)for(let i=0;i<5;i++){
    g.fillStyle=(i+j)%2?'#131e29':'#f2f5f7';
    g.fillRect(u*2.85-.75+i*.3,s*4.2-.75+j*.3,.303,.303);
   }
   g.fillStyle='#58eac8';g.fillRect(u*2.85-.75,s*4.2+.8,1.5,.07);
  }
 }
 for(const [x,z] of markers()){
   g.beginPath();g.arc(x,-z,.074,0,2*Math.PI);g.fillStyle='#ff27e3';g.fill();
 }
 const texture=new T.CanvasTexture(map);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=8;
 const pad=new T.Mesh(new T.PlaneGeometry(16,16),new T.MeshBasicMaterial({map:texture}));
 pad.rotation.x=-Math.PI/2;pad.position.y=.024;group.add(pad);
 return group;
}

export function laboratory(){
 const canvas=document.createElement('canvas'),draw=makeScene(canvas,true);
 const targets=[0,1,2,3].map(()=>new T.WebGLCubeRenderTarget(384));
 const eyes=targets.map(t=>new T.CubeCamera(.05,1300,t));
 const fish=new T.WebGLRenderTarget(1024,1024,{depthBuffer:false});
 const plane=new T.PlaneGeometry(2,2),cam=new T.OrthographicCamera(-1,1,1,-1,0,1);
 const pad=court();
 function pass(fragmentShader,values){
   const uniforms=Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}]));
   const mesh=new T.Mesh(plane,new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false}));
   mesh.frustumCulled=false;
   return {mesh,set(p){for(const k in p)uniforms[k].value=p[k]}};
 }
 const raw=pass(rawShader,{env:null,B:null,lens:null});
 const out=pass(outputShader,{fish:fish.texture,ideal:null,B:null,pos:null,lens:null,mode:0,channel:0,sources:false,opticalAxis:null});
 const optical=c=>new T.Vector3(c.fov*rad/2,c.k,c.shade);
 const cached=[],distorted=[];
 let renderer;
 function update(pose,actual,calib,index,sources,views){
   const key=JSON.stringify(pose);
   const refresh=actual.map((c,i)=>cached[i]!==JSON.stringify([key,c.right,c.forward,c.height]));
   if(refresh.some(Boolean)){
    draw({...pose,cubeCapture:(r,scene,camera)=>{
     renderer=r;
     if(!pad.parent)scene.add(pad);
     pad.visible=!!pose.court;
     for(const [i,c] of actual.entries()){
       if(!refresh[i])continue;
       const a=pose.yaw,eye=eyes[i];
       eye.position.set(pose.x+c.right*Math.cos(a)+c.forward*Math.sin(a),c.height+(pose.court?.024:0),-pose.s+c.right*Math.sin(a)-c.forward*Math.cos(a));
       eye.rotation.y=-a;
       eye.update(r,scene);
       cached[i]=JSON.stringify([key,c.right,c.forward,c.height]);
     }
    }},1,false);
   }
   const r=renderer;
   r.setRenderTarget(fish);r.autoClear=false;
   for(const [i,c] of actual.entries()){
     if(!refresh[i]&&distorted[i]===JSON.stringify(c))continue;
     raw.set({env:targets[i].texture,B:basis(c),lens:optical(c)});
     fish.viewport.set((i%2)*512,i<2?512:0,512,512);
     r.setRenderTarget(fish);r.render(raw.mesh,cam);distorted[i]=JSON.stringify(c);
   }
   r.setRenderTarget(null);r.autoClear=true;
   out.set({B:calib.map(basis),pos:calib.map(c=>new T.Vector3(c.right,c.height,-c.forward)),lens:calib.map(optical),channel:index,ideal:targets[index].texture,sources});
   const yaw=actual[index].yaw*rad;
   out.set({opticalAxis:new T.Vector3(Math.sin(yaw),0,-Math.cos(yaw))});
   for(const [mode,el] of views.entries()){
     if(!el)continue;
     out.set({mode});r.setSize(el.width,el.height,false);r.render(out.mesh,cam);
     el.getContext('2d').drawImage(canvas,0,0);
   }
 }
 return update;
}
