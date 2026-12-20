"""RoadLab city test track. Fixed-step synthetic object observations, no car interfaces."""
from collections import deque
from math import atan2, sin, cos
from random import Random
from engine import D
from planner import step
from studio import clamp

VERSION=1
TYPES=('ped','bike','red','door','cut','merge','work')
LABELS=('行人横穿','电动车过街','路口红灯','路侧开门','急切入','匝道汇入','施工改道')
TICKS=450
DT=.02

def integer(v,lo,hi):
    if type(v) is not int or not lo<=v<=hi:raise ValueError('整数参数越界')
    return v

def scenario(seed,kind):
    integer(seed,0,2**31-1)
    if kind not in TYPES:raise ValueError('未知场景')
    rng=Random(seed*17+TYPES.index(kind))
    speed=rng.randint(10,19)
    at=rng.randint(12,25)*.1
    eta=rng.randint(12,33)*.1
    # S is the stationary hazard, or the actor's station when the manoeuvre begins.
    v=rng.randint(4,9) if kind in ('cut','merge') else 0
    station=(at+eta)*speed-v*eta+2.25
    if kind=='work':station=rng.randint(19,68)
    if kind=='red':station+=10
    return dict(version=VERSION,seed=seed,kind=kind,speed=speed,station=round(station,3),
                at=round(at,1),eta=round(eta,1),v=v,span=rng.randint(7,16)/10,
                pace=rng.randint(13,24)/10 if kind=='ped' else rng.randint(35,63)/10,
                delay=rng.choice([4,8,12,16,22]),lag=rng.choice([1,3,7,12,18]),
                gap=rng.choice([0,0,0,10,20,30,45]),gapStart=round(at*50)-rng.randint(0,10),
                crossing=round(max(.6,eta+rng.randint(-8,8)/10),1))

# Body is (x,s,lateral velocity,forward velocity,width,length,heading).
def world(c,t):
    k=c['kind'];s=c['station'];u=t-c['at']
    if k=='red':
        return None,('green' if u<0 else 'yellow' if u<1 else 'red')
    if k in ('ped','bike'):
        speed=c['pace']
        start=max(0,c['crossing']-7.5/speed)
        moving=u>=start
        x=min(7.5,c['crossing']*speed)-speed*max(0,u-start)
        return (x,s,-speed if moving else 0,0,.54,.58 if k=='ped' else 1.86,-1.57079633),None
    if k=='door':
        opened=clamp(u/.34,0,1)
        # Parked car and open door represented by a conservative bounding envelope.
        width=1.86+opened*1.12
        return (2.57-opened*.56,s,-.56/.34 if 0<=u<.34 else 0,0,width,4.5,0),None
    if k=='work':return (0,s+6,0,0,3.4,12,0),None
    ramp=k=='merge'
    duration=c['span']*(1.85 if ramp else 1)
    p=clamp(u/duration,0,1)
    start=5.6 if ramp else 3.6
    x=start*(1-p*p*(3-2*p))
    vx=-start*6*p*(1-p)/duration
    return (x,s+u*c['v'],vx,c['v'],1.86,4.5,atan2(vx,c['v'])),None

def overlap(ego,q):
    if q is None:return False
    x,z,_,yaw=ego
    dx=q[0]-x;ds=q[1]-z
    if abs(ds)>10 or abs(dx)>10:return False
    co=abs(cos(yaw-q[6]));si=abs(sin(yaw-q[6]))
    for a,w,l,b,d in ((yaw,.93,2.25,q[4]/2,q[5]/2),(q[6],q[4]/2,q[5]/2,.93,2.25)):
        c=cos(a);s=sin(a)
        if abs(dx*c-ds*s)>w+b*co+d*si or abs(dx*s+ds*c)>l+b*si+d*co:return False
    return True

def observe(tick,ego,q,signal):
    if q and not (-4<q[1]-ego[1]<95 and abs(q[0]-ego[0])<9):q=None
    # Synthetic measurement, perfect localisation, no future trajectory or script.
    return (tick,q,signal)

