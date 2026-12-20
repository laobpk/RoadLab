"""Four synchronized RGB cameras, local projection, tracking and closed-loop planning."""
import json, time, math
from math import cos,sin,hypot
from engine import ROOT,D
from vision import Perception,renderer
from planner import Planner
from studio import validate,Traffic,centre,clamp,hazards
from joint import separation
STORE=ROOT/'build/bev'
RIG=json.loads((ROOT/'rig.json').read_bytes())

def wheels(img,lens):
    """Simulation-only side fallback. Pair near-circular hub rings using axle geometry."""
    import cv2 as cv
    mask=(cv.cvtColor(img,cv.COLOR_BGR2GRAY)<35).astype('uint8')
    rings=[]
    for c in cv.findContours(mask,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE)[0]:
        x,y,w,h=cv.boundingRect(c)
        if y<lens['cy'] or not (14<w<100 and .72<w/h<1.35):continue
        if .58<cv.contourArea(c)/(w*h)<.91:rings.append((x+.5*w,y+.5*h,w))
    for u,v,a in sorted(rings):
        for r,b,d in rings:
            if r-u<80 or abs(v-b)>max(a,d)*.68:continue
            depth=lens['fx']*2.83/(r-u)
            baseline=(v+b)*.5-lens['cy']
            if abs(baseline*depth/lens['fx']-(lens['height']-.346))>.16:continue
            if not 4.8<(r-u)/((a+d)*.5)<7.5:continue
            floor=lens['cy']+lens['height']*lens['fx']/depth
            return [[u-.24*(r-u),floor-1.46*lens['fx']/depth,r+.24*(r-u),floor,.8,'axles']]
    return []

def project(box,lens):
    """Box to vehicle centre in ego coordinates (right,forward) in metres.
    Blend ground intersection with a sedan height prior for distant boxes.
    """
    l,t,r,b,conf=box[:5]
    f,h=lens['fx'],lens['height']
    if b<=lens['cy']+2 or b-t<6 or r-l<7:return
    if len(box)==5 and (l<2 or r>638 or b>=358):return
    side=abs(lens['right'])>.3
    if side and (b-t<29 or r-l<40):return
    ground=h*f/(b-lens['cy'])
    size=1.46*f/(b-t)
    depth=ground*.57+size*.43
    if depth>62 or depth<.55:return
    # With oblique viewing, the box bottom is the nearest corner.
    lateral=((l+r)/2-320)*depth/f
    depth+=.93 if side else 2.25
    a=lens['angle']
    return (lens['right']+cos(a)*lateral+sin(a)*depth,
            lens['forward']-sin(a)*lateral+cos(a)*depth)

def local(ego,x,z):
    dx=x-ego[0];ds=z-ego[1];a=ego[3]
    return [round(dx*cos(a)-ds*sin(a),3),round(ds*cos(a)+dx*sin(a),3)]

class Tracker:
    def __init__(self,w):
        self.w=w;self.items={};self.next=1

    def update(self,t,ego,views):
        detections=[]
        for lens,boxes in zip(RIG['lenses'],views,strict=True):
            for i,box in enumerate(boxes):
                pt=project(box,lens)
                if pt is None:continue
                dx,dz=pt;angle=ego[3]
                z=ego[1]+dz*cos(angle)-dx*sin(angle)
                offset=ego[0]+dx*cos(angle)+dz*sin(angle)-centre(z,self.w)
                if abs(offset)>6.2:continue
                detections.append((box[4],offset,z,lens['id'],i))
        used=set();result=[]
        for score,x,s,cam,index in sorted(detections,reverse=True):
            # Suppress duplicate measurements where camera fields overlap.
            if any(abs(x-d['x'])<2 and abs(s-d['s'])<4.5 for d in result):continue
            options=[]
            for key,q in self.items.items():
                dt=t-q['time']
                if dt>1 or key in used:continue
                dx=abs(x-q['x']);ds=abs(s-q['s']-dt*q['v'])
                if dx<2.35 and ds<4+dt*11:options.append((ds+dx*3,key))
            if options:
                key=min(options)[1];old=self.items[key];dt=t-old['time']
                speed=clamp((s-old['s'])/dt,0,38)
                v=.58*old['v']+.42*speed
                s=.68*s+.32*(old['s']+dt*old['v'])
                x=.65*x+.35*old['x'];count=old['count']+1
            else:
                key=self.next;self.next+=1;count=1
                v=ego[2]
            d=dict(track=key,x=x,s=s,v=v,time=t,count=count,cam=cam,index=index)
            used.add(key);self.items[key]=d;result.append(d)
        self.items={k:q for k,q in self.items.items() if t-q['time']<=1}
        return result

    def estimate(self,t):
        out=[]
        for key,q in self.items.items():
            age=t-q['time']
            if age>1 or (q['count']==1 and age>.4):continue
            s=q['s']+age*q['v']
            out.append(dict(track=key,x=q['x']+centre(s,self.w),s=s,v=q['v'],age=age,cam=q['cam'],count=q['count']))
        return out

