// Plan view, centered on the body, nose up. All paths share a 100 × 250
// coordinate system. Cache the fixed contours, never screen-sized bitmaps.
const contours=new Map();
function shape(d){
 let path=contours.get(d);
 if(!path){path=new Path2D(d);contours.set(d,path)}
 return path;
}
const colors={
 ego:  ['#b4400d','#ff6d13','#ffad47','#ff821a','#fc6510','#94340e'],
 suv:  ['#116083','#16b3dc','#78edff','#32d2ee','#08a9d1','#064967'],
 queue:['#996525','#edb54c','#ffe7a0','#f6cd68','#e9b34c','#896024'],
 other:['#263848','#55718a','#91a9bc','#647f97','#456279','#1b2f3e']
};
const sedan='M0-125 Q26-125 39-120 C48-116 50-103 50-82 L48-46 L48 47 Q52 96 46 110 Q44 121 31 123 Q0 127-31 123 Q-44 121-46 110 Q-52 96-48 47 L-48-46 L-50-82 Q-50-115-39-120 Q-26-125 0-125Z';
const suv='M0-125 Q28-125 41-121 Q50-118 50-97 L50-70 L48-40 L48 46 L50 73 L49 104 Q49 122 37 123 Q0 127-37 123 Q-49 122-49 104 L-50 73 L-48 46 L-48-40 L-50-70 L-50-97 Q-50-118-41-121 Q-28-125 0-125Z';
const glass='M-40-55 Q0-69 40-55 Q44-50 43-25 L42 44 Q42 61 32 86 Q0 95-32 86 Q-42 61-42 44 L-43-25 Q-44-50-40-55Z';
const tallGlass='M-41-51 Q0-63 41-51 Q45-46 44-17 L43 67 L39 101 Q0 111-39 101 L-43 67 L-44-17 Q-45-46-41-51Z';
const roof='M-34-14 Q0-22 34-14 Q39 17 34 54 Q0 63-34 54 Q-39 17-34-14Z';
const tallRoof='M-36-16 Q0-23 36-16 Q39 28 36 80 Q0 84-36 80 Q-39 28-36-16Z';

export function drawSplitCar(g,{x,y,yaw=0,w,h,kind,brake=false,signal=0,lights=false}){
 const sport=kind==='ego',tall=kind==='suv',body=tall?suv:sedan;
 const palette=colors[kind]||colors.other;
 function fade(x1,y1,x2,y2,stops){
  const f=g.createLinearGradient(x1,y1,x2,y2);
  stops.forEach((c,i)=>f.addColorStop(i/(stops.length-1),c));
  return f;
 }
 function fill(d,color){g.fillStyle=color;g.fill(shape(d))}
 function line(d,color,width){g.strokeStyle=color;g.lineWidth=width;g.stroke(shape(d))}
 g.save();
 g.translate(x,y);g.rotate(yaw);g.scale(w/100,h/250);
 g.lineCap='round';g.lineJoin='round';g.setLineDash([]);
 // Two tight layers of contact shadow stay legible when zoomed out.
 g.save();g.translate(3,5);
 fill(body,'#020a1699');line(body,'#020a163b',7);
 g.restore();
 const enamel=fade(-50,0,50,0,palette);
 fill(body,enamel);
 line(body,'#091523bf',2);
 line('M-48-76 Q-50-115-38-119 Q0-129 38-119 Q45-116 46-108','#fff9de99',1.9);
 fill('M-29-116 Q0-122 29-116 L36-62 Q0-76-36-62Z',
  fade(0,-116,0,-62,['#fffbd627','#ffffff09','#07152532']));
 fill('M-19-123 L19-123 L16-119 Q0-117-16-119Z','#17212b');

 // Curved greenhouse, sky on the windscreen, dark glass under the roof.
 fill(tall?tallGlass:glass,'#091520');
 fill(tall?'M-39-49 Q0-60 39-49 L33-20 Q0-27-33-20Z':
           'M-38-53 Q0-65 38-53 L32-18 Q0-26-32-18Z',
  fade(-21,-59,-7,-15,['#6589a0','#355269','#102230']));
 fill('M-34-49 Q-15-54 9-53 L-26-25 L-32-24Z','#c4e9ff23');
 fill(tall?'M-35 82 Q0 87 35 82 L34 98 Q0 105-34 98Z':
           'M-31 57 Q0 64 31 57 L29 84 Q0 92-29 84Z',
  fade(0,56,0,101,['#152736','#3d596e','#203749']));
 const top=tall?tallRoof:roof;
 fill(top,sport?fade(-35,0,35,0,['#0b141e','#283848','#101b27','#050d14']):enamel);
 line(top,'#070f1999',1.6);
 if(sport||tall){
  fill('M-28-10 Q0-15 28-10 L28 42 Q0 46-28 42Z','#091420');
  fill('M-26-8 Q0-13 26-8 L26 13 L-26 13Z','#1c3040');
  fill('M-26-8 Q-9-11 10-10 L-26 25Z','#8ab4d233');
 }
 if(sport){
  fill('M-34 96 L-24 96 L-24 104 L24 104 L24 96 L34 96 L34 105 L43 105 L43 114 L-43 114 L-43 105 L-34 105Z','#09131e');
  line('M-41 106 Q0 110 41 106','#607381',1.6);
  line('M-34 118 Q0 123 34 118','#401222',4);
  line('M-33 118 Q0 123 33 118',brake?'#ff4135':'#d53425',2);
 }
 if(brake)line(tall?'M-13 83H13':'M-13 86H13','#ff3926',3.5);
 for(const side of [-1,1]){
  g.save();g.scale(side,1);
  const blink=signal===side;
  line('M25-111 L33-68','#fff7d264',1.7);
  line('M45-70 L45 55',side<0?'#fffde2a6':'#02101c33',2);
  fill('M36-37 L41-45 L41 3 L38 3Z M38 9 L41 9 L39 51 L37 53Z','#4b687d');
  fill('M40-39 Q50-45 52-37 L52-32 L41-32Z','#0a1926');
  line('M44-39 L50-38',blink?'#ffbc38':'#688599',2.4);
  if(tall)line('M34-10 Q37 24 34 76','#dcf9ffcc',2.5);
  // A narrow running light for the 03, a broader cluster on the SUV.
  const head=sport?'M34-114 L37-98':tall?'M25-117 L40-115 L45-106':'M23-117 L40-112';
  line(head,'#142838',sport?7:8);
  line(head,blink?'#ffc131':lights?'#ffffee':'#e0f5fa',sport?3.6:4.8);
  if(sport)line('M41-110 L43-100','#faffff',1.7);
  const tail=tall?'M25 117 L41 115 L46 107':'M23 119 L39 116 L44 110';
  line(tail,'#541827',7.6);
  if(brake)line(tail,'#ff382454',12);
  line(tail,brake?'#ff3928':'#e64034',brake?6.2:3.8);
  if(brake)line(tail,'#ffc4a2',1.8);
  if(blink)line('M38 115 L44 109','#ffca38',5.5);
  g.restore();
 }
 g.restore();
}
