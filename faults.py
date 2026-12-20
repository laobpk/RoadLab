"""Paired camera outages. A and B close their own loops; truth is used only for rendering and scoring."""
import json, time
from engine import D, ROOT
from decision_cases import cases
from vision import Perception, renderer
from surround import RIG, Tracker, observe, local
from planner import Planner
from studio import validate, Traffic, centre, hazards
from joint import separation

STORE=ROOT/'build/faults'
CAMS=tuple(c['id'] for c in RIG['lenses'])
STEPS=500
DEFAULT=dict(case='wait',camera='rear',kind='drop',start=0,end=20)

def config(opts):
    cfg={k:opts.get(k,v) for k,v in DEFAULT.items()}
    if cfg['camera'] not in (*CAMS,'all') or cfg['kind'] not in ('drop','freeze','pulse','clean'):
        raise ValueError('未知相机或故障')
    if not all(type(cfg[k]) is int for k in ('start','end')) or not 0<=cfg['start']<cfg['end']<=50:
        raise ValueError('区间应为 0 至 50 的整数采样序号，结束晚于开始')
    if cfg['case']=='studio':
        world=validate(opts['world'])
    else:
        world=next((c['world'] for c in cases() if c['id']==cfg['case']),None)
        if world is None:raise ValueError('未知场景')
    return cfg,world

def mask(cfg,n):
    active=cfg['kind']!='clean' and cfg['start']<=n<cfg['end']
    if cfg['kind']=='pulse':active=active and (n-cfg['start'])%3==0
    return [active and cfg['camera'] in ('all',cam) for cam in CAMS]

class Health:
    """Accept only the exact exposure due on this delivery tick. None and stale differ."""
    def __init__(self):
        self.last=[None]*4
        self.good=[0]*4
        self.rejected=[0]*4
        self.recovery=None
        self.degraded=False

    def receive(self,n,stamps):
        valid=[]
        for j,stamp in enumerate(stamps):
            ok=stamp==n
            if ok:
                self.last[j]=stamp
                self.good[j]+=1
            else:
                self.good[j]=0
                self.rejected[j]+=1
                self.degraded=True
            valid.append(ok)
        if self.degraded and self.ready:
            self.recovery=(n+1)/5
            self.degraded=False
        return valid

    @property
    def ready(self):return min(self.good)>=4

class Branch:
    def __init__(self,world,road,guard):
        self.traffic=Traffic(world)
        self.guard=guard
        self.plan=Planner(road,'plan')
        self.tracker=Tracker(road)
        self.state=(D*6)(road['egoLane']*3.6,0,road['speed'],0,0,0)
        self.health=Health()
        self.rows=[]
        self.score=dict(contact=None,outside=None,work=None,firstChange=None,firstBlindChange=None)
        self.stamps=[None]*4
        self.last_images=[None]*4
        self.pending=None
        self.image=None
        self.views=[[] for _ in CAMS]

    def step(self,i,world):
        ego=self.state[:4]
        self.traffic.tick(i,ego)
        actors=self.traffic.frames[-1]
        outside,work=hazards(world,ego)
        for key,flag in [('outside',outside),('work',work),('contact',any(separation(ego,c)[0] for c in actors))]:
            if flag and self.score[key] is None:self.score[key]=i/50
        if i%10==0 and self.pending:
            n,pose,self.stamps,boxes,self.image=self.pending
            valid=self.health.receive(n,self.stamps)
            self.views=[q if ok else [] for ok,q in zip(valid,boxes,strict=True)]
            self.tracker.update(n/5,pose,self.views)
        if i%5==0:
            h=self.health
            self.est=self.tracker.estimate(i/50)
            self.plan.decide(i,self.state,self.est,ready=h.ready if self.guard else i>=40,
                             blind=self.guard and h.degraded,front_lost=self.guard and h.good[0]==0 and i>=10)
            if self.plan.active in ('pass','return','bypass') and self.plan.start==ego[1]:
                for k in ['firstChange']+(['firstBlindChange'] if h.degraded else []):
                    if self.score[k] is None:self.score[k]=i/50
        if i%10==0:
            self.rows.append(dict(t=i/50,ego=ego,offset=round(ego[0]-centre(ego[1],world),3),
                truth=[local(ego,c['x'],c['s']) for c in actors],
                tracks=[local(ego,c['x'],c['s']) for c in self.est],
                views=self.views,image=self.image,plan=self.plan.info,stamps=self.stamps,
                good=self.health.good[:],degraded=self.health.degraded))
        return ego,actors

    def expose(self,n,ego,actors,cfg,net,capture,out,key,cache,stop):
        cv,np=net.cv,net.np
        pictures=[];boxes=[];stamps=[]
        for j,bad in enumerate(mask(cfg,n)):
            if stop():raise InterruptedError()
            if bad:
                old=self.last_images[j] if cfg['kind']=='freeze' else None
                stamps.append(old[0] if old else None)
                pictures.append(old[1] if old else np.zeros((360,640,3),np.uint8))
                boxes.append([])
            else:
                # Share the pixels only at identical poses and scene state in the same tick.
                token=(j,tuple(ego),tuple(tuple(c.items()) for c in actors))
                if token not in cache:
                    cache[token]=observe(net,capture,ego,actors,n/5,RIG['lenses'][j],.36)
                img,dets=cache[token]
                self.last_images[j]=n,img
                stamps.append(n);pictures.append(img);boxes.append(dets)
        atlas=np.vstack([np.hstack(pictures[:2]),np.hstack(pictures[2:])])
        name=f'{key}{n:03}.jpg'
        if not cv.imwrite(str(out/name),atlas,[cv.IMWRITE_JPEG_QUALITY,90]):raise IOError('写入图像失败')
        self.pending=n,ego,stamps,boxes,name

    def result(self):
        self.score.update(distance=round(self.state[1],2),rejected=self.health.rejected,
                          recovered=self.health.recovery)
        return dict(score=self.score,events=self.plan.transitions,rows=self.rows)

def experiment(opts,out,progress=lambda *_:None,stop=lambda:False):
    cfg,w=config(opts)
    road={k:v for k,v in w.items() if k not in ('cars','source')}
    branches={k:Branch(w,road,k=='b') for k in 'ab'}
    start=time.perf_counter()
    out.mkdir(exist_ok=False,parents=True)
    progress(0,50,None)
    net=Perception()
    with renderer(w['bend'],w['dashed'],road) as capture:
        for i in range(STEPS+1):
            if stop():raise InterruptedError()
            cache={}
            for key,b in branches.items():
                ego,actors=b.step(i,w)
                if i<STEPS:
                    if i%10==0:b.expose(i//10,ego,actors,cfg,net,capture,out,key,cache,stop)
                    b.plan.advance(b.state)
            if i%10==0 and i<STEPS:progress(i//10+1,50,None)
    data=dict(version=1,cfg=cfg,world=w,rig=RIG,sha=net.det.sha,seconds=round(time.perf_counter()-start,2),
              hz=5,delay=.2,**{k:b.result() for k,b in branches.items()})
    tmp=out/'run.tmp'
    tmp.write_text(json.dumps(data,allow_nan=False,separators=(',',':')),encoding='utf8')
    tmp.replace(out/'run.json')
    return data

if __name__=='__main__':
    import sys
    for arg in sys.argv[1:] or ['{}']:
        out=STORE/str(time.time_ns())
        print(out,flush=True)
        result=experiment(json.loads(arg),out,lambda n,*_:print(n,flush=True) if n%10==0 else None)
        for key in 'ab':print(key,result[key]['score'],result[key]['events'],flush=True)

