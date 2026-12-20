"""RoadLab simulation planner. Exact, range-limited synthetic tracks and map.
No NPC script, future trajectory, or camera measurement enters the decision rule.
"""
from math import cos, sin, sqrt
from engine import DLL, D, P
from studio import centre, clamp

step=DLL.planStep
step.argtypes=[P,D,D,D]
step.restype=None
WIDTH=3.6

def sense(w,ego,cars):
    # Relative road station and velocity, in the local three-lane frame.
    out={k:[] for k in (-1,0,1)}
    for n,c in enumerate(cars,1):
        z=c['s']-ego[1]
        if not -75<=z<=115:continue
        x=c['x']-centre(c['s'],w)
        for lane in out:
            if abs(x-WIDTH*lane)<2.8:
                out[lane].append((z,c['v'],c.get('track',n)))
    if w['work']:
        start=w['work']-ego[1]
        if -53<start<=115:
            out[1].append((max(.1,start),0,0))
    return out

def front(tracks):
    return min((r for r in tracks if r[0]>0),default=None)

def clearance(tracks,speed,cruise,horizon=3.5):
    # Check the full gap, including projected closing over the lane change.
    for z,u,n in tracks:
        if not n:return '施工区尚未通过'
        if z>0:
            if z-4.5-max(0,cruise-u)*horizon<max(9,speed*1.1):
                return '目标道前方空间不足'
        else:
            if -z-4.5<max(8,u*.95):return '目标道侧后方有车'
            if -z-4.5-max(0,u-speed)*horizon<max(8,u*.95):return '后车正在快速接近'
    return ''

def follow(v,cruise,lead):
    a=clamp(.82*(cruise-v),-3,2.2)
    if lead:
        z,u,n=lead
        gap=z-(4.5 if n else 2.25)
        # Proportional headway control, plus a stopping-distance envelope.
        target=4.5+1.25*v
        wanted=.32*(gap-target)+1.15*(u-v)
        limit=sqrt(max(0,u*u+6*max(0,gap-4)))
        a=min(a,wanted,1.55*(limit-v))
        if u==0 and gap<6:a=min(a,-.8)
    return clamp(a,-7,2.2)

class Planner:
    def __init__(self,w,policy):
        self.w=w
        self.home=self.lane=self.target=w['egoLane']
        self.policy=policy
        self.start=self.length=self.offset=0
        self.mode='';self.transitions=[]
        self.active=None;self.passed=None;self.intent=None
        self.pending=0;self.cooldown=0
        self.cmd=0;self.info=None

    def path(self,s):
        if not self.active:return WIDTH*self.lane
        u=clamp((s-self.start)/self.length,0,1)
        return self.offset+(WIDTH*self.target-self.offset)*u**3*(10-15*u+6*u*u)

    def begin(self,mode,s,x,v,dest):
        self.active=mode;self.start=s;self.offset=x;self.target=dest
        self.length=max(24,3.25*v)
        self.pending=0;self.intent=None

    def decide(self,tick,ego,cars,ready=True,*,blind=False,front_lost=False):
        w=self.w
        x,s,v,yaw=ego[:4]
        offset=x-centre(s,w)
        speed=v*cos(yaw)
        cruise=w['speed']
        tracks=sense(w,ego,cars)
        if self.active and s>=self.start+self.length and abs(offset-WIDTH*self.target)<.3:
            self.lane=self.target;self.active=None;self.cooldown=tick+40
            if self.lane==self.home:self.passed=None
        lead=front(tracks[self.lane])
        reason='前方畅通';mode='cruise';candidate=None
        if lead and lead[0]<max(45,3.6*v):
            mode='follow';reason='保持跟车间距'
        roadwork=self.lane==1 and any(n==0 for z,u,n in tracks[1])
        if roadwork:
            mode='stop';reason='施工区前减速停车'
        if not self.active and self.lane!=self.home:
            mode='hold';reason='等待越过障碍'
        if not self.active and self.policy=='plan' and tick>=self.cooldown:
            if self.lane!=self.home:
                # Wait for the passed track or the full length of the closure.
                if self.passed==0:
                    clear=s>=w['work']+54
                else:
                    clear=all(n!=self.passed or z<-12 for z,u,n in tracks[self.home])
                if clear:candidate=('return',self.home)
            elif roadwork:
                candidate=('bypass',0)
            elif lead and self.lane>-1 and lead[1]<cruise-2.5 and lead[0]<max(52,3.5*v):
                candidate=('pass',self.lane-1)
        if candidate and not ready:
            candidate=None;reason='等待环视跟踪稳定'
            if blind:reason='环视缺帧或恢复中，暂停变道'
        if candidate:
            action,dest=candidate
            reason=clearance(tracks[dest],speed,cruise)
            if not w['dashed']:reason='实线禁止变道'
            if action!='return' and lead and lead[0]<max(18,1.9*max(0,speed-lead[1])+9):
                reason='剩余距离不足'
            if not reason:
                if self.intent!=candidate:self.pending=0
                self.intent=candidate;self.pending+=1
                reason='确认目标道空隙'
                if self.pending>=5:
                    if action!='return':self.passed=0 if roadwork else lead[2]
                    self.begin(action,s,offset,v,dest)
            else:
                self.intent=None;self.pending=0
                if not roadwork and action!='return':mode='follow'
        else:self.pending=0;self.intent=None
        if self.active:
            # If a slot closes before entering the destination lane, return smoothly.
            # Distinguish the pre-commit horizon from the remaining early-abort window.
            if self.active!='abort' and abs(offset-self.lane*WIDTH)<1.25 and (blind or clearance(tracks[self.target],speed,speed,2.)):
                self.begin('abort',s,offset,v,self.lane)
            mode=self.active
            reason={'pass':'左侧空隙已确认','bypass':'右道封闭，向左绕行','return':'原车道空隙已确认','abort':'空隙消失，撤回变道'}[mode]
            if blind:reason='环视缺帧，撤回变道' if mode=='abort' else '已越过撤回窗口，继续原轨迹'
            # Keep both lanes under longitudinal supervision until the body clears.
            lanes=[self.target]
            if abs(offset-WIDTH*self.lane)<2.92:lanes.append(self.lane)
            # A nearer, faster vehicle must not mask a closure in the other lane.
            leads=[front(tracks[lane]) for lane in sorted(set(lanes))]
            lead=min(leads,key=lambda r:follow(v,cruise,r))
        self.cmd=follow(v,cruise,lead)
        if front_lost:
            self.cmd=min(self.cmd,-2.0)
            reason='前视中断，限制加速度'
        if mode=='stop' and v==0:mode='park';reason='已停稳，前方施工封闭'
        if self.mode!=mode:
            self.transitions.append([tick,mode,reason])
            self.mode=mode
        check=self.target if self.active else candidate[1] if candidate else self.lane
        ahead=front(tracks[check])
        rear=max((z for z,u,n in tracks[check] if z<=0),default=None)
        self.info=dict(mode=mode,reason=reason,lane=self.lane,target=check,
                       range=round(min(40,max(0,lead[0]-5)),2) if lead else 40,
                       front=None if not ahead else round(max(0,ahead[0]-(4.5 if ahead[2] else 2.25)),1),
                       rear=None if rear is None else round(max(0,-rear-4.5),1),
                       accel=round(self.cmd,2))

    def advance(self,state):
        s=state[1]
        look=clamp(.58*state[2],5,14)
        dx=centre(s+look,self.w)+self.path(s+look)-state[0]
        step(state,dx,look,self.cmd)

    def sample(self,s):
        return dict(self.info,guide=[round(self.path(s+i*4),3) for i in range(11)])
