import * as T from './three.js';

// A cabin drawn after the road. Its own projection keeps the real dashboard
// outside of the sensor image and makes wheel size independent of render scale.
const {sin,cos,PI,abs,min,max,round}=Math;
const clip=(v,a,b)=>max(a,min(b,v));
const teal='#64f9d7',white='#f1fbff',muted='#9bb3c7',amber='#ffab62';
function display(w,h,alpha=false){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
 const ctx=canvas.getContext('2d',{alpha});
 return {ctx,texture,
  text(value,x,y,size,color=white,weight=600,align='center',width=w){
   ctx.fillStyle=color;ctx.font=weight+' '+size+'px "Segoe UI", "Microsoft YaHei", sans-serif';
   ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(value,x,y,width);
  },
  line(points,color,width){
   ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
   for(const [x,y] of points)ctx.lineTo(x,y);
   ctx.stroke();
  }
 };
}

function instruments(){
 const dial=display(880,280),nav=display(600,224),hud=display(384,112,true);
 let stage=0,last=-1,navKey='',dialKey='',hudKey='';
 function draw(trip){
  const car=trip.car,v=abs(car.v),time=trip.time||0;
  const reverse=car.gear<0;
  // The 2025 dial, audio and drivetrain read the same crankshaft speed.
  const limits=[10,17,25,34];
  if(last<0||time<last||time-last>1||reverse)stage=0;
  while(stage<4&&v>limits[stage])stage++;
  while(stage>0&&v<limits[stage-1]-2)stage--;
  last=time;
  const dct=car.modelId==='2025',selected=reverse?'R':'D'+(dct?car.driveGear:stage+1);
  const rpm=dct?round(car.rpm/10)*10:round((28+v*[10,6.1,4.2,3.2,2.5][stage]+7*clip(car.accel/4,0,1))*3)*10;
  const speed=round(v*3.6),limit=round((trip.limit||0)*3.6);
  const label=speed+'/'+selected;
  if(hudKey!==label){
   hudKey=label;
   const {ctx:c,line,text,texture}=hud;
   c.clearRect(0,0,384,112);
   c.shadowColor='#00080d';c.shadowBlur=10;
   text(speed,182,50,92,'#d4ffff',700);
   text('km/h',283,70,31,'#d4ffff',600,'left');
   text(dct?selected:reverse?'R':'D',56,62,41,reverse?amber:teal);
   line([[25,106],[344,106]],teal,3);
   texture.needsUpdate=true;
  }
  const turn=trip.laneMove||((trip.next?.s-trip.s)<43&&trip.next?.action);
  const blinker=(turn==='left'||turn==='right')&&time%1<.5?turn:'';
  const key=[rpm,speed,selected,limit,trip.auto,blinker,trip.red].join('/');
  if(key!==dialKey){
   dialKey=key;
   const {ctx:c,line,text,texture}=dial;
   const gradient=c.createLinearGradient(0,0,0,280);
   gradient.addColorStop(0,'#111e2d');gradient.addColorStop(1,'#030710');
   c.fillStyle=gradient;c.fillRect(0,0,880,280);
   // A stepped tachometer along the top of the binnacle.
   for(let i=0;i<48;i++){
    const x=158+i*11.75,y=29+35*Math.pow((i-23.5)/23.5,2);
    const lit=i<rpm/125;
    line([[x,y],[x-3,y+18]],lit?(i>=35?'#ff7364':i>=27?amber:teal):i>39?'#632e37':'#364961',8);
   }
   text(speed,440,133,143,limit&&speed>limit+2?amber:white,700);
   text('km/h',440,224,33,muted);
   text(selected,250,130,63,reverse?amber:white,700);
   text(rpm,249,193,34,white);
   text('r/min',249,233,26,muted,500);
   if(limit){
    c.beginPath();c.arc(624,140,44,0,2*PI);c.lineWidth=10;
    c.strokeStyle='#ff5a4e';c.fillStyle='#f2f4f7';c.fill();c.stroke();
    text(limit,624,139,40,'#07111b',800);
   }
   text(trip.auto?'AUTO':'MANUAL',624,224,29,trip.auto?teal:muted);
   for(const d of [-1,1]){
    const x=440+d*318,y=160,active=blinker===(d>0?'right':'left');
    line([[x-d*23,y],[x+d*16,y]],active?teal:'#1c2c3e',12);
    line([[x-d*4,y-23],[x+d*19,y],[x-d*4,y+23]],active?teal:'#1c2c3e',10);
   }
   if(trip.red)line([[348,260],[532,260]],'#ff5e4e',7);
   texture.needsUpdate=true;
  }
  const place=trip.net?.places?.find(p=>p.node===trip.goal)?.name||
    trip.net?.express?.stops?.find(p=>p.node===trip.goal)?.name||'山海环线';
  const meters=max(0,round(trip.remaining||0)),dist=meters>999?(meters/1000).toFixed(1)+' km':meters+' m';
  const altitude=round(car.y||0),grade=(100*(car.grade||0)).toFixed(1),action=trip.action||'巡航';
  const state=[place,dist,altitude,grade,action,trip.wet].join('/');
  if(state!==navKey){
   navKey=state;
   const {ctx:c,line,text,texture}=nav;
   c.fillStyle='#08101c';c.fillRect(0,0,600,224);
   c.fillStyle='#142637';c.fillRect(0,0,600,6);
   line([[22,140],[578,140]],'#2b3d50',2);
   line([[22,3],[150,3]],teal,6);
   text('ROADLAB     /     NAV',30,35,24,teal,650,'left');
   text(place,27,93,50,white,650,'left',325);
   text(dist,572,92,40,white,600,'right');
   text(action,29,181,34,trip.red?amber:teal,600,'left',230);
   text(altitude+' m   /   '+grade+'%',572,181,32,muted,500,'right',270);
   texture.needsUpdate=true;
  }
 }
 return {dial:dial.texture,nav:nav.texture,hud:hud.texture,draw};
}

