"""RoadLab joint driving. Only rasterisation and the post-run scorer use actor poses."""
import ctypes as C
import math, json, statistics, time, hashlib
from engine import DLL,D,P,CAMERA,FIELDS,prepare,num
from vision import Perception,renderer,encode_log
from lane_lab import evaluate

def traffic(t,amp,event):
    if event=='solo':return []
    def actor(s,v,offset=0,drift=0,brake=False):
        dx=amp/38*math.sin(s/38)+drift/v
        return dict(x=amp*(1-math.cos(s/38))+offset,s=s,v=v,yaw=math.atan(dx),brake=brake)
    if event=='brake':
        q=min(2.,max(0.,t-5))
        r=min(4.,max(0.,t-11))
        s=32+14*t-4*q*(t-5-q/2)+2*r*(t-11-r/2)
        lead=actor(s,14-4*q+2*r,brake=5<=t<7)
    else:
        v=14.5 if event=='merge' else 12
        lead=actor(34+v*t,v)
    u=min(1.,max(0.,(t-3)/3)) if event=='merge' else 0
    lane=3.6*(1-u*u*(3-2*u))
    blue=actor(26+(13 if event=='merge' else 14)*t,13 if event=='merge' else 14,lane,-7.2*u*(1-u))
    return [lead,blue]

def transform(x,z,delta):
    dx,dz,_,turn=delta
    c,h=math.cos(turn),math.sin(turn)
    x-=dx; z+=2.25-dz
    return c*x-h*z,h*x+c*z-2.25

def at(c,z):
    return c[0]+z*(c[1]+z*c[2])

class LaneMemory:
    """Always associate to the previously observed corridor, even across the optical axis."""
    def __init__(self):
        self.c=None
        self.last=None

    def update(self,t,runs,delta):
        import numpy as np
        if self.c is not None:
            pts=[transform(at(self.c,z),z,delta) for z in range(2,31,2)]
            x,z=np.array(pts).T
            self.c=np.polynomial.polynomial.polyfit(z,x,2).tolist()
        if self.last is not None and t-self.last>1.55:
            # Identity lost. Do not silently re-anchor on a different lane.
            return None,'lost'
        rows={}
        for y,l,r in zip(runs[::3],runs[1::3],runs[2::3]):
            if 186<=y<=315 and 0<(r-l)*1.5/(y-160)<.55:
                rows.setdefault(y,[]).append(((l+r)/2-320)*1.5/(y-160))
        pts=[]
        for y in sorted(rows,reverse=True):
            z=705/(y-160)
            pairs=[((l+r)/2,r-l) for l in rows[y] for r in rows[y] if 3.12<r-l<4.15]
            if not pairs:continue
            expected=at(self.c,z) if self.c else 0
            pred=pts[-1][1] if pts else expected
            x,w=min(pairs,key=lambda p:abs(p[0]-pred)+.45*abs(p[1]-3.6))
            if self.c and z<13 and abs(x-expected)>1.15:continue
            if pts and abs(x-pred)>.28+.4*(z-pts[-1][0]):continue
            if not pts and (abs(x-expected)>1.4 or z>13):continue
            pts.append((z,x,w))
        a=np.array(pts)
        for _ in range(2):
            if len(a)<5 or a[-1,0]-a[0,0]<5.5 or a[-1,0]<12:return None,'sparse'
            z,x=a[:,:2].T
            coef=np.polynomial.polynomial.polyfit(z,x,2,w=np.sqrt(z))
            residual=np.abs(np.polynomial.polynomial.polyval(z,coef)-x)
            a=a[residual<.19]
        c=coef.tolist()
        if len(a)<5 or abs(c[2])>.016 or not np.isfinite(coef).all():return None,'unstable'
        if self.c and max(abs(at(self.c,z)-at(c,z)) for z in (5,9))>1.25:return None,'jump'
        status='tracked' if self.c else 'acquired'
        self.c=c;self.last=t
        return dict(coeff=c,pairs=len(a),width=float(np.median(a[:,2])),near=float(a[0,0]),
                    far=float(a[-1,0]),residual=float(np.median(residual))),status

