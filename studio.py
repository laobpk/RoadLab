"""Editable RoadLab scene format and deterministic, reactive traffic."""
from math import sin,cos,atan,atan2,hypot
from engine import num
DT=.02
def clamp(x,a,b):return max(a,min(b,x))
def choice(v,options):
    if v not in options:raise ValueError('未知场景参数')
    return v

def validate(raw):
    if not isinstance(raw,dict):raise ValueError('需要 RoadLab 场景文件')
    if raw.get('version',1)!=1 or type(raw.get('dashed',True))!=bool:raise ValueError('场景版本或标线格式无效')
    r=dict(version=1,bend=num(raw.get('bend',0),-15,15),dashed=raw.get('dashed',True),
           speed=num(raw.get('speed',16),5,30),branch=choice(raw.get('branch','none'),('exit','fork','none')),
           junction=num(raw.get('junction',45),20,260),tunnel=num(raw.get('tunnel',0),0,400),
           work=num(raw.get('work',0),0,400),weather=choice(raw.get('weather','day'),('day','night','rain','fog','glare')),
           egoLane=choice(raw.get('egoLane',0),(-1,0,1)),cars=[])
    if type(r['egoLane'])!=int:raise ValueError('自车车道编号无效')
    if r['branch']!='none' and r['tunnel'] and r['junction']-68<r['tunnel']<r['junction']+102:
        raise ValueError('隧道入口需避开分岔段，可将入口放在分岔起点 102 米之后')
    cars=raw.get('cars',[])
    if not isinstance(cars,list) or len(cars)>12:raise ValueError('最多 12 辆车')
    for car in cars:
        if type(car['lane'])!=int:raise ValueError('车道编号无效')
        y=dict(lane=choice(car['lane'],(-1,0,1)),s=num(car['s'],-40,350),v=num(car['v'],0,35),
               role=choice(car.get('role','auto'),('auto','stay','brake','cut','exit')),
               at=num(car.get('at',4),0,20))
        if y['role']=='exit' and (r['branch']=='none' or y['lane']!=1 or y['s']>r['junction']):
            raise ValueError('驶出车辆应放在分岔起点之前的右车道')
        if y['role']=='cut' and y['lane']==0:raise ValueError('切入车辆应放在相邻车道')
        if any(c['lane']==y['lane'] and abs(c['s']-y['s'])<5 for c in r['cars']+[{'lane':r['egoLane'],'s':0}]):
            raise ValueError('同车道车辆初始位置至少相隔 5 米')
        r['cars'].append(y)
    if raw.get('source'):
        src=raw['source']
        r['source']=dict(name=str(src['name'])[:80],reason=str(src['reason'])[:100],
                         start=num(src['start'],0,86400),time=num(src['time'],0,86400),
                         estimated=num(src.get('estimated',0),0,12),
                         count=num(src['count'],0,1000000),kind=choice(src['kind'],('pc','phone')))
    return r

def centre(s,w):return w['bend']*(1-cos(s/38))
def ramp(s,w):
    u=clamp((s-w['junction'])/105,0,1)
    return 3.6+(23 if w['branch']=='fork' else 15)*u*u*(3-2*u)

