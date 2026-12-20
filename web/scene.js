import * as T from './three.js';
import {environment} from './landscape.js';

export function makeScene(canvas,sensor=false) {
 const render=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
 render.setPixelRatio(sensor?1:Math.min(1.6,devicePixelRatio));
 const world=new T.Scene(),cam=new T.PerspectiveCamera(49,1,.08,1400);
 world.fog=new T.FogExp2(0xf4c9ae,.0052);
 const sky=new T.Mesh(new T.SphereGeometry(1100,40,20),new T.ShaderMaterial({
   side:T.BackSide,depthWrite:false,uniforms:{mood:{value:0}},
   vertexShader:'varying vec3 d; void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`varying vec3 d; uniform float mood;
   void main(){
    vec3 n=normalize(d);
    float y=max(n.y,0.);
    vec3 c=mix(vec3(1.,.74,.55),vec3(.37,.58,.74),smoothstep(.015,.29,y));
    c=mix(c,vec3(.09,.21,.37),smoothstep(.25,.85,y));
    float l=length(n-normalize(vec3(-.29,.146,-1.)));
    c+=vec3(.41,.26,.1)*exp(-l*5.)+vec3(.8,.8,.65)*(1.-smoothstep(.039,.042,l));
    if(mood==1.)c=mix(vec3(.14,.22,.35),vec3(.012,.026,.086),smoothstep(0.,.35,y));
    if(mood==2.)c=mix(vec3(.55,.64,.71),vec3(.21,.32,.43),smoothstep(0.,.38,y));
    if(mood==3.)c=vec3(.75,.8,.82);
    if(mood==4.){float r=length(n-normalize(vec3(.09,.058,-1.)));c+=vec3(1.,.78,.39)*exp(-r*5.)+vec3(1.)*exp(-r*23.);}
    gl_FragColor=vec4(c,1.);
   }`
 }));
 world.add(sky);
 world.add(new T.HemisphereLight(0xfff4ed,0x9cb4db,1.72));
 const sun=new T.DirectionalLight(0xffddbc,2.35);
 sun.position.set(-8,6,-7);world.add(sun);
 const cube=new T.BoxGeometry(),basic=c=>new T.MeshBasicMaterial({color:c});
 const mats=new Map();
 function mat(c){
   if(c.isMaterial)return c;
   if(!mats.has(c))mats.set(c,new T.MeshStandardMaterial({color:c,roughness:.48,metalness:.15}));
   return mats.get(c);
 }
 function mesh(parent,g,c,x,y,z){
   let m=new T.Mesh(g,mat(c));m.position.set(x,y,z);parent.add(m);return m;
 }
 function box(parent,c,x,y,z,w,h,d){
   const m=mesh(parent,cube,c,x,y,z);m.scale.set(w,h,d);return m;
 }
 let seed=343;
 function random(){seed=seed*16807%2147483647;return seed/2147483647}
 const horizon=new T.Group();world.add(horizon);
 for(let j=0;j<4;j++){
   let p=[],idx=[];
   for(let i=0;i<=300;i++){
     let a=i*.021-3.15;
     const h=11+5*Math.sin(8*a+j*1.2)+2*Math.sin(21*a+j)+random()*2.7+Math.abs(Math.sin(a*2.1))*14-j*3.9;
     const scale=4.6-j*.45;
     for(let hh of [-12,h])p.push(Math.sin(a)*129*scale,hh*scale,-Math.cos(a)*129*scale);
     const n=2*i;
     if(i)idx.push(n-2,n-1,n,n,n-1,n+1);
   }
   const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(idx);
   const mt=new T.MeshBasicMaterial({side:T.DoubleSide,fog:false,color:[0xdda996,0xba9190,0x887f88,0x586478][j]});
   mesh(horizon,g,mt,0,0,0);
 }
 // Procedural asphalt with aggregate and tyre tracks.
 let tex=document.createElement('canvas');tex.width=tex.height=512;
 let ctx=tex.getContext('2d'),pixels=ctx.createImageData(512,512);
 for(let i=0;i<512*512;i++){
   let x=i%512/512*14-7,d=Math.abs(x-Math.round(x/3.6)*3.6);
   const value=60+random()*18-7*Math.exp(-Math.pow((d-.86)*3,2));
   pixels.data.set([value,value+6,value+14,255],4*i);
 }
 ctx.putImageData(pixels,0,0);
 let map=new T.CanvasTexture(tex);map.colorSpace=T.SRGBColorSpace;map.wrapT=T.RepeatWrapping;map.repeat.y=78;map.anisotropy=8;
 const asphalt=mesh(world,new T.PlaneGeometry(14,1100,1,1100),new T.MeshBasicMaterial({map}),0,0,-450);
 asphalt.rotation.x=-Math.PI/2;
 const ground=box(world,basic(0x425450),0,-.65,-450,400,1,1100);
 const adjust=environment(T,world,cam,sky,sun,asphalt,ground,horizon);
 const grouped=new Map(),pole=new T.CylinderGeometry(.075,.11,1,8);
 const strips=[],instances=[];
 function longitudinal(c,x,y,w,h){
   const m=mesh(world,new T.BoxGeometry(w,h,1020,1,1,1020),c,x,y,-420);
   strips.push(m);return m;
 }
 const solid=[];
 function add(g,c,x,y,z,w,h,d,roll=0){
   const key=c+g.uuid;
   if(!grouped.has(key))grouped.set(key,{g,c,items:[]});
   const tmp=new T.Object3D();tmp.position.set(x,y,z);tmp.scale.set(w,h,d);tmp.rotation.z=roll;tmp.updateMatrix();
   grouped.get(key).items.push(tmp.matrix);
 }
 const pine=new T.ConeGeometry(1,1,7),bark=new T.CylinderGeometry(.12,.17,1,6);
 for(let side of [-1,1]){
   longitudinal(side<0?0xfcb446:0xe6e6dc,5.4*side,.008,.14,.012);
   solid.push(longitudinal(0xe1e5df,side*1.8,.009,.15,.015));
   for(let i=-6;i<78;i++)add(cube,0xe1e5df,side*1.8,.009,-12*i,.14,.015,5);
   for(let z=-60;z<920;z+=4){
     add(cube,0x525969,side*6.65,.4,-z,.16,.83,.16);
     if(z%12===0)add(cube,0xffac43,side*6.52,.74,-z,.08,.16,.18);
   }
   for(let y of [.46,.65])longitudinal(0x9fa8ad,side*6.61,y,.15,.18);
   for(let z=-44;z<820;z+=44){
     add(pole,0x3c4752,side*7,4.4,-z,1,8.8,1);
     add(cube,0x586271,side*6,9.12,-z,2.2,.1,.12,-side*.32);
     add(cube,0xffecc5,side*4.84,9.46,-z,.9,.12,.33);
   }
   for(let i=0;i<1250;i++){
     let z=-65+random()*900,x=side*(9+random()*47),h=2+random()*9;
     let c=[0x24444b,0x304d51,0x3b5752,0x233b49,0x485751][i%5];
     add(bark,0x4f4642,x,.16*h,z*-1,1,h*.36,1);
     add(cube,0x273738,x+.25*h,-.133,-z+.23*h,h*.44,.016,h*.58);
     for(let j=0;j<3;j++)add(pine,c,x,h*(.36+j*.19),-z,h*(.23-j*.045),h*.58,h*(.23-j*.045));
   }
 }
 for(let {g,c,items} of grouped.values()){
   let group=new T.InstancedMesh(g,mat(c),items.length);
   items.forEach((m,i)=>group.setMatrixAt(i,m));world.add(group);
   instances.push({group,items,dashes:c===0xe1e5df});
 }
 let previousRoad='';
 function road(amp=0,dashed=false,w){
   const key=[amp,dashed,w?.branch,w?.junction,w?.tunnel].join('/');if(key===previousRoad)return;
   const opening=s=>w&&w.branch!=='none'&&s>w.junction-3&&s<w.junction+50;
   previousRoad=key;
   const offset=s=>amp*(1-Math.cos(s/38));
   for(const m of [asphalt,...strips]){
     const p=m.geometry.attributes.position;
     const original=m.userData.original??=p.array.slice();
     for(let i=0;i<p.count;i++){
       const s=-m.position.z+(m===asphalt?p.getY(i):-p.getZ(i));
       p.setX(i,original[3*i]+offset(s));
       if(m.position.x>5)p.setY(i,original[3*i+1]-(opening(s)?3:0));
     }
     p.needsUpdate=true;m.geometry.computeBoundingSphere();
   }
   for(let m of solid)m.visible=!!(amp||w)&&!dashed;
   const rot=new T.Matrix4(),tmp=new T.Matrix4();
   for(const {group,items,dashes} of instances){
     group.visible=!dashes||(!amp&&!w)||dashed;
     items.forEach((matrix,i)=>{
       const [x,y,z]=matrix.elements.slice(12,15);
       tmp.copy(matrix);
       if(dashes)tmp.premultiply(rot.makeRotationY(-Math.atan(amp/38*Math.sin(-z/38))));
       const hide=w&&!dashes&&((x>4&&opening(-z))||(w.branch!=='none'&&x>8&&x<33&&-z>w.junction-4)||(w.tunnel&&-z>w.tunnel-3&&-z<w.tunnel+67&&Math.abs(x)<10));
       tmp.setPosition(x+offset(-z),hide?-1000:y,z);group.setMatrixAt(i,tmp);
     });
     group.instanceMatrix.needsUpdate=true;group.computeBoundingSphere();
   }
 }
 const vehicle=col=>vehicleModel(world,box,mesh,basic,col);
 const ego=vehicle(0xd8ebf3),other=vehicle(0xff8822),blue=vehicle(0x247def);
 const fleet=[other,blue],paint=[0xea4857,0xf1e6be,0x0aa995,0x7765ba,0x738598];
 let ribbon=new T.BufferGeometry(),indices=[];
 let vertices=new T.BufferAttribute(new Float32Array(41*6),3);
 for(let i=0;i<80;i+=2)indices.push(i,i+1,i+2,i+2,i+1,i+3);
 ribbon.setAttribute('position',vertices);ribbon.setIndex(indices);
 const strip=mesh(world,ribbon,new T.MeshBasicMaterial({color:0x12ffe2,transparent:true,depthWrite:false,opacity:.31,side:T.DoubleSide}),0,0,0);
 strip.frustumCulled=false;
 let prevSize='';
 return function draw(f,mode,overlay){
   const w=sensor?640:canvas.clientWidth,h=sensor?360:canvas.clientHeight;
   if(!w||!h)return;
   if(prevSize!==w+'x'+h){render.setSize(w,h,false);cam.aspect=w/h;prevSize=w+'x'+h}
   let {x,s,yaw,tx,ts,tyaw,curvature:k}=f;
   road(f.bend,f.dashed,f.world);
   while(fleet.length<(f.traffic?.length||0))fleet.push(vehicle(paint[(fleet.length-2)%paint.length]));
   fleet.forEach((c,i)=>c.visible=f.traffic?i<f.traffic.length:i===0&&!f.bend);
   ego.position.set(x,0,-s);ego.rotation.y=-yaw;
   other.position.set(tx,0,-ts);other.rotation.y=-tyaw;
   if(f.traffic)f.traffic.forEach(({x,s,yaw,brake},i)=>{
     const car=fleet[i];car.position.set(x,0,-s);car.rotation.y=-yaw;
     car.userData.lamp.color.set(brake?0xff0011:0xff5345);
   });
   ego.userData.lamp.color.set(f.accel<-.8?0xff0011:0xb52322);
   let top=mode===2,front=mode===1;
   ego.visible=!front&&!sensor;strip.visible=overlay&&!sensor;
   cam.fov=top?45:front?56:49;cam.updateProjectionMatrix();
   if(sensor){
     const {fx,cy,angle,right,forward,height}=f.lens||{fx:470,cy:160,angle:0,right:0,forward:2.25,height:1.5};
     cam.fov=2*Math.atan(180/fx)*180/Math.PI;
     cam.setViewOffset(640,360,0,180-cy,640,360);
     cam.position.set(x+forward*Math.sin(yaw)+right*Math.cos(yaw),height,-s-forward*Math.cos(yaw)+right*Math.sin(yaw));
     cam.lookAt(cam.position.x+15*Math.sin(yaw+angle),height,cam.position.z-15*Math.cos(yaw+angle));
   }else if(top){
     cam.position.set(x,54,-s-12);cam.lookAt(x,0,-s-12.01);
   }else{
     let d=front?-.64:8.15;
     cam.position.set(x-d*Math.sin(yaw),front?1.4:3.6,-s+d*Math.cos(yaw));
     cam.lookAt(x+18*Math.sin(yaw),front?-.2:-1.65,-s-18*Math.cos(yaw));
   }
   sky.position.copy(cam.position);horizon.position.set(x,0,-s);
   const guide=f.plan?.guide;
   strip.material.color.set(guide&&['stop','park','abort'].includes(f.plan.mode)?0xffaf42:0x12ffe2);
   for(let i=0;i<=40;i++){
     let u=i*.9+1.2,b=yaw+u*k/2;
     let gx=x+u*Math.sin(b),gs=s+u*Math.cos(b);
     if(guide){
       u=Math.min(u,f.plan.range??40);
       const idx=Math.floor(u/4),p=u/4-idx;
       gs=s+u;
       gx=f.bend*(1-Math.cos(gs/38))+guide[idx]*(1-p)+guide[idx+1]*p;
       b=0;
     }
     for(let j=0;j<=1;j++){
       let side=(j-.5)*1.65;
       vertices.setXYZ(2*i+j,gx+side*Math.cos(b),.032,-gs+side*Math.sin(b));
     }
   }
   vertices.needsUpdate=true;
   adjust(f.world,s,f.time||0);
   if(f.cubeCapture)return f.cubeCapture(render,world,cam);
   render.render(world,cam);
   let v=new T.Vector3(tx,1.7,-ts).project(cam);
   return v.z>1||v.z<0?null:[(1+v.x)*w/2,(1-v.y)*h/2];
 }
}

export function vehicleModel(world,box,mesh,basic,col){
   const car=new T.Group();world.add(car);
   function part(...args){return box(car,...args)}
   const glass=0x172937,black=0x101722;
   // Longitudinal ring loft, windshield rakes and chamfered shoulders.
   function shell(rings,c){
     let vs=[],ix=[];
     rings.forEach(([z,w,b,t,u],i)=>{
       for(let [x,y] of [[-w,b],[w,b],[w,t-.09],[u,t],[-u,t],[-w,t-.09]])vs.push(x,y,z);
       for(let j=0;i&&j<6;j++){
         let a=(i-1)*6+j,b=(i-1)*6+(j+1)%6;ix.push(a,b,b+6,a,b+6,a+6)
       }
     });
     let n=(rings.length-1)*6;
     for(let j=1;j<5;j++)ix.push(0,j+1,j,n,n+j,n+j+1);
     let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vs,3));g.setIndex(ix);
     g=g.toNonIndexed();g.computeVertexNormals();mesh(car,g,c,0,0,0);
   }
   shell([[-2.25,.78,.25,.68,.69],[-1.88,.93,.21,.86,.84],[-.95,.93,.2,.97,.84],[1.65,.93,.2,1.01,.85],[2.23,.87,.29,.96,.78]],col);
   shell([[-1.18,.82,.89,1.03,.77],[-.32,.73,.91,1.46,.62],[.68,.73,.91,1.48,.62],[1.71,.81,.93,1.035,.73]],glass);
   part(col,0,1.465,.2,1.27,.044,1.1);
   part(black,0,.27,2.18,1.68,.18,.18);
   part(black,0,.73,2.23,1.69,.2,.042);
   part(black,0,.98,2.14,1.72,.045,.21);
   part(basic(0xff3941),0,.77,2.26,1.6,.034,.02);
   part(0xb1c3c8,0,.49,2.24,.45,.126,.02);
   for(let i=-2;i<3;i++)part(black,i*.061,.49,2.255,.035,.072,.01);
   part(0x5b6d82,0,.28,2.28,1,.036,.068);
   for(let side of [-1,1])part(0x942028,side*.71,.41,2.23,.185,.045,.048);
   part(basic(0xf55242),0,1.414,.876,.51,.037,.035);
   const lamp=basic(0xff5345);
   for(let d of [-1,1]){
     part(lamp,d*.637,.746,2.261,.38,.102,.03);
     part(basic(0xffc5a3),d*.644,.76,2.279,.31,.024,.01);
     part(black,d*.75,.36,2.232,.14,.1,.034);
     part(col,d*.96,1.02,-.71,.22,.115,.18);
     part(col,d*.744,1.183,.15,.052,.52,.085);
     part(black,d*.91,.21,0,.059,.106,2.55);
     for(let z of [-1.41,1.42]){
       for(let [c,r,w,x] of [[0x10141b,.343,.25,.833],[0x829099,.217,.26,.84],[0x222731,.149,.27,.84]]){
         let wheel=mesh(car,new T.CylinderGeometry(r,r,w,24),c,d*x,.346,z);
         wheel.rotation.z=Math.PI/2;
       }
     }
   }
   const shade=new T.MeshBasicMaterial({color:0x080d14,transparent:true,opacity:.56,depthWrite:false});
   part(shade,.17,.022,.16,2.12,.01,4.73);
   car.userData.lamp=lamp;
   return car;
 }
