import * as T from '../three.js';

export function random(seed){
 return ()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
}

export function texture(w,h,draw){
 const c=document.createElement('canvas');c.width=w;c.height=h;
 draw(c.getContext('2d'),w,h);
 const map=new T.CanvasTexture(c);
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
 return map;
}

// Tileable aggregate with irregular rubber streaks on the racing surface.
function grain(grass){
 const rand=random(grass?312:421);
 const map=texture(768,768,(g,w,h)=>{
  const image=g.createImageData(w,h);
  for(let i=0;i<image.data.length;i+=4){
   const v=175+((rand()+rand()+rand())-1.5)*(grass?80:64);
   image.data.set([v,v,v,255],i);
  }
  g.putImageData(image,0,0);
  for(let i=0;i<24000;i++){
   const x=rand()*w,y=rand()*h;
   g.fillStyle=rand()<.6?'#12162133':'#fff7dd3b';
   g.fillRect(x,y,1+rand()*2,grass?5+rand()*7:rand()*2);
  }
  if(!grass)for(let i=0;i<130;i++){
   const x=rand()*w;
   g.fillStyle='rgba(4,9,16,'+rand()*.033+')';g.fillRect(x,0,1+rand()*7,h);
  }
 });
 map.wrapS=map.wrapT=T.RepeatWrapping;
 return map;
}

// Four species in a single atlas. Groups of sunlit needles break up the skyline.
function forest(){
 return texture(2048,1024,(g,w,h)=>{
  const rand=random(4938);
  for(let n=0;n<4;n++){
   g.save();g.translate(n*512,0);
   g.fillStyle='#352f28';g.fillRect(249,90,14,h);
   const pine=n%2===0;
   function leaves(x,y,r,l){
    for(let i=0;i<(pine?50:140);i++){
     const angle=rand()*6.283,dist=rand()*r;
     const dx=Math.cos(angle)*dist,dy=Math.sin(angle)*dist;
     const lum=l+rand()*11-12*dy/r+4*dx/r;
     const tone=(n<2?102:81)+rand()*16;
     g.fillStyle='hsl('+tone+' 28% '+lum+'%)';
     g.beginPath();g.ellipse(x+dx,y+dy,rand()*r*.22+2,rand()*r*.24+4,0,0,6.283);g.fill();
    }
   }
   if(pine){
    for(let j=0;j<205;j++){
     const t=1-j/205,y=42+815*t,side=j%2?1:-1;
     const span=(15+190*t)*(.32+.68*rand());
     g.fillStyle='#192f22';
     g.beginPath();g.moveTo(256,y-44);g.lineTo(256+side*span,y+45);g.lineTo(256,y+24);g.fill();
     for(let k=0;k<4;k++)leaves(256+side*span*(1-k*.23),y+35-k*18,14+t*27,13+10*(1-t)+side*4);
    }
   }else{
    for(let j=0;j<175;j++){
     const t=j/175,a=rand()*6.28,r=rand()**.5;
     const x=256+157*Math.cos(a)*r,y=440-335*Math.sin(a)*r;
     g.strokeStyle='#2d3424';g.lineWidth=5;g.beginPath();g.moveTo(256,740);g.lineTo(x,y);g.stroke();
     leaves(x,y,43+rand()*36,12+(800-y)*.02+.024*x+rand()*6+t*3);
    }
   }
   g.restore();
  }
 });
}

export function materials(){
 const surface=map=>new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide});
 const mesh=texture(128,128,g=>{
  g.strokeStyle='#202d32bb';g.lineWidth=1.3;g.beginPath();
  for(let i=-128;i<256;i+=16){
   g.moveTo(i,0);g.lineTo(i+128,128);g.moveTo(i,0);g.lineTo(i-128,128);
  }
  g.stroke();
 });
 mesh.wrapS=mesh.wrapT=T.RepeatWrapping;
 const trees=surface(forest());trees.alphaTest=.47;
 const fence=surface(mesh);fence.transparent=true;fence.depthWrite=false;
 return {tarmac:surface(grain(false)),grass:surface(grain(true)),solid:surface(null),trees,fence};
}

export function sky(scene){
 // Noise coordinates in view direction keep the clouds fixed in the world.
 const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
  vertexShader:`
   varying vec3 direction;
   void main(){
    direction=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec3 direction;
   float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.54);}
   float noise(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
   }
   void main(){
    vec3 d=normalize(direction);
    vec2 p=d.xz/(max(.03,d.y)+.075)*1.2;
    float n=noise(p)*.49+noise(p*2.3)*.24+noise(p*4.7)*.14+noise(p*9.6)*.08+noise(p*19.3)*.05;
    vec3 haze=vec3(.83,.876,.91);
    vec3 rgb=mix(haze,vec3(.19,.47,.72),smoothstep(-.04,.62,d.y));
    float cloud=smoothstep(.43,.69,n)*smoothstep(.0,.18,d.y);
    rgb=mix(rgb,mix(vec3(.67,.75,.82),vec3(1.,.983,.947),n),cloud);
    rgb+=pow(max(0.,dot(d,normalize(vec3(.7,.48,.33)))),9.)*vec3(.33,.25,.14);
    float height=noise(d.xz*8.)*.048+noise(d.xz*27.)*.016;
    rgb=mix(vec3(.44,.55,.58),rgb,smoothstep(height-.012,height+.005,d.y));
    gl_FragColor=vec4(rgb,1.);
   }`});
 const sky=new T.Mesh(new T.SphereGeometry(1200,36,20),material);
 sky.renderOrder=-1;scene.add(sky);
 return sky;
}