class Leads:
    """Small, causal image tracker. Match by range and distance to fitted lane centre."""
    def __init__(self):
        self.tracks={}
        self.counter=0
        self.lead=None

    def update(self,t,boxes,fit):
        self.tracks={k:v for k,v in self.tracks.items() if t-v[-1][0]<1.45}
        candidates=[]
        if not fit:return [],None
        for i,(l,top,r,b,score) in enumerate(boxes):
            if not 165<b<359 or r-l<5 or l<=0 or r>=640:continue
            z=705/(b-160); x=((l+r)/2-320)*z/470
            if not .8<(r-l)*z/470<3.5 or z>42:continue
            # Limit polynomial extrapolation beyond supported visual range.
            q=min(fit['far']+3,z)
            c=fit['coeff']
            centre=at(c,q)+(z-q)*(c[1]+2*q*c[2])
            candidates.append(dict(index=i,x=x,gap=z,laneOffset=x-centre,score=score))
        costs=[]
        for j,p in enumerate(candidates):
            for key,hist in self.tracks.items():
                stamp,z,dx=hist[-1];dt=t-stamp
                cost=abs(p['gap']-z)/(2.6+11*dt)+abs(p['laneOffset']-dx)/(1.65+2.5*dt)
                if cost<1.5:costs.append((cost,j,key))
        used=set()
        for _,j,key in sorted(costs):
            if 'track' not in candidates[j] and key not in used:
                candidates[j]['track']=key;used.add(key)
        for p in candidates:
            if 'track' not in p:
                self.counter+=1;p['track']=self.counter
            key=p['track']
            hist=[r for r in self.tracks.get(key,[]) if t-r[0]<=1.25]
            hist.append((t,p['gap'],p['laneOffset']))
            slopes=[(a-b)/(v-u) for u,a,_ in hist for v,b,_ in hist if v-u>=.18]
            p['closing']=max(-10,min(18,statistics.median(slopes))) if slopes else 0.
            p['inside']=abs(p['laneOffset'])<(2.04 if self.lead==key else 1.67)
            self.tracks[key]=hist
        hit=min((p for p in candidates if p['inside']),key=lambda p:p['gap'],default=None)
        self.lead=hit['track'] if hit else None
        return candidates,hit

def put_measurements(fit,hit,m):
    if not fit:return 0
    m[0],m[1],m[2]=fit['coeff']
    if hit:
        m[3],m[4],m[5]=hit['x'],hit['gap'],hit['closing']
        return 3
    return 1

def integrate(cfg,camera,traffic_model=None):
    args=prepare({**cfg,'scene':'cut','speed':17})
    lane=traffic_model.w.get('egoLane',0) if traffic_model else cfg.get('egoLane',0)
    extended=bool(traffic_model or lane)
    run=DLL.runStudio if extended else DLL.runJoint
    observer=C.CFUNCTYPE(C.c_int,C.c_int,P)
    run.argtypes=[D,P,C.c_int,P,CAMERA,C.c_int]+([observer,D] if extended else [])
    run.restype=C.c_int
    failures=[]
    @observer
    def step(i,ego):
        try:
            traffic_model.tick(i,ego[:4])
            return 1
        except BaseException as e:
            failures.append(e)
            return 0
    extra=[step if traffic_model else observer(),3.6*lane] if extended else []
    n=run(cfg['speed'],args[3],args[4],args[-1],camera,int(cfg['event']=='solo'),*extra)
    if failures:raise failures[0]
    if n<=0:raise RuntimeError('联合实验中止或输入无效')
    return [args[-1][i*len(FIELDS):(i+1)*len(FIELDS)] for i in range(n)]

def separation(row,actor):
    # Signed separating-axis distance for equally sized oriented rectangles.
    x,s,_,yaw=row[:4]
    delta=actor['yaw']-yaw
    c,h=abs(math.cos(delta)),abs(math.sin(delta))
    w=.93*(1+c)+2.25*h; length=2.25*(1+c)+.93*h
    dx,dz=actor['x']-x,actor['s']-s
    axes=[]
    for angle in (yaw,actor['yaw']):
        a,b=math.cos(angle),math.sin(angle)
        axes.extend((abs(dx*a-dz*b)-w,abs(dz*a+dx*b)-length))
    return max(axes)<=0,axes[1] if axes[0]<=0 and dz>=0 else None