export function createCockpit(renderer){
 const scene=new T.Scene(),distance=2.3;
 const camera=new T.PerspectiveCamera(2*Math.atan(1/distance)*180/PI,1,.08,8);
 camera.position.z=distance;
 const cabin=new T.Group();scene.add(cabin);
 const sky=new T.HemisphereLight(0xfdf4e6,0x788395,1.43),sun=new T.DirectionalLight(0xffdfaf,2.5);
 sun.position.set(-.35,.83,.48);scene.add(sky,sun);
 const screen=instruments();
 function material(color,shine=12,specular=0x292e35){
  return new T.MeshPhongMaterial({color,shininess:shine,specular,side:T.DoubleSide});
 }
 const leather=material(0x191c20,18,0x34353b),rubber=material(0x10141a,9,0x101115);
 const dashboard=material(0x242b31,15,0x212427),graphite=material(0x3e4750,27);
 // Fine leather grain follows the moving rim instead of sticking to the camera.
 const grain=document.createElement('canvas');grain.width=grain.height=128;
 const pen=grain.getContext('2d'),pixels=pen.createImageData(128,128);
 for(let k=0;k<128*128;k++){
  const tone=219+round(16*(1+sin(k*131.8)*cos(k*57.197)));
  pixels.data.set([tone,tone,tone,255],k*4);
 }
 pen.putImageData(pixels,0,0);
 const hide=new T.CanvasTexture(grain);hide.wrapS=hide.wrapT=T.RepeatWrapping;hide.repeat.set(10,1.2);
 leather.map=hide;leather.bumpMap=hide;leather.bumpScale=.00054;
 const alloy=material(0xa7b1b9,60,0x697788),brushed=material(0x596673,39);
 const shade=material(0x090d14,28,0x101011),accent=material(0xe77538);
 const ambient=new T.MeshBasicMaterial({color:0x46dbc0});
 const volume=(parent,g,m,x=0,y=0,z=0)=>{
  const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
 };
 const boxGeometry=new T.BoxGeometry(1,1,1);
 function box(parent,m,x,y,z,w,h,d){
  const obj=volume(parent,boxGeometry,m,x,y,z);obj.scale.set(w,h,d);return obj;
 }
 function panel(parent,m,x,y,z,w,h,r,depth){
  const shape=new T.Shape(),a=w/2,b=h/2;
  shape.moveTo(-a+r,-b);shape.lineTo(a-r,-b);shape.quadraticCurveTo(a,-b,a,-b+r);
  shape.lineTo(a,b-r);shape.quadraticCurveTo(a,b,a-r,b);shape.lineTo(-a+r,b);
  shape.quadraticCurveTo(-a,b,-a,b-r);shape.lineTo(-a,-b+r);shape.quadraticCurveTo(-a,-b,-a+r,-b);
  return volume(parent,new T.ExtrudeGeometry(shape,{depth,bevelSegments:2,steps:1,
   bevelSize:.004,bevelThickness:.003,curveSegments:4}),m,x,y,z-depth);
 }
 const scaleAt=z=>1-z/distance;
 function layer(z,x,y){
  const group=new T.Group(),s=scaleAt(z);
  group.position.set(x*s,y*s,z);group.scale.setScalar(s);cabin.add(group);return group;
 }
 // Cross-sections of a sculpted dashboard. Each row defines a visible
 // contour and its depth from the windshield, with an actual rolled lip.
 const shell=new T.Group();cabin.add(shell);
 function ribbon(rows,mat,sample,segments=44){
  const positions=[],triangles=[];
  for(let k=0;k<=segments;k++)for(let j=0;j<rows.length;j++){
   const V=positions.length/3,m=rows.length;
   const [x,y,z]=sample(k/segments,...rows[j]);
   positions.push(x*scaleAt(z),y*scaleAt(z),z);
   if(j&&k)triangles.push(V-m-1,V-m,V,V-m-1,V,V-1);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(triangles);g.computeVertexNormals();
  volume(shell,g,mat);
 }
 const contour=(t,y,z,weight=1)=>{
  const x=2.16*t-1.08;
  const hump=.093*Math.exp(-Math.pow((x+.148)/.297,4));
  return [x,y+weight*(hump+.046*x*x),z+.074*x*x];
 };
 ribbon([[-.592,-1.08],[-.584,-.71],[-.614,-.36],[-.639,-.23]],dashboard,contour);
 ribbon([[-.639,-.23],[-.649,-.20],[-.704,-.16]],leather,contour);
 ribbon([[-.704,-.16],[-.714,-.15]],graphite,contour);
 ribbon([[-.714,-.15],[-.793,-.114]],rubber,contour);
 ribbon([[-.793,-.114],[-.797,-.102]],ambient,contour);
 ribbon([[-.797,-.102],[-.816,-.09]],brushed,contour);
 ribbon([[-.816,-.09],[-.853,-.09],[-.92,-.2],[-1.38,-.44]],dashboard,contour);
 for(const d of [-1,1]){
  const pillar=(t,width,z)=>{
   const u=t*1.91-.12;
   return [d*(.883+width+.182*u+.032*u*u),-.61+u,z-.52*u];
  };
  ribbon([[-.022,-.61],[-.015,-.43],[.002,-.31]],rubber,pillar,14);
  ribbon([[.002,-.31],[.021,-.232],[.054,-.216],[.088,-.248]],dashboard,pillar,14);
  ribbon([[.088,-.248],[.094,-.309]],graphite,pillar,14);
  ribbon([[.094,-.309],[.123,-.52]],rubber,pillar,14);
 }

 const dash=layer(.085,0,-.725);
 panel(dash,graphite,0,0,-.046,1.09,.35,.076,.076);
 panel(dash,rubber,0,.007,-.021,1.065,.33,.072,.084);
 panel(dash,shade,0,.002,-.008,.957,.286,.046,.084);
 const dialMaterial=new T.MeshBasicMaterial({map:screen.dial});
 const navMaterial=new T.MeshBasicMaterial({map:screen.nav});
 volume(dash,new T.PlaneGeometry(.852,.266),dialMaterial);
 const hudMat=new T.MeshBasicMaterial({map:screen.hud,transparent:true,depthWrite:false});
 const windshield=volume(cabin,new T.PlaneGeometry(.333,.097),hudMat,0,-.348,0);
 const consolePanel=layer(.052,0,-.823);
 panel(consolePanel,brushed,0,0,-.037,.717,.333,.043,.087);
 panel(consolePanel,rubber,0,0,-.02,.698,.319,.041,.097);
 panel(consolePanel,shade,0,0,-.008,.65,.269,.025,.064);
 volume(consolePanel,new T.PlaneGeometry(.62,.243),navMaterial);
 for(let i=-4;i<=4;i++)box(consolePanel,i===0?alloy:graphite,i*.064,-.142,.002,.035,.007,.008);
 const vent=layer(.025,0,-.755);
 panel(vent,brushed,0,0,-.038,.4,.193,.064,.061);
 panel(vent,shade,0,0,-.022,.387,.178,.059,.064);
 for(let i=-2;i<=2;i++)box(vent,graphite,0,i*.028,-.007,.33,.009,.018);
 box(vent,alloy,.033,.002,.005,.1,.018,.017);
 // Wheel rotates inside a slightly tilted fixed steering column.
 const column=layer(.69,0,-1.023);
 column.rotation.x=-.139;
 const wheel=new T.Group();wheel.name='steeringWheel';column.add(wheel);
 const rim=(r,tube,mat,from=0,arc=2*PI,z=0)=>{
  const obj=volume(wheel,new T.TorusGeometry(r,tube,12,max(6,round(88*arc/(2*PI))),arc),mat,0,0,z);
  obj.rotation.z=from;return obj;
 };
 rim(.518,.052,leather);
 rim(.475,.004,brushed,0,2*PI,.031);
 rim(.518,.0538,accent,PI/2-.047,.094);
 for(const d of [-1,1]){
  rim(.517,.057,rubber,d>0?-.47:PI-.54,1.01);
  rim(.518,.055,graphite,PI/2+d*.58-.017,.034);
  rim(.516,.054,alloy,PI/2+d*.064-.006,.012);
  const spoke=panel(wheel,leather,d*.317,-.047,.045,.365,.153,.055,.075);
  spoke.rotation.z=d*.11;
  const tip=panel(wheel,brushed,d*.334,-.058,.052,.255,.105,.029,.026);
  tip.rotation.z=d*.13;
  const pad=panel(wheel,rubber,d*.333,-.045,.064,.195,.08,.021,.026);
  pad.rotation.z=d*.13;
  for(let i=-1;i<=1;i++){
   box(wheel,i===0?alloy:graphite,d*(.33+i*.053),-.045+d*i*.004,.077,.026,.013,.012);
  }
 }
 panel(wheel,graphite,0,-.268,.035,.159,.396,.063,.086);
 panel(wheel,leather,0,0,.078,.416,.355,.12,.102);
 panel(wheel,rubber,0,0,.09,.361,.291,.114,.07);
 for(const d of [-1,1]){
  box(wheel,alloy,d*.041,.006,.099,.018,.084,.007).rotation.z=d*.334;
 }
 box(wheel,ambient,0,.012,.101,.009,.032,.008);
 const size=new T.Vector2(),priorTint=new T.Color();
 const light={
  day:[0xdbedff,1.88,2.23],sunset:[0xffdfc3,1.88,2.23],night:[0x668fcb,.74,.52],
  damp:[0xdbedff,1.88,1.43],rain:[0xc4ddff,1.44,.77],storm:[0xc4ddff,1.15,.48],water:[0xc4ddff,.92,.25]
 };
 function draw(trip,transition){
  const c=trip.car,t=trip.time||0,night=trip.weather==='night'||trip.weather==='wetnight';
  const warm=trip.weather==='sunset'||!trip.weather;
  renderer.getSize(size);
  const a=size.x/max(1,size.y);
  if(a!==camera.aspect){
   camera.aspect=a;camera.updateProjectionMatrix();
  }
  shell.scale.x=a;
  const compact=clip(a/1.5,.59,1),center=a<1.13?0:-.148*a;
  for(const item of [column,dash]){
   const s=scaleAt(item.position.z);
   item.position.x=center*s;item.scale.setScalar(s*compact);
  }
  column.position.y=scaleAt(.69)*(-.484-.539*compact);
  dash.position.y=scaleAt(.085)*(-.512-.213*compact);
  consolePanel.position.x=max(.435*a,center+.947)*scaleAt(.052);
  consolePanel.visible=a>1.44;
  vent.position.x=-.705*a*scaleAt(.025);vent.visible=a>1.47;
  const degrees=Number.isFinite(c.handwheelDeg)?c.handwheelDeg:
   clip(c.steer/.62,-1,1)*(c.modelId==='2025'?540:450);
  wheel.rotation.z=-degrees*PI/180;
  // During large inputs the steering spokes cross the speedometer.
  // Project just speed and direction in the lower windshield while turning.
  windshield.position.x=center;hudMat.opacity=clip((abs(c.steer)-.035)*25,0,.94);
  windshield.visible=hudMat.opacity>0;
  // The view already follows the sprung mass. The dash moves only by the
  // smaller residual motion between that mounting point and the driver's eye.
  const surface=c.wheelHeight||c.wheelRoad,travel=c.wheelTravel;
  const vibration=clip(abs(c.v)/29,0,1);
  const lift=surface?((surface[0]||0)+(surface[1]||0))*.5:0;
  const rebound=travel?((travel[0]||0)+(travel[1]||0)-(travel[2]||0)-(travel[3]||0))*.25:0;
  const ripple=surface?lift*.092:vibration*(.0011*sin(t*14)+.00085*cos(t*31));
  cabin.rotation.z=clip((c.roll||0)*.26,-.021,.021);
  cabin.position.x=clip((c.lateral||0)*.0017,-.013,.013);
  cabin.position.y=clip((c.pitch||0)*.18+(c.heave||0)*.12+rebound*.052+ripple,-.018,.018);
  const [tint,diffuse,direct]=night?light.night:light[trip.weather]||(trip.wet?light.rain:warm?light.sunset:light.day);
  sky.color.setHex(tint);sky.intensity=diffuse;sun.intensity=direct;
  if(transition){
   const [prevTint,prevDiffuse,prevDirect]=light[transition.from],a=1-transition.amount;
   sky.color.lerp(priorTint.setHex(prevTint),a);
   sky.intensity+=(prevDiffuse-diffuse)*a;sun.intensity+=(prevDirect-direct)*a;
  }
  sun.color.setHex(night?0x81c3ff:warm?0xffd09c:0xfff6e8);
  sun.position.x=.81*sin(c.yaw-.32);
  ambient.color.setHex(night?0x27c8b2:0x258e87);
  dialMaterial.color.setScalar(night?.64:1);navMaterial.color.copy(dialMaterial.color);
  screen.draw(trip);
  const saved=renderer.autoClear;
  try{
   renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,camera);
  }finally{renderer.autoClear=saved}
 }
 return {draw};
}

