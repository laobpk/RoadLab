// A single crossing set, local +X right / -Z forward. Built lazily once per
// traffic renderer. The signs, van and road paint all follow the same actor.
import * as T from './three.js';

const {PI,cos,sin}=Math;
const cream=0xf1f1e7,teal=0x07556a,slate=0x173042,dark=0x121b22;
const black=0x10161f,alloy=0xabbcc1,chrome=0xd7dcd9,signal=0xff9230;

// Static parts use a single vertex-coloured mesh per material. Hoist their
// transforms and normals out of the render loop, including all tyre hardware.
function buildLayer(root,material){
 const vertices=[],normals=[],colours=[],unit=new T.BoxGeometry(),colour=new T.Color();
 function add(geometry,tint,x,y,z,rx=0,ry=0,rz=0){
  geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
  const {position,normal}=geometry.attributes,index=geometry.index;
  colour.setHex(tint);
  for(let i=0,n=index?index.count:position.count;i<n;i++){
   const k=index?index.getX(i):i;
   vertices.push(position.getX(k),position.getY(k),position.getZ(k));
   normals.push(normal.getX(k),normal.getY(k),normal.getZ(k));
   colours.push(colour.r,colour.g,colour.b);
  }
  geometry.dispose();
 }
 function box(c,x,y,z,w,h,d,rx,ry,rz){
  add(unit.clone().scale(w,h,d),c,x,y,z,rx,ry,rz);
 }
 function profile(c,points,width,x=0,bevel=0){
  const shape=new T.Shape(points.map(([z,y])=>new T.Vector2(z,y)));
  const geo=new T.ExtrudeGeometry(shape,{depth:width-2*bevel,bevelEnabled:bevel>0,
   bevelSize:bevel,bevelThickness:bevel,bevelSegments:4});
  add(geo,c,x+width/2-bevel,0,0,0,-PI/2);
 }
 function finish(){
  const result=new T.BufferGeometry();
  for(const [k,a] of [['position',vertices],['normal',normals],['color',colours]])
   result.setAttribute(k,new T.Float32BufferAttribute(a,3));
  root.add(new T.Mesh(result,material));
  unit.dispose();
 }
 return {box,add,profile,finish};
}

// Each decal is fully opaque, including the panels under the door locks.
function placard(width,height,draw,base){
 if(typeof document==='undefined')return new T.MeshBasicMaterial({color:base});
 const c=document.createElement('canvas');c.width=width;c.height=height;
 draw(c.getContext('2d'));
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
 return new T.MeshStandardMaterial({map,roughness:.54,emissiveMap:map,emissive:0x747474});
}
function livery(back){
 return placard(back?768:1536,768,g=>{
  const w=back?768:1536;
  g.fillStyle='#07556a';g.fillRect(0,0,w,768);
  function stroke(x,y,size,width,color){
   g.strokeStyle=color;g.lineWidth=width;g.lineJoin='round';
   g.beginPath();g.moveTo(x+size,y-size);g.lineTo(x,y);g.lineTo(x+size,y+size);g.stroke();
  }
  g.save();g.translate(back?545:1120,350);
  stroke(0,0,535,104,'#09677a');stroke(154,0,535,60,'#117a86');
  g.restore();
  if(back){
   g.fillStyle='#f5fcfa';g.font='900 114px "Microsoft YaHei", sans-serif';
   g.fillText('星湾',54,273);g.fillText('速递',487,273);
   g.font='bold 32px Arial';g.fillStyle='#77eddc';
   g.fillText('S T A R B A Y',71,328);g.fillText('E X P R E S S',500,328);
  }else{
   stroke(120,293,102,55,'#ff8d39');stroke(225,293,102,55,'#6bf7da');
   g.fillStyle='#f5fcfa';g.font='900 161px "Microsoft YaHei", sans-serif';
   g.fillText('星湾速递',392,325);
   g.font='bold 45px Arial';g.fillStyle='#77eddc';
   g.fillText('S T A R B A Y   /   E X P R E S S',400,400,629);
  }
  const stripe=(h,color)=>{
   g.fillStyle=color;g.beginPath();g.moveTo(0,h);g.lineTo(w*.57,h);
   g.lineTo(w*.57+183,h-173);g.lineTo(w,h-173);g.lineTo(w,768);
   g.lineTo(0,768);g.closePath();g.fill();
  };
  stripe(583,'#50dfc9');stripe(618,'#f4efe2');stripe(628,'#ff8035');
  stripe(730,'#153447');
  g.fillStyle='#f5f3e9';g.font='bold 33px Arial';g.fillText('S B   /   0 7',back?68:34,69);
 },teal);
}
function signFace(){
 return placard(384,384,g=>{
  g.fillStyle='#faf8ef';g.fillRect(0,0,384,384);g.fillStyle='#145cbb';g.fillRect(10,10,364,364);
  g.fillStyle='white';g.beginPath();g.moveTo(192,35);g.lineTo(348,322);g.lineTo(36,322);g.fill();
  g.fillStyle='#152134';g.beginPath();g.arc(205,139,18,0,2*PI);g.fill();
  g.lineWidth=21;g.strokeStyle=g.fillStyle;g.lineJoin='round';g.lineCap='round';
  function line(...points){
   g.beginPath();for(const [x,y] of points)g.lineTo(x,y);g.stroke();
  }
  line([130,216],[173,177],[205,177],[246,205]);
  line([190,173],[178,221],[139,276]);line([179,220],[224,247],[242,276]);
  g.lineWidth=10;for(let x=86;x<=310;x+=42)line([x,291],[x-14,307]);
 },0x145cbb);
}