class Traffic:
    def __init__(self,w):
        self.w=w
        self.cars=[dict(**c,x=c['lane']*3.6,home=c['lane'],goal=c['v'],brake=False,until=0,
                        shift=None,drift=0,mode='cruise') for c in w['cars']]
        self.frames=[];self.events=[]
    def tick(self,i,ego):
        w=self.w;t=i*DT
        bodies=[]
        for j,c in enumerate(self.cars):
            v=c['v'];s=c['s'];dx=v*w['bend']/38*sin(s/38)+c['drift']
            bodies.append(dict(x=centre(s,w)+c['x'],s=s,v=v,yaw=atan2(dx,max(.1,v)),brake=c['brake'],mode=c['mode']))
        self.frames.append(bodies)
        others=[(c['s'],c['x'],c['v']) for c in self.cars]+[(ego[1],ego[0]-centre(ego[1],w),ego[2])]
        if w['work']:
            others.extend((w['work']+k,3.6,0) for k in range(0,46,5))
        for j,c in enumerate(self.cars):
            s,x,v=c['s'],c['x'],c['v']
            role=c['role'];mode='cruise'
            def ahead(offset):
                return min(((z-s-4.5,u) for z,y,u in others if z>s+.03 and abs(y-offset)<1.94),default=(1e4,v))
            gap,front=ahead(x)
            if role=='exit' and s>=w['junction']:
                mode='exit'
            elif not c['shift'] and t>=c['until']:
                lane=c['lane'];dest=None
                if role=='cut' and t>=c['at'] and lane!=0:dest=0
                if role=='auto' and v>0:
                    def free(k):
                        return all(not(abs(y-k*3.6)<2.1 and -max(9,u*1.15)<z-s<max(10,v*1.25))
                                   for m,(z,y,u) in enumerate(others) if m!=j)
                    if gap<max(28,v*2.2) and front<c['goal']-1.7:
                        for k in (lane-1,lane+1):
                            if -1<=k<=1 and free(k) and ahead(k*3.6)[0]>gap+5:
                                dest=k;break
                    elif lane!=c['home'] and free(c['home']) and ahead(c['home']*3.6)[0]>v*2:
                        dest=c['home']
                if dest is not None:
                    c['shift']=(t,x,dest)
                    self.events.append([i,j,'cut' if role=='cut' else 'return' if dest==c['home'] else 'pass'])
            if c['shift']:
                mode='change'
                g,u=ahead(c['shift'][2]*3.6)
                if g<gap:gap,front=g,u
            desired=c['goal']
            if role=='brake' and c['at']<=t<c['at']+4:
                desired=max(0,desired-10);mode='brake'
                if c['mode']!='brake':self.events.append([i,j,'brake'])
            a=clamp(1.45*(desired-v),-6,2.1)
            if gap<1e3:
                follow=.55*(gap-3-1.15*v)+1.25*(front-v)
                if follow<a:
                    a=max(-7,follow)
                    if mode=='cruise':mode='follow'
            c['v']=max(0,v+DT*a)
            c['s']+=DT*(v+c['v'])/2
            c['brake']=a<-.8
            if mode=='exit':
                if c['mode']!='exit':self.events.append([i,j,'exit'])
                c['x']=ramp(c['s'],w)
            elif c['shift']:
                start,x0,dest=c['shift'];p=clamp((t+DT-start)/3,0,1)
                c['x']=x0+(3.6*dest-x0)*p*p*(3-2*p)
                if p==1:c.update(lane=dest,shift=None,until=t+3)
            c['drift']=(c['x']-x)/DT;c['mode']=mode

def hazards(w,row):
    x,s=row[:2];offset=x-centre(s,w)
    branch=w['branch']!='none' and s>w['junction']
    outside=abs(offset)>5.38 and not (branch and abs(offset-ramp(s,w))<2.4)
    work=bool(w['work'] and w['work']-2<s<w['work']+47 and 1.45<offset<6.3)
    return outside,work

def preview(payload):
    from joint import separation
    w=validate(payload['world']);traffic=Traffic(w)
    keys=payload.get('keys',[])
    if not isinstance(keys,list) or len(keys)>1001:raise ValueError('输入动作过多')
    actions={}
    for tick,lr,gas in keys:
        if type(tick)!=int or tick in actions:raise ValueError('接管时刻无效')
        actions[num(tick,0,1000)]=(num(lr,-1,1),num(gas,-1,1))
    policy=choice(payload.get('policy','cruise'),('cruise','plan','follow'))
    x=3.6*w['egoLane'];s=yaw=k=a=0.;v=w['speed'];frames=[];manual=None
    planner=None;decisions=[];incidents={}
    if policy!='cruise':
        from planner import Planner,D
        planner=Planner(w,policy)
        state=(D*6)(x,s,v,yaw,k,a)
    for i in range(1001):
        if i in actions:manual=actions[i]
        if manual is None and not planner:
            x=centre(s,w)+3.6*w['egoLane']
            yaw=atan(w['bend']/38*sin(s/38))
        row=[round(q,5) for q in (x,s,v,yaw)]
        traffic.tick(i,row)
        outside,work=hazards(w,row)
        contact=any(separation(row,c)[0] for c in traffic.frames[-1] if abs(c['s']-s)<7)
        for flag,name in ((outside,'outside'),(work,'work'),(contact,'contact')):
            if flag:incidents.setdefault(name,i/50)
        if planner and manual is None and i%5==0:planner.decide(i,state,traffic.frames[-1])
        if i%2==0:
            if planner:decisions.append(planner.sample(s) if manual is None else None)
            frames.append([*row,round(a,3),round(k,5),outside,work,contact,
                           [[round(c['x'],3),round(c['s'],3),round(c['yaw'],4),int(c['brake']),c['mode']] for c in traffic.frames[-1]]])
        if planner and manual is None:
            planner.advance(state)
            x,s,v,yaw,k,a=state
            continue
        if manual is not None:
            lr,gas=manual
            k+=clamp(lr*min(.10,7/(v*v+1))-k,-.003,.003)
            a+=clamp((3 if gas>0 else -8 if gas<0 else -.15)-a,-.3,.3)
            v=clamp(v+DT*a,0,38)
            yaw+=k*v*DT;x+=sin(yaw)*v*DT
        s+=cos(yaw)*v*DT
    score=dict(distance=frames[-1][1],endSpeed=frames[-1][2],peakDecel=-min(f[4] for f in frames),**incidents)
    return dict(world=w,frames=frames,events=traffic.events,policy=policy,score=score,
                decisions=decisions,transitions=planner.transitions if planner else [])
