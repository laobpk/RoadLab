import * as T from './three.js';

// Each instance is one moving car. Its two fans of coarse droplets and
// longer mist plumes share a single draw call and a single simulation clock.
export function tyreSpray(scene,road,{time,night}){
 const capacity=12,geo=new T.InstancedBufferGeometry();
 const vertices=[],uv=[],emit=[],indices=[];
 let seed=731;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 for(const side of [-1,1])for(const [kind,count] of [20,32,42].entries()){
  for(let i=0;i<count;i++){
   const start=vertices.length/3,phase=(i+rand()*.65)/count,a=rand(),b=rand();
   for(let corner=0;corner<4;corner++){
    vertices.push(phase,a,b);emit.push(side,kind);
    uv.push(corner&1?1:-1,corner&2?1:-1);
   }
   indices.push(start,start+1,start+2,start+2,start+1,start+3);
  }
 }
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 geo.setAttribute('emission',new T.Float32BufferAttribute(emit,2));
 geo.setIndex(indices);
 function stream(name){
  const a=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
  geo.setAttribute(name,a.setUsage(T.DynamicDrawUsage));return a;
 }
 const source=stream('source'),travel=stream('travel'),tyres=stream('tyres');
 // A soft, irregular kernel. Mipmaps prevent the fine detail sparkling
 // across the distant cars in the 640 x 360 perception camera.
 const size=64,data=new Uint8Array(size*size);
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const x=(i+.5)*2/size-1,y=(j+.5)*2/size-1;
  const core=Math.max(0,1-x*x-y*y);
  const ripple=Math.sin(x*9+y*5+Math.cos(7*y))*Math.sin(y*11-x*4);
  data[j*size+i]=255*core*core*(.60+.23*ripple+.17*rand());
 }
 const kernel=new T.DataTexture(data,size,size,T.RedFormat);
 kernel.generateMipmaps=true;kernel.minFilter=T.LinearMipmapLinearFilter;
 kernel.magFilter=T.LinearFilter;kernel.needsUpdate=true;
 const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  uniforms:{time,night,kernel:{value:kernel}},
  vertexShader:`
   attribute vec4 source,travel,tyres;
   attribute vec2 emission;
   uniform float time;
   varying vec2 tex;
   varying float fade,aboveRoad;
   void main(){
    vec2 forward=vec2(travel.x,-travel.y),right=travel.yx;
    float speed=travel.w,side=emission.x,kind=emission.y;
    bool mist=kind==1.,drop=kind==2.;
    // A stratified birth time keeps the cloud continuous. No integration
    // during rendering, including when two cameras render the same frame.
    float cycle=(mist?1.55:(drop?3.1:4.4))*time+position.x+source.w;
    float t=fract(cycle),h=t*t;
    float a=fract(position.y+.618*floor(cycle)),b=fract(position.z+.414*floor(cycle));
    float trail=speed*t*(mist?.55:(drop?.26:.15));
    float z=tyres.y+trail;
    // Larger drops fan outwards. Fine mist curls back into the wake.
    float spread=mist?(.13+.052*trail)*(2.1*a-.2)-.5*t-.8*h:
                      (.054+.096*trail)*(.5+2.1*a)-.13;
    float x=side*(tyres.x+spread);
    vec2 world=source.xz-z*forward+right*(x+.5*tyres.w*z*z);
    float lift=mist?(.20+t*(1.2+.98*b)-h*.98):(.095+t*(.8+1.26*b)-h*1.14);
    float scale=clamp(.38+speed/45.,.45,1.18);
    float height=lift*scale,base=source.y-travel.z*z;
    vec4 view=viewMatrix*vec4(world.x,base+height,world.y,1.);
    float size=mist?(.28+1.18*t):drop?(.012+.022*b):(.146+.46*t);
    vec2 corner=uv*size*scale;
    corner.x*=mist?1.31:1.;
    view.xy+=corner;
    tex=.5+.5*uv;
    fade=tyres.z*(mist?.10:drop?.47:.18)*smoothstep(0.,.12,t)*(1.-smoothstep(.4,1.,t));
    fade*=smoothstep(1.,3.8,-view.z);
    aboveRoad=height+corner.y*viewMatrix[1].y;
    // A fully faded billboard right by the lens can span the whole viewport.
    gl_Position=fade>.001?projectionMatrix*view:vec4(2.,2.,2.,1.);
   }`,
  fragmentShader:`
   uniform float night;
   uniform sampler2D kernel;
   varying vec2 tex;
   varying float fade,aboveRoad;
   void main(){
    vec3 colour=mix(vec3(.54,.61,.67),vec3(.08,.105,.15),night);
    gl_FragColor=vec4(colour,texture2D(kernel,tex).r*fade*smoothstep(0.,.12,aboveRoad));
    #include <colorspace_fragment>
   }`
 });
 const spray=new T.Mesh(geo,material);
 // All particles have the same tint, so their alpha contributions commute.
 // Paint after the road ribbon and vehicle shadows, before near raindrops.
 spray.frustumCulled=false;spray.visible=false;spray.renderOrder=2;scene.add(spray);
 const smooth=T.MathUtils.smoothstep;
 return (actors,ego,shower)=>{
  spray.visible=false;
  if(!shower||!road||ego.roadS==null)return;
  const wet=.17*shower.gloss+.25*shower.cloud+.58*shower.pools;
  let n=0;
  for(const a of actors){
   if(!a.express||a.type!=='car'||a.v<=5||a.roadS==null||a===ego)continue;
   const dx=a.x-ego.x,dz=a.z-ego.z,d2=dx*dx+dz*dz;
   if(d2>=120*120||ego.dir*(a.roadS-ego.roadS)<-20)continue;
   let opacity=wet*smooth(a.v,5,30)*(1-smooth(d2,70*70,120*120));
   for(const [start,end] of road.portals)
    opacity*=1-smooth(Math.min(a.roadS-start,end-a.roadS),-1,6);
   if(opacity<.005)continue;
   const id=String(a.id);
   const hash=id.charCodeAt(id.length-1)*.382+id.charCodeAt(0)*.11;
   source.setXYZW(n,a.x,a.y||0,a.z,hash%1);
   travel.setXYZW(n,Math.sin(a.yaw),Math.cos(a.yaw),a.grade||0,Math.min(a.v,50));
   // Rear contact patches follow the shared NPC model in scene.js.
   tyres.setXYZW(n,(a.width??1.86)*.833/1.86,(a.length??4.5)*1.42/4.5,opacity,
    (a.dir||1)*road.at(a.roadS).k);
   if(++n===capacity)break;
  }
  if(!n)return;
  geo.instanceCount=n;
  source.needsUpdate=travel.needsUpdate=tyres.needsUpdate=true;
  spray.visible=true;
 };
}