def score_run(cfg,frames,samples,model=None):
    path,score=evaluate(frames,cfg['bend'],cfg['dashed'],3.6*cfg.get('world',{}).get('egoLane',0))
    contact=None;nearest=None
    for i,(row,p) in enumerate(zip(frames,path)):
        cars=model.frames[i] if model else traffic(i/50,cfg['bend'],cfg['event'])
        if model:
            from studio import hazards
            p['outside'],p['work']=hazards(model.w,row)
        p['traffic']=cars
        for a in cars:
            hit,gap=separation(row,a)
            if hit and contact is None:contact=i/50
            if gap is not None:nearest=min(nearest if nearest is not None else 1e6,max(0,gap))
        row[14]=int(contact is not None)
        row[16]=nearest if nearest is not None else 1e6
    for obs in samples:
        p=path[obs['tick']]
        row=frames[obs['tick']]
        # Associate selected image measurement to rendered rear centres for audit only.
        hit=obs['hit'];obs['audit']=None
        if not hit:continue
        distances=[]
        for j,a in enumerate(p['traffic']):
            x,z=transform(a['x']-2.25*math.sin(a['yaw']),a['s']-2.25*math.cos(a['yaw'])-2.25,row[:4])
            distances.append((math.hypot(x-hit['x'],z-hit['gap']),j,z))
        if distances:
            err,index,z=min(distances)
            if err<max(2.2,.16*z):
                obs['audit']=dict(actor=index,range=z,error=err)
    score.update(stop=20,samples=len(samples),usable=sum(bool(o['fit']) for o in samples),
                 selected=sum(bool(o['hit']) for o in samples),contact=contact,
                 gap=nearest,minSpeed=min(f[2] for f in frames),maxSpeed=max(f[2] for f in frames),
                 peakDecel=-min(f[5] for f in frames),unavailable=sum(f[13]==2 for f in frames[:-1])/50)
    if model:
        score['events']=model.events
        for key in ('outside','work'):
            score[key]=next((i/50 for i,r in enumerate(path) if r[key]),None)
    return path,score

def experiment(opts,cfg,out,progress,stop):
    model=None
    if 'world' in opts:
        from studio import Traffic,validate
        w=validate(opts['world']);model=Traffic(w)
        cfg.update(world=w,bend=w['bend'],speed=w['speed'],event='studio',dashed=w['dashed'])
    bend=num(opts.get('bend',10),-16,16)
    event=opts.get('event','merge')
    if abs(bend)<4 or event not in ('follow','brake','merge','solo'):raise ValueError('场景参数无效')
    if model:bend=w['bend'];event='studio'
    else:cfg.update(event=event,bend=bend,dashed=bool(opts.get('dashed',False)),speed=num(opts.get('laneSpeed',15),10,22))
    blind=bool(opts.get('blind',False));threshold=num(opts.get('threshold',.35),.05,.95)
    samples=[];failure=[]
    out.mkdir(parents=True,exist_ok=False)
    start=time.perf_counter()
    progress(0,len(cfg['times']),None)
    net=Perception()
    cv,np=net.cv,net.np
    memory=LaneMemory();leads=Leads()
    with renderer(bend,cfg['dashed'],cfg.get('world')) as capture:
        @CAMERA
        def camera(tick,ego,delta,m):
            try:
                if stop():raise InterruptedError('已停止')
                i=len(samples);a,b=cfg['times'][i]
                raw=capture(ego,[0]*4,model.frames[tick] if model else traffic(tick/50,bend,event),tick/50)
                masked=blind and 2.5<=a<6.5
                if masked:raw=cv.imencode('.png',np.zeros((360,640,3),np.uint8))[1].tobytes()
                rgb=cv.cvtColor(cv.imdecode(np.frombuffer(raw,np.uint8),cv.IMREAD_COLOR),cv.COLOR_BGR2RGB)
                stamp=time.perf_counter()
                pred=net.infer(rgb,threshold)
                fit,status=memory.update(a,pred['runs'],delta[:4])
                candidates,hit=leads.update(a,pred['boxes'],fit)
                ms=round(1000*(time.perf_counter()-stamp),2)
                name=f'{i:03}.png'
                (out/name).write_bytes(raw)
                obs=dict(a=a,b=b,tick=tick,masked=masked,image=name,fit=fit,identity=status,
                         candidates=candidates,hit=hit,sha256=hashlib.sha256(raw).hexdigest(),pcMs=ms,**pred)
                samples.append(obs);progress(i+1,len(cfg['times']),obs)
                return put_measurements(fit,hit,m)
            except BaseException as err:
                failure.append(err);return -1
        try:frames=integrate(cfg,camera,model)
        except RuntimeError:
            if failure:raise failure[0]
            raise
    path,score=score_run(cfg,frames,samples,model)
    score['elapsed']=round(time.perf_counter()-start,2)
    data=dict(type='vision',version=4,profile=opts.get('profile','five'),cfg=cfg,threshold=threshold,
              blind=blind,modelSha256=net.det.sha,stepSeconds=.02,fields=FIELDS,frames=frames,
              samples=samples,path=path,score=score,reference=None,
              camera=dict(width=640,height=360,fx=470,fy=470,cx=320,cy=160,heightM=1.5))
    (out/'perception.jsonl').write_text(''.join(json.dumps(encode_log(s))+'\n' for s in samples),encoding='utf8')
    tmp=out/'run.tmp'
    tmp.write_text(json.dumps(data,allow_nan=False,separators=(',',':')),encoding='utf8')
    tmp.replace(out/'run.json')
    return data
