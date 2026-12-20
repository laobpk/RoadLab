// Everything here is visible to the RGB camera as well as to the driver.
export function environment(T,world,cam,sky,sun,asphalt,ground,horizon){
 const hemi=world.children.find(o=>o.isHemisphereLight);
 const light={value:0},wet={value:0},eye={value:new T.Vector3()};
 asphalt.material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,{light,wet,eye});
   shader.vertexShader='varying vec3 roadPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nroadPoint=(modelMatrix*vec4(position,1.)).xyz;');
   shader.fragmentShader='uniform float light,wet;uniform vec3 eye;varying vec3 roadPoint;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
    vec2 q=roadPoint.xz-eye.xz;
    float beam=exp(-abs(length(q)-14.)*.06-abs(q.x)*.18);
    diffuseColor.rgb*=mix(1.,.22+1.9*beam,light);
    float streak=pow(abs(sin(roadPoint.x*1.36+sin(roadPoint.z*13.)*.085)),24.);
    diffuseColor.rgb+=wet*vec3(.55,.72,.85)*(.11+.13*streak)*smoothstep(4.,55.,length(q));`);
 };
 const group=new T.Group();world.add(group);
 const cube=new T.BoxGeometry(),cone=new T.CylinderGeometry(.04,.22,.72,9);
 const paints=new Map();
 function put(g,color,x,y,z,a=1,b=1,c=1){
   if(!paints.has(color))paints.set(color,new T.MeshBasicMaterial({color,side:T.DoubleSide}));
   const m=new T.Mesh(g,paints.get(color));m.position.set(x,y,-z);m.scale.set(a,b,c);group.add(m);return m;
 }
 let prev='',flash=[];
 function rebuild(w){
   for(const o of group.children){
     if(o.geometry!==cube&&o.geometry!==cone)o.geometry.dispose();
     if(o.material.map){o.material.map.dispose();o.material.dispose()}
   }
   group.clear();flash=[];
   if(!w)return;
   const centre=s=>w.bend*(1-Math.cos(s/38));
   function band(from,to,offset,y,width,color,height=0){
     const a=[],idx=[];
     for(let i=0;i<=Math.ceil(to-from);i++){
       const s=Math.min(to,from+i),x=centre(s)+(typeof offset==='function'?offset(s):offset);
       a.push(x-width/2,y,-s,x+width/2,y+height,-s);
       if(i){let n=i*2;idx.push(n-2,n-1,n,n,n-1,n+1)}
     }
     const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(a,3));g.setIndex(idx);
     put(g,color,0,0,0);
   }
   function sign(s,text,color){
     const x=centre(s);
     put(cube,0x738493,x-6.1,3.5,s,.2,7,.2);
     put(cube,0x738493,x,6.8,s,12.4,.23,.26);
     const c=document.createElement('canvas');c.width=768;c.height=144;
     const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,768,144);
     ctx.strokeStyle=ctx.fillStyle='white';ctx.lineWidth=5;ctx.strokeRect(6,6,756,132);
     ctx.font='bold 68px "Microsoft YaHei",sans-serif';ctx.textAlign='center';ctx.fillText(text,384,99,712);
     const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
     const panel=put(new T.PlaneGeometry(9,1.69),0xffffff,x,6.12,s-.18);
     panel.material=new T.MeshBasicMaterial({map});
   }
   const night=w.weather==='night';
   if(w.branch!=='none'){
     const j=w.junction,f=w.branch==='fork';
     const ramp=s=>{let u=Math.min(1,(s-j)/105);return 3.6+(f?23:15)*u*u*(3-2*u)};
     sign(j-6,f?'↑ 主线     分流 ↗':'↑ 直行     出口 ↗','#007763');
     band(j,980,ramp,-.012,5.9,night?0x22293a:0x48525c);
     for(const d of [-1,1]){
       const from=j+(d===1?0:f?34:43);
       band(from,980,s=>ramp(s)+2.37*d,.014,.13,0xe8ebe0);
       band(from,980,s=>ramp(s)+2.85*d,.44,0,0x949eaa,.27);
     }
     for(let i=0;i<6;i++)put(cube,0xfac257,centre(j+15+i*4)+5.4,.016,j+15+i*4,.16,.012,2.2);
   }
   if(w.tunnel){
     let t=w.tunnel;
     for(let d of [-1,1]){
       band(t,t+64,d*7,0,0,0x414d60,7);
       band(t,t+64,d*6.96,1.4,0,0x1c94a0,.82);
       band(t,t+64,d*6.94,1.36,0,0xd3eeec,.07);
       for(let s=t;s<t+64;s+=5.3){
         put(cube,0xd6fff8,centre(s)+d*4,6.85,s,.28,.08,3.4);
         put(cube,0x364254,centre(s)+d*6.87,3.5,s,.16,7,.19);
       }
       for(let s of [t,t+64])put(cube,0x798692,centre(s)+d*7.5,3.6,s,1.35,7.2,1.4);
     }
     for(let s of [t,t+64])put(cube,0x73818b,centre(s),7.6,s,16.35,1.4,1.4);
     band(t,t+64,0,7,14.5,0x243140);
   }
   if(w.work){
     const s=w.work;sign(s-15,'↖ 右道施工   减速','#b35009');
     for(let i=0;i<=20;i++){
       const z=s+i*2.25,x=centre(z)+1.95;
       put(cone,0xff601b,x,.39,z);put(cube,0xfff6df,x,.49,z,.24,.12,.24);
       put(cube,0x212931,x,.05,z,.52,.09,.52);
       if(i%4===0)flash.push(put(cube,0xffb831,x,.84,z,.13,.16,.13));
     }
     for(let i=0;i<9;i++)put(cube,i%2?0xff4927:0xfff4dc,centre(s)+2.25+i*.42,.51,s,.43,.94,.45);
     for(let i=0;i<14;i++)put(cube,i%2?0xed572c:0xf5e9dc,centre(s+2+i*3)+4,.42,s+2+i*3,2,.8,2.7);
   }
 }
 const drops=new Float32Array(900*6),g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(drops,3));
 const rain=new T.LineSegments(g,new T.LineBasicMaterial({color:0xc0dbea,transparent:true,opacity:.37,depthWrite:false}));
 rain.frustumCulled=false;world.add(rain);
 return (w,s,t)=>{
   const key=w?[w.branch,w.bend,w.junction,w.tunnel,w.work,w.weather].join('/'):'';
   if(key!==prev){rebuild(w);prev=key}
   const m=sky.material.uniforms.mood.value=w?['day','night','rain','fog','glare'].indexOf(w.weather):0;
   const tunnel=w?.tunnel&&s>=w.tunnel&&s<w.tunnel+64;
   world.fog.color.set([0xf4c9ae,0x14233d,0x879eae,0xbccbd0,0xffddac][m]);
   world.fog.density=[.0052,.013,.014,.038,.009][m];
   horizon.visible=m===0||m===4;
   ground.material.color.set([0x425450,0x101a24,0x273d43,0x555f62,0x655844][m]);
   sun.intensity=tunnel?.36:[2.35,.32,.76,1.42,3.6][m];
   hemi.intensity=tunnel?1.24:[1.72,.69,1.46,1.68,1.75][m];
   light.value=m===1||tunnel?1:0;eye.value.copy(cam.position);
   wet.value=m===2&&!tunnel?1:0;
   flash.forEach(o=>o.visible=Math.floor(t*3)%2===0);
   rain.visible=m===2&&!tunnel;
   if(rain.visible){
     rain.position.copy(cam.position);
     for(let i=0;i<900;i++){
       const x=(i*13.2331)%30-15,y=((i*19.423-t*16)%18+18)%18-8,z=-1-(i*7.137)%22;
       drops.set([x,y,z,x+.05,y-.38,z+.12],i*6);
     }
     g.attributes.position.needsUpdate=true;
   }
 };
}
