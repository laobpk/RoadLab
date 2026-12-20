const $=id=>document.getElementById(id);
const names={works:'施工区',morning:'早高峰',night:'夜间',flip:'Z Flip5 · 1 s',fast:'Z Flip5 · 0.5 s'};
const pc=['works','morning','night'];
export function candidates(rows,name,offline){
 if(!rows?.length)throw Error('记录为空');
 const first=rows[0].receivedNs;
 let prev=-1,end=-1;
 const frames=rows.map((r,i)=>{
   const a=offline?r.time:(r.receivedNs-first)/1e9,b=offline?a+r.pcMs/1000:(r.completedNs-first)/1e9;
   const boxes=r.vehicleBoxes??[];
   if(!Number.isFinite(a+b)||a<=prev||a<0||b<a||b>86400||(!offline&&b<end)||
      (r.imageWidth??640)!==640||(r.imageHeight??360)!==360||!Array.isArray(boxes)||
      !boxes.every(d=>Array.isArray(d)&&d.length>=4&&d.every(Number.isFinite)&&d[2]>d[0]&&d[3]>d[1]))
      throw Error('第 '+(i+1)+' 行时序或 640 × 360 检测框无效');
   const frame={i,a,b,boxes,gap:i?a-prev:0,lag:b-a};prev=a;end=b;return frame;
 });
 const has=frames.some(f=>f.boxes.length),picks=[];
 function best(score,label){
   let f=frames[0];
   for(const v of frames)if(score(v)>score(f))f=v;
   if(picks.some(p=>p.i===f.i))return;
   const cars=[];
   for(const [l,,r,b,conf=1] of [...f.boxes].sort((u,v)=>v[3]-u[3])){
     if(b<169||conf<.35||l<0||r>640||b>360)continue;
     const gap=705/(b-160),x=((l+r)/2-320)*gap/470,lane=Math.round(x/3.6),s=Math.round(gap+4.5);
     if(Math.abs(lane)>1||cars.some(c=>c.lane===lane&&Math.abs(c.s-s)<7))continue;
     cars.push({lane,s,v:14,role:'stay',at:4});
     if(cars.length===12)break;
   }
   let start=f.a,times=[];
   if(!offline){
     // Timing-only logs can include the lead-in to a latency spike.
     if(!has)start=frames.find(r=>r.a>=Math.max(0,Math.min(f.a-5,frames.at(-1).a-20))).a;
     times=frames.filter(r=>r.a>=start&&r.a<=start+20).map(r=>[r.a-start,r.b-start]);
     if(times.length>201)throw Error('20 秒内超过 201 帧，请导入较低频率的日志');
   }
   const base=offline?rows[0].clipStart:0;
   const source={name,kind:offline?'pc':'phone',reason:label(f),start:start+base,time:f.a+base,count:f.boxes.length};
   picks.push({...f,cars,times,source});
 }
 if(has){
   best(f=>f.boxes.length,f=>'车辆候选最多 · '+f.boxes.length+' 框');
   best(f=>f.i?Math.abs(f.boxes.length-frames[f.i-1].boxes.length):0,()=> '相邻帧车数突变');
 }
 best(f=>f.lag,f=>'处理最慢 · '+Math.round(1000*f.lag)+' ms');
 best(f=>f.gap,f=>'最大采样间隔 · '+f.gap.toFixed(2)+' s');
 return picks;
}
export async function setupMining(apply,fail){
 const records=await (await fetch('/records')).json(),sel=$('records');
 for(const k of Object.keys(names))if(records[k])sel.add(new Option(names[k],k));
 let selected,filename='';
 function load(){
   const k=sel.value,idx=pc.indexOf(k),clip=$('clip');
   $('apply').disabled=true;$('picks').replaceChildren();clip.hidden=true;
   if(!k)return;
   try{
    const list=candidates(records[k],names[k]||filename,idx>=0);
    if(idx>=0){clip.src='/clip.mp4';clip.hidden=false}
    for(const f of list){
     const b=document.createElement('button');$('picks').append(b);
     b.textContent=f.source.time.toFixed(2)+' s　'+f.source.reason;
     b.onclick=()=>{
       for(const n of $('picks').children)n.classList.toggle('on',n===b);
       selected=f;
       if(idx>=0)clip.currentTime=idx*30+f.i*.5;
       $('description').textContent=f.boxes.length+' 个候选框 → '+(f.cars.length?f.cars.length+' 辆估算车辆':'使用示例车流')+
         (idx>=0?'。PC 离线检测，仿真用 5 Hz。':'。复用 '+f.times.length+' 帧实测时序，跨度 '+f.times.at(-1)[0].toFixed(1)+' 秒。');
     };
    }
    $('picks').firstChild.click();$('apply').disabled=false;
   }catch(e){fail(e)}
 }
 sel.onchange=load;load();
 $('import').onclick=()=>$('log').click();
 $('log').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;
   try{
    if(file.size>64*1024*1024)throw Error('日志请控制在 64 MB 内');
    const rows=(await file.text()).trim().split(/\r?\n/).filter(l=>l.trim()).map(l=>JSON.parse(l));
    candidates(rows,file.name,false);
    records.user=rows;filename=file.name;
    if(!sel.querySelector('[value=user]'))sel.add(new Option('本地日志','user'));
    sel.value='user';load();
   }catch(e){fail(e)}finally{e.target.value=''}
 };
 $('apply').onclick=()=>apply(sel.value,selected);
}