def decide(ego,packet,now,cruise,stopline,predict,divert):
    x,s,v,_=ego
    acc=clamp(.8*(cruise-v),-3,1.8)
    if packet is None:return (0 if now<25 else -2),divert,'等待首帧'
    tick,q,signal=packet
    age=(now-tick)*DT
    reason='巡航'
    if predict and age>.5:
        acc=min(acc,-3.5);reason='观测过期'
    if signal in (('red','yellow') if predict else ('red',)):
        gap=stopline-s-2.25
        if 0<=gap<v*v/8+v*1.1+4:
            acc=min(acc,-7 if gap<2 else -min(7,v*v/(2*max(.1,gap-v*.46-2.2))+.45))
            reason='信号停车'
    if q:
        ox,os,vx,vs,width,length,angle=q
        if predict:
            ox+=vx*min(age,.5)
            os+=vs*age
        gap=os-s-2.25-length*.5
        if length>10 and gap>0 and gap<(58 if predict else 19):divert=True
        if length>10 and divert:
            reason='左移绕行'
            if predict and gap<28 and x>-2.7:acc=min(acc,-4.5)
        elif gap>-length-4.5:
            lateral=ox-x
            inside=abs(lateral)<.95+width*.5
            if predict:
                horizon=min(2.6,max(.1,(gap+length+3)/max(1,v-vs)))
                future=lateral+vx*horizon
                inside=inside or future*lateral<=0 or abs(future)<1.12+width*.5
                # Conservative allowance for a stationary car at the kerb.
                if 4<length<5 and vs==0 and abs(lateral)<2.9 and gap<45:
                    acc=min(acc,clamp((6-v)*1.1,-5,0));reason='路侧留量'
            closing=max(0,v-vs)
            if inside and gap<closing*closing/10+v*(1.12 if predict else .56)+3:
                acc=min(acc,clamp(.5*(gap-4-v*1.2)-1.3*(v-vs),-7,0))
                reason='目标制动'
    return acc,divert,reason

def reference(ego,q,signal,stopline):
    """Offline warning envelope. Never passed to the policy."""
    x,z,v,_=ego
    if signal:
        return signal in ('red','yellow') and 0<=stopline-z-2.25<v*v/10+.9*v+3
    if not q:return False
    dx=q[0]-x
    gap=q[1]-z-2.25-q[5]/2
    closing=max(0,v-q[3])
    h=min(2.4,max(0,(gap+q[5]+3)/max(1,closing)))
    proj=dx+h*q[2]
    conflict=min(abs(dx),abs(proj))<.93+q[4]/2 or proj*dx<0
    return conflict and -q[5]-4.5<gap<closing*closing/10+v*.9+3

def drive(c,predict=False,trace=False):
    state=(D*6)(0,0,c['speed'],0,0,0)
    packets=deque();commands=deque()
    sample=None;divert=False;goal=0;reason='等待首帧';applied=0;latched=False
    redline=c['station'] if c['kind']=='red' else None
    times={};rows=[];impact=None;previous=2.25
    def mark(k):times.setdefault(k,i)
    for i in range(TICKS+1):
        t=i*DT;ego=state[:4];x,s,v,yaw=ego
        q,signal=world(c,t)
        if i%5==0:
            if c['gapStart']<=i<c['gapStart']+c['gap']:mark('drop')
            else:packets.append(observe(i,ego,q,signal))
        if packets and packets[0][0]+c['delay']<=i:sample=packets.popleft()
        if i%5==0:
            goal,divert,reason=decide(ego,sample,i,c['speed'],redline,predict,divert)
            commands.append((i,goal,divert))
            if goal<=-1 or divert:mark('intent')
        if commands and commands[0][0]+c['lag']<=i:
            _,applied,latched=commands.popleft()
        if state[5]<=-1 or abs(state[4])>.005:mark('motion')
        age=i-sample[0] if sample else None
        risk=reference(ego,q,signal,redline)
        if risk and v>.5:
            mark('risk')
            if sample is None or age>25 or not reference(ego,sample[1],sample[2],redline):mark('observation')
            elif goal>-.5 and not divert:mark('decision')
            elif (goal<=-1 and state[5]>-.5) or (divert and not latched):mark('actuation')
        if overlap(ego,q):impact='contact'
        if redline and signal=='red' and s+2.25>=redline and previous<redline:impact='red'
        previous=s+2.25
        if x< -5.4 or x>1.8:impact='edge'
        if impact:mark('failure')
        if trace:
            rows.append(dict(i=i,ego=state[:],body=q,light=signal,seen=sample[1] if sample else None,
                             seenLight=sample[2] if sample else None,age=age,reason=reason,
                             request=round(goal,3),applied=round(applied,3),risk=risk,divert=divert))
        if impact or i==TICKS:break
        step(state,(-3.6 if latched else 0)-x,max(6,v*.72),applied)
    return dict(failure=impact,times=times,speed=round(v,3),s=round(s,3),rows=rows)

def compare(c,trace=False):
    a,b=(drive(c,p,trace) for p in (False,True))
    tag=('both' if b['failure'] else 'fixed') if a['failure'] else ('regression' if b['failure'] else 'ok')
    return dict(cfg=c,a=a,b=b,tag=tag)