export function makeCrossingVan(parent){
 const root=new T.Group();parent.add(root);root.name='Starbay crossing';
 const truck=new T.Group();root.add(truck);
 const solid=buildLayer(truck,new T.MeshStandardMaterial({vertexColors:true,metalness:.14,roughness:.56}));
 const lights=buildLayer(truck,new T.MeshBasicMaterial({vertexColors:true}));
 const hazardMaterial=new T.MeshBasicMaterial({vertexColors:true});
 const blink=buildLayer(truck,hazardMaterial);
 const {box,add,profile}=solid;
 function panel(mat,x,y,z,w,h,ry=0,parent=truck){
  const item=new T.Mesh(new T.PlaneGeometry(w,h),mat);
  item.position.set(x,y,z);item.rotation.y=ry;parent.add(item);
 }
 // Chassis rails, side underruns and tyres.
 box(black,0,.55,0,1.61,.34,5.72);
 for(const d of [-1,1]){
  box(dark,d*.92,.59,.03,.115,.19,1.95);
  for(const y of [.37,.61])box(alloy,d*.977,y,.02,.066,.083,2.11);
  for(const z of [-.91,.95])box(slate,d*.962,.59,z,.077,.61,.07);
  for(const z of [-1.99,1.62]){
   const wheel=(c,x,r,w)=>add(new T.CylinderGeometry(r,r,w,28),c,d*x,.381,z,0,0,PI/2);
   wheel(black,.932,.381,.24);wheel(0x21232a,1.034,.328,.053);
   wheel(alloy,1.055,.231,.043);wheel(0x475560,1.076,.184,.009);wheel(chrome,1.076,.097,.028);
   for(let k=0;k<8;k++){
    const a=k*PI/4;
    add(new T.CylinderGeometry(.028,.028,.01,8),dark,d*1.081,.381+.14*sin(a),z+.14*cos(a),0,0,PI/2);
   }
   box(slate,d*.929,.349,z+.427,.30,.44,.034);
  }
  box(slate,d*.946,.772,1.62,.26,.093,1.057);
  for(const j of [-1,1])box(slate,d*.946,.652,1.62+j*.501,.26,.084,.31,-j*.98);
 }
 // Cab profile and raised fairing. The cab spans the driver's eye height
 // across its full width, so the near edge does not leak a view of the target.
 profile(cream,[[-2.92,.84],[-2.92,1.43],[-2.81,1.59],[-2.57,2.11],[-2.39,2.24],[-1.13,2.24],[-1.13,.84]],2.15,0,.053);
 profile(cream,[[-2.37,2.24],[-1.72,2.64],[-1.19,2.78],[-1.12,2.78],[-1.12,2.24]],2.034,0,.03);
 box(cream,0,.646,-2.746,2.12,.472,.40);
 box(slate,0,.414,-2.811,2.129,.139,.375);
 box(black,0,.948,-2.98,1.185,.735,.039);
 for(const y of [.695,.885,1.075,1.265])box(alloy,0,y,-3,1.13,.024,.013);
 box(0x173447,0,1.848,-2.726,1.919,.748,.063,.414);
 box(black,0,1.485,-2.904,1.98,.06,.052);
 for(const d of [-1,1]){
  const x=d*1.078;
  profile(0x152a38,[[-2.808,1.555],[-2.549,2.119],[-1.417,2.119],[-1.417,1.416],[-2.329,1.416]],.014,x);
  profile(0x36566a,[[-2.724,1.592],[-2.52,2.065],[-1.481,2.065],[-1.481,1.469],[-2.307,1.469]],.008,d*1.087);
  box(slate,x,1.758,-2.343,.022,.592,.044);
  box(slate,x,1.205,-1.363,.012,1.292,.018);
  box(dark,x,1.274,-1.564,.028,.075,.23);
  box(teal,x,.957,-1.991,.018,.139,1.627);
  // A cab corner deflector reaches the 1.09 × 3 m plan envelope at
  // eye level, keeping sensor rays and rendered sight lines consistent.
  box(cream,d*1.044,1.255,-2.907,.092,.412,.186);
  box(slate,d*1.087,1.245,-2.892,.006,.31,.046);
  box(alloy,d*.919,.577,-1.285,.279,.444,.415);
  for(const y of [.387,.561])box(black,d*.968,y,-1.285,.221,.033,.395);
  box(black,d*.813,.899,-2.969,.418,.265,.049);
  lights.box(0xe3f5fb,d*.813,.935,-2.997,.347,.107,.013);
  blink.box(0xffffff,d*.813,.826,-2.997,.36,.067,.014);
  blink.box(0xffffff,x,1.237,-2.71,.019,.091,.118);
 }
 // Cargo body, full-size decal panels, twin locked doors and retroreflectors.
 const side=livery(false);
 box(teal,0,1.82,.918,2.122,1.978,3.94);
 box(alloy,0,2.812,.918,2.18,.073,4.008);
 box(alloy,0,.81,.918,2.18,.132,4.016);
 panel(livery(true),0,1.823,2.896,2.018,1.897);
 box(slate,0,1.825,2.904,.025,1.897,.026);
 box(dark,0,.562,2.853,2.117,.291,.151);
 box(alloy,0,.328,2.9,2.104,.129,.157);
 box(black,0,.558,2.932,.492,.183,.026);
 const plate=placard(320,96,g=>{
  g.fillStyle='#226eb8';g.fillRect(0,0,320,96);g.fillStyle='white';
  g.strokeStyle='white';g.lineWidth=3;g.strokeRect(5,5,310,86);
  g.font='bold 65px Arial';g.textAlign='center';g.fillText('RL · 207',160,72);
 },0x226eb8);
 panel(plate,0,.558,2.951,.44,.131);
 panel(plate,0,.508,-2.953,.44,.131,PI);
 for(const d of [-1,1]){
  panel(side,d*1.067,1.823,.918,3.886,1.897,d*PI/2);
  for(const z of [-1.042,2.883])box(chrome,d*1.025,1.822,z,.126,1.94,.085);
  for(const z of [-.928,.94,2.77])lights.box(0xffa339,d*1.091,.814,z,.018,.061,.13);
  box(chrome,d*.212,1.821,2.934,.026,1.829,.029);
  for(const y of [1.058,1.73,2.589]){
   box(slate,d*.212,y,2.943,.057,.048,.043);
   box(chrome,d*.949,y,2.931,.20,.062,.034);
   box(slate,d*.997,y,2.943,.042,.093,.043);
  }
  box(slate,d*.359,1.298,2.951,.204,.099,.043);
  box(chrome,d*.328,1.315,2.975,.232,.042,.022);
  lights.box(0xff3929,d*.979,2.782,2.929,.105,.065,.032);
  lights.box(0xff3120,d*.697,.574,2.947,.322,.115,.055);
  blink.box(0xffffff,d*.944,.574,2.947,.135,.132,.053);
  lights.box(0xe8ede8,d*.465,.574,2.947,.072,.107,.036);
  for(let i=0;i<15;i++)lights.box(i%2?0xede6c5:0xeb3b35,d*1.093,.814,-.761+.241*i,.007,.066,.221);
 }
 for(let i=-6;i<=6;i++)lights.box(i%2?0xede6c5:0xeb3b35,.15*i,.808,2.931,.145,.079,.019);
 // Existing centre markings reach 19 mm. Keep crosswalk paint above them.
 const road=buildLayer(root,new T.MeshStandardMaterial({vertexColors:true,roughness:.8}));
 for(let j=0;j<20;j++)road.box(0xf5f1dc,-5.4+.72*(j-9.5),.026,-4.7,.373,.006,2.6);
 const sign=signFace();
 for(const d of [-1,1]){
  const x=-5.4+d*8.2,z=-4.7+d*1.74;
  road.box(alloy,x,1.701,z,.077,3.12,.077);
  road.box(slate,x,.346,z,.154,.411,.154);
  road.box(slate,x,2.949,z,1.09,1.09,.079);
  for(const dir of [-1,1])panel(sign,x,2.949,z+dir*.043,1.049,1.049,dir===1?0:PI,root);
 }
 solid.finish();lights.finish();blink.finish();road.finish();
 return {root,draw(a,t){
  truck.visible=!!a.van;
  root.visible=true;root.position.set(a.x,a.y||0,a.z);
  root.rotation.set(Math.atan(a.grade||0),-a.yaw,0,'YXZ');
  hazardMaterial.color.setHex(Math.floor(t*2.8)%2===0?0xffae15:0x653225);
 }};
}

