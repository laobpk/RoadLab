import {laboratory,limits,validate,measure,rad,markers} from './optics.js';
const $=id=>document.getElementById(id);
const channels=['前','后','左','右'],clone=structuredClone;
const fieldNames=['横向','纵向','高度','偏航','俯角','滚转','视场角','径向 k','暗角'];
const atlas=document.createElement('canvas');atlas.width=atlas.height=1024;
let rig,actual,calib,render,selected=0,physical=true,zoom=false,dirty=false,epoch=0,boxes=null;
const routes={};
let timer;
// Match in the evaluator only. Depth is the nearest surface along the virtual optical axis.
function evaluate(items,corrected){
 const f=routes[$('scene').value].frames[Number($('frame').value)*5],a=actual[selected],c=calib[selected];
 const heading=f[3]+a.yaw*rad,co=Math.cos(heading),si=Math.sin(heading);
 const cx=f[0]+a.right*Math.cos(f[3])+a.forward*Math.sin(f[3]);
 const cs=f[1]-a.right*Math.sin(f[3])+a.forward*Math.cos(f[3]);
 const truth=f[9].map(([x,s,yaw],i)=>{
   const z=(x-cx)*si+(s-cs)*co;
   const delta=yaw-heading;
   const near=z-2.25*Math.abs(Math.cos(delta))-.93*Math.abs(Math.sin(delta));
   const u=320+268.51188*((x-cx)*co-(s-cs)*si)/z;
   return {id:i+1,near,u};
 }).filter(t=>t.near>0&&t.u>0&&t.u<640);
 const used=new Set();
 return items.map(({box,confidence,depth})=>{
   const [l,,r]=box;
   const est=depth==null?null:depth*(corrected?c.height/a.height:1);
   const dx=t=>Math.abs(t.u-(l+r)/2);
   const target=truth.filter(t=>!used.has(t.id)&&dx(t)<(r-l)/2+12).sort((a,b)=>dx(a)-dx(b))[0];
   if(target)used.add(target.id);
   return {confidence,estimate:est,target:target?.id,truth:target?.near,error:target&&est!=null?est-target.near:null};
 });
}
function fail(e){$('error').hidden=false;$('error').textContent=e.message}
async function api(path,payload){
 const r=await fetch('/'+path,payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{});
 if(!r.ok)throw Error(r.status===400?await r.json():'请求失败 '+r.status);
 return r.json();
}
function defaults(){
 actual=validate(rig.lenses.map((l,i)=>({right:l.right,forward:l.forward,height:l.height,yaw:l.angle/rad,pitch:i<2?18:32,roll:0,fov:190,k:-.065,shade:.34})));
 calib=clone(actual);physical=true;
}
function current(){return physical?actual:calib}
function metric(label,v,unit){
 return '<div><small>'+label+'</small><b>'+(Number.isFinite(v)?v.toFixed(2)+' '+unit:'—')+'</b></div>';
}
function drawBoxes(){
 const g=$('detections').getContext('2d');g.clearRect(0,0,640,360);
 if(!boxes)return;
 const list=$('reference').hidden?boxes.corrected:boxes.reference;
 g.font='bold 16px Consolas';g.strokeStyle=g.fillStyle='#63ebc0';g.lineWidth=2;
 for(const {box:[l,t,r,b],confidence} of list){
  g.strokeRect(l,t,r-l,b-t);g.fillText(Math.round(confidence*100)+'%',l,t-4);
 }
}
function drawRaw(){
 const g=$('raw').getContext('2d');
 if(zoom)g.drawImage(atlas,selected%2*512,selected<2?0:512,512,512,0,0,1024,1024);
 else g.drawImage(atlas,0,0);
}
function draw(){
 dirty=false;
 const route=routes[$('scene').value],f=route.frames[Number($('frame').value)*5],w=route.world;
 const [x,s,,yaw]=f;
 const pose={x,s,yaw,bend:w.bend,dashed:w.dashed,world:w,traffic:f[9].map(([x,s,yaw,brake])=>({x,s,yaw,brake})),court:$('scene').value==='pad',tx:0,ts:0,tyaw:0,accel:0,curvature:0,time:$('frame').value/5};
 try{
  render(pose,actual,calib,selected,$('source').checked,[atlas,$('corrected'),$('stitch'),$('reference')]);
  drawRaw();
  const m=measure(actual,calib);
  $('metrics').innerHTML=metric('地面覆盖率',m.coverage,'%')+metric('重投影 RMS',m.pixels,'px')+metric('地面定位 RMS',m.position==null?null:m.position*100,'cm')+metric('重叠区错位 RMS',m.seam==null?null:m.seam*100,'cm');
  $('metrics').title=m.targets+' 个采样点，'+m.valid+' 次有效投影，'+m.lost+' 次无法还原，'+m.overlap+' 对重叠观测';
  $('metrics').dataset.values=JSON.stringify(m);$('stitch').dataset.render=epoch;
  $('infer').disabled=false;$('solve').disabled=!pose.court;
  if($('live').checked)timer=setTimeout(()=>$('infer').click(),350);
 }catch(e){fail(e)}
}
function schedule(){
 clearTimeout(timer);epoch++;boxes=null;drawBoxes();$('infer').disabled=$('solve').disabled=true;$('fit').textContent='';
 $('results').textContent='比较理想相机与鱼眼校正画面的检测框和估计纵深。使用 100° 水平视场，建议选择高速场景。';
 if(!dirty){dirty=true;requestAnimationFrame(draw)}
}
function sync(){
 $('error').hidden=true;
 const matched=JSON.stringify(actual)===JSON.stringify(calib);
 $('state').textContent=matched?'参数一致':'存在偏差';
 $('state').classList.toggle('warn',!matched);
 $('actual').classList.toggle('on',physical);$('calib').classList.toggle('on',!physical);
 $('mount').textContent=rig.lenses[selected].mount;
 $('correctedTitle').textContent=channels[selected]+'视 · '+($('reference').hidden?'校正画面':'理想相机');
 $('help').textContent=physical?'拖动镜头或修改安装值，校正参数保持不变。同步会用模拟安装值覆盖四路校正参数。':'只改校正模型，鱼眼原图保持不变。可观察参数误差对地面拼接的影响。';
 current().forEach((c,i)=>{
   const pin=$('pins').children[i];
   pin.style.left=(50+c.right*10)+'%';pin.style.top=(50-c.forward*100/14)+'%';
   pin.classList.toggle('on',i===selected);
   $('channels').children[i].classList.toggle('on',i===selected);
   $('labels').children[i].classList.toggle('selected',i===selected);
 });
 for(const [k,b] of Object.entries(limits)){
  const v=current()[selected][k];
  $(k).value=v;
  const units=['right','forward','height'].includes(k)?' m':k==='k'||k==='shade'?'':'°';
  $('v-'+k).textContent=v.toFixed(b[2]===10?0:b[2]===.5?2:k==='k'?3:2).replace(/^-0\.00$/,'0.00')+units;
 }
 $('time').textContent=$('scene').value==='pad'?'静态':($('frame').value/5).toFixed(1)+' s';
 schedule();
}
function changeScene(){
 const isPad=$('scene').value==='pad';
 for(const k of ['frame','prev','next'])$(k).disabled=isPad;
 $('frame').value=0;sync();
}
function button(parent,label){
 const el=document.createElement('button');el.textContent=label;$(parent).append(el);return el;
}
function controls(){
 channels.forEach((name,i)=>{
   const pin=button('pins',name),channel=button('channels',name+'视'),label=button('labels','');
   label.innerHTML='<span>0'+(i+1)+'　'+name+'</span>';
   channel.onclick=label.onclick=()=>{selected=i;sync()};
   pin.onpointerdown=e=>{selected=i;pin.setPointerCapture(e.pointerId);sync()};
   pin.onpointermove=e=>{
     if(!pin.hasPointerCapture(e.pointerId))return;
     const rect=$('pad').getBoundingClientRect(),c=current()[i];
     c.right=Math.max(-2,Math.min(2,Math.round(((e.clientX-rect.left)/rect.width-.5)*1000)/100));
     c.forward=Math.max(-3,Math.min(3,Math.round((.5-(e.clientY-rect.top)/rect.height)*1400)/100));sync();
   };
 });
 Object.entries(limits).forEach(([k,[min,max,step]],i)=>{
  const label=document.createElement('label');label.textContent=fieldNames[i];
  const el=document.createElement(k==='fov'?'select':'input');el.id=k;
  if(k==='fov')for(const v of [180,190,200])el.add(new Option(v+'°',v));
  else Object.assign(el,{type:'range',min,max,step});
  const out=document.createElement('output');out.id='v-'+k;
  el.oninput=()=>{current()[selected][k]=Number(el.value);sync()};
  label.append(el,out);$('fields').append(label);
 });
 $('focus').onclick=()=>{zoom=!zoom;$('views').classList.toggle('zoom',zoom);$('focus').textContent=zoom?'四路原图':'放大所选';drawRaw()};
 $('ideal').onclick=()=>{
  $('reference').hidden=!$('reference').hidden;$('corrected').hidden=!$('reference').hidden;
  $('ideal').textContent=$('reference').hidden?'查看理想相机':'返回校正画面';
  $('correctedTitle').textContent=channels[selected]+'视 · '+($('reference').hidden?'校正画面':'理想相机');drawBoxes();
 };
 $('actual').onclick=()=>{physical=true;sync()};
 $('calib').onclick=()=>{physical=false;sync()};
 $('sync').onclick=()=>{calib=clone(actual);sync()};
 $('offset').onclick=()=>{physical=false;calib[selected].yaw=actual[selected].yaw+(actual[selected].yaw>220?-5:5);sync()};
 $('reset').onclick=()=>{defaults();selected=0;$('source').checked=false;changeScene()};
 $('scene').onchange=changeScene;
 $('frame').oninput=sync;
 $('prev').onclick=()=>{$('frame').stepDown();sync()};
 $('next').onclick=()=>{$('frame').stepUp();sync()};
 $('source').onchange=sync;
 $('save').onclick=()=>{
   const doc={version:1,model:'equidistant-cubic',units:'m,deg',order:['front','rear','left','right'],calibrated:false,actual,calib};
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
   a.download='RoadLab-lenses.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 };
 $('open').onclick=()=>$('file').click();
 $('file').onchange=async e=>{
   try{
    const f=e.target.files[0];if(!f)return;
    if(f.size>65536)throw Error('参数文件过大');
    const d=JSON.parse(await f.text());
    if(d.version!==1||d.units!=='m,deg'||d.model!=='equidistant-cubic'||d.order?.join()!=='front,rear,left,right')throw Error('请导入本实验室导出的四路参数');
    const a=validate(d.actual),c=validate(d.calib);actual=a;calib=c;sync();
   }catch(err){fail(err)}finally{e.target.value=''}
 };
 $('solve').onclick=async()=>{
   const token=epoch;$('solve').disabled=true;$('fit').textContent='正在匹配靶点…';
   try{
    const image=document.createElement('canvas');image.width=image.height=512;
    image.getContext('2d').drawImage(atlas,selected%2*512,selected<2?0:512,512,512,0,0,512,512);
    const result=await api('lens/solve',{image:image.toDataURL().split(',')[1],lens:calib[selected],points:markers()});
    if(token!==epoch)return;
    Object.assign(calib[selected],result.mount);physical=false;sync();
    $('fit').textContent=result.count+' 个靶点　残差 '+result.before.toFixed(2)+' → '+result.after.toFixed(2)+' px';
   }catch(e){if(token===epoch){$('fit').textContent='';fail(e)}}finally{if(token===epoch)$('solve').disabled=false}
 };
 $('live').onchange=()=>{clearTimeout(timer);if($('live').checked)$('infer').click()};
 $('infer').onclick=async()=>{
   clearTimeout(timer);
   const token=epoch;$('infer').disabled=true;$('results').textContent='正在本机运行 YOLOP…';
   try{
    const images=['reference','corrected'].map(k=>$(k).toDataURL().split(',')[1]);
    const res=await api('lens/infer',{images,height:actual[selected].height});
    if(epoch!==token)return;
    boxes=res;drawBoxes();
    const score={reference:evaluate(res.reference,false),corrected:evaluate(res.corrected,true)};
    $('results').dataset.score=JSON.stringify(score);
    const summary=list=>list.length+' 个车辆框　'+list.map(q=>(q.target?'#'+q.target:'未配对')+' · '+Math.round(q.confidence*100)+'% · '+(q.estimate==null?'不可估距':q.estimate.toFixed(2)+' m')+(q.error==null?'':'（真值 '+q.truth.toFixed(2)+' m，误差 '+q.error.toFixed(2)+' m）')).join('　');
    $('results').textContent='理想相机　'+summary(score.reference)+'\n校正画面　'+summary(score.corrected)+'\n按图像横向位置近似配对，估计纵深与车辆外接矩形最近点对照。遮挡或重叠时可能误配。';
   }catch(e){if(epoch===token){fail(e);$('results').textContent='推理失败，请检查本地模型。'}}finally{if(epoch===token)$('infer').disabled=false}
 };
}
async function boot(){
 rig=await api('rig.json');
 const pad={bend:0,dashed:true,speed:8,cars:[]};
 const traffic={bend:2,dashed:true,speed:14,cars:[[0,16,13],[1,9,12],[-1,-9,18],[0,-19,14],[1,-6,14]].map(([lane,s,v])=>({lane,s,v,role:'stay'}))};
 for(const [name,world] of [['pad',pad],['traffic',traffic]])routes[name]=await api('studio',{world,policy:'follow'});
 try{
   const w=JSON.parse(localStorage.getItem('roadlab.studio')||'null')?.world;
   if(w){routes.editor=await api('studio',{world:w,policy:'plan'});$('scene').add(new Option('03　编辑器当前场景','editor'))}
 }catch{}
 if(routes[location.hash.slice(1)])$('scene').value=location.hash.slice(1);
 render=laboratory();defaults();controls();changeScene();
}
boot().catch(fail);