def audit(ego,actors,est):
    # Truth is used for scoring and the optional replay layer only.
    actual=[local(ego,c['x'],c['s']) for c in actors]
    pred=[local(ego,c['x'],c['s']) for c in est]
    pairs=[];got=set();used=set()
    for dist,i,j in sorted((math.dist(p,q),i,j) for i,p in enumerate(actual) for j,q in enumerate(pred)):
        if dist>4 or i in got or j in used:continue
        got.add(i);used.add(j);pairs.append([i,j,round(dist,3)])
    return actual,pred,pairs

def observe(net,capture,ego,actors,t,lens,threshold):
    cv=net.cv
    raw=capture(ego,[0]*4,actors,t,lens)
    img=cv.imdecode(net.np.frombuffer(raw,net.np.uint8),1)
    boxes=net.infer(cv.cvtColor(img,cv.COLOR_BGR2RGB),threshold)['boxes']
    if lens['id'] in ('left','right'):boxes+=wheels(img,lens)
    return img,boxes

def experiment(opts,out,progress=lambda *_:None,stop=lambda:False):
    w=validate(opts['world'])
    net=Perception();cv=net.cv;np=net.np
    out.mkdir(exist_ok=False,parents=True)
    # No actor scripts in the planner, tracker or camera calibration.
    road={k:v for k,v in w.items() if k not in ('cars','source')}
    planner=Planner(road,'plan');tracker=Tracker(road);traffic=Traffic(w)
    state=(D*6)(w['egoLane']*3.6,0,w['speed'],0,0,0)
    data=dict(world=w,rig=RIG,model=net.det.sha,samples=[],delay=.2,hz=5,threshold=.36,version=2)
    pending=None;delivered=0;errors=[];hits=targets=estimates=0
    score={};start=time.perf_counter();progress(0,101,None)
    with renderer(w['bend'],w['dashed'],road) as capture:
        for i in range(1001):
            if stop():raise InterruptedError()
            t=i/50;ego=state[:4];traffic.tick(i,ego);actors=traffic.frames[-1]
            outside,work=hazards(w,ego)
            for flag,label in [(outside,'outside'),(work,'work'),(any(separation(ego,c)[0] for c in actors),'contact')]:
                if flag:score.setdefault(label,t)
            if i%10==0:
                if pending is not None:
                    tracker.update(*pending);delivered+=1
                views=[];images=[]
                for lens in RIG['lenses']:
                    if stop():raise InterruptedError()
                    img,boxes=observe(net,capture,ego,actors,t,lens,data['threshold'])
                    views.append(boxes)
                    images.append(img)
                pending=(t,ego,views)
                name=f'{i//10:03}.jpg'
                atlas=np.vstack([np.hstack(images[:2]),np.hstack(images[2:])])
                if not cv.imwrite(str(out/name),atlas,[cv.IMWRITE_JPEG_QUALITY,92]):raise IOError('写入图像失败')
            if i%5==0:
                estimates_now=tracker.estimate(t)
                planner.decide(i,state,estimates_now,ready=delivered>=4)
            if i%10==0:
                actual,pred,pairs=audit(ego,actors,estimates_now)
                rows=[dict(id=c['track'],xy=p,age=round(c['age'],2),v=round(c['v'],2),cam=c['cam']) for c,p in zip(estimates_now,pred)]
                if delivered:
                    for a,b,err in pairs:
                        if abs(actual[a][1])<=45 and abs(actual[a][0])<=10:
                            errors.append(err);hits+=1
                    targets+=sum(abs(p[1])<=45 and abs(p[0])<=10 for p in actual)
                    estimates+=len(pred)
                data['samples'].append(dict(t=t,image=name,ego=ego,accel=state[5],views=views,tracks=rows,
                    truth=actual,pairs=pairs,plan=planner.info))
                progress(i//10+1,101,None)
            if i<1000:planner.advance(state)
    score.update(hits=hits,targets=targets,estimates=estimates,mae=round(sum(errors)/hits,3) if hits else None,
                 distance=round(state[1],2),seconds=round(time.perf_counter()-start,2))
    data.update(score=score,events=planner.transitions)
    tmp=out/'run.tmp';tmp.write_text(json.dumps(data,allow_nan=False,separators=(',',':')),encoding='utf8')
    tmp.replace(out/'run.json')
    return data

if __name__=='__main__':
    import sys
    from decision_cases import cases
    for key in sys.argv[1:] or ['wait']:
        case=next(c for c in cases() if c['id']==key)
        out=STORE/str(time.time_ns())
        print(out,flush=True)
        result=experiment(case,out,lambda n,*_:print(n,flush=True) if n%25==0 else None)
        print(result['events'],result['score'],flush=True)
