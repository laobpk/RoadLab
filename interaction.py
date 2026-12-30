"""Conditional vehicle ordering and short horizon forecasts from past camera boxes.

All geometry is in a 640 x 360 image. No metres, vehicle actuation or map input.
"""
from itertools import combinations
from math import hypot
from statistics import median

from merge_watch import right_boundary

HORIZONS = (1, 2)


def width(b):
    return b[2]-b[0]


def cx(b):
    return (b[2]+b[0])*.5


def line_at(line,y):
    return line[0]+(y-212)*line[1]


def corridor(rows):
    """Stabilize near markings, mirroring about this mount's approximate axis."""
    right,left=[],[]
    for t,_,lines in rows:
        if t<rows[-1][0]-.46:
            continue
        r=right_boundary(lines)
        reflected=[[y,*(600-x for x in reversed(xs))] for y,*xs in lines]
        l=right_boundary(reflected)
        if r:
            right.append(r)
        if l:
            left.append(l)
    def fit(lines):
        if len(lines)<3:
            return None
        anchor=median(r[0] for r in lines)
        if max(abs(anchor-r[0]) for r in lines)>15:
            return None
        return [anchor,median(r[1] for r in lines)]
    r,l=fit(right),fit(left)
    if not r:
        return None
    if l:
        l=[600-l[0],-l[1]]
    return [l,r]


def lane_range(lines,y):
    if not lines or not 173<=y<=280:
        return None
    left,right=lines
    r=line_at(right,y)
    # A single marking only supports a coarse gate with a conservative inner band.
    l=line_at(left,y) if left else r-max(32,3.6*(y-170))
    if not 18<=r-l<=450 or abs((r+l)*.5-300)>45:
        return None
    return l,r


def front(boxes,target,lines):
    choices=[]
    for box in boxes:
        if box[:4]==target or box[4]<.50 or width(box)<14:
            continue
        span=lane_range(lines,box[3])
        if not span:
            continue
        l,r=span
        if abs(cx(box)-(l+r)*.5)<(.35 if lines[0] else .29)*(r-l):
            choices.append(box)
    choices.sort(key=lambda b:b[3],reverse=True)
    if not choices or len(choices)>1 and choices[0][3]-choices[1][3]<5:
        return None
    return choices[0][:4]


def associate(last, boxes):
    """Short links only. Stop rather than switching to an overlapping vehicle."""
    candidates=[]
    for box in boxes:
        if box[4]<.38 or width(box)<11 or not .71<=width(box)/width(last)<=1.4:
            continue
        delta=hypot(cx(box)-cx(last),box[3]-last[3])/width(last)
        score=delta+.6*abs(width(box)/width(last)-1)
        if score<=.44:
            candidates.append((score,box[:4]))
    candidates.sort()
    if not candidates or len(candidates)>1 and candidates[1][0]-candidates[0][0]<.12:
        return None
    return candidates[0][1]


def resolve_target(rows,seed):
    t,*box=seed
    if not 0<=rows[-1][0]-t<=.56:
        return None
    last=None
    for stamp,boxes,_ in rows:
        if stamp<t:
            continue
        if (last is None and stamp!=t) or (last is not None and stamp-last>.14):
            return None
        box=associate(box,boxes)
        if box is None:
            return None
        last=stamp
    return box if last==rows[-1][0] else None


def history(rows,box):
    if box is None:
        return []
    track=[(rows[-1][0],box)]
    for stamp,boxes,_ in reversed(rows[:-1]):
        if track[-1][0]-stamp>.14:
            break
        box=associate(track[-1][1],boxes)
        if box is None:
            break
        track.append((stamp,box))
    return track[::-1]


def rank(target,lead):
    if not target or not lead:
        return 'unknown'
    diff=target[3]-lead[3]
    limit=max(5,.075*max(width(target),width(lead)))
    if diff>limit and width(target)>1.2*width(lead):
        return 'between'
    if diff < -limit and width(lead)>1.2*width(target):
        return 'beyond'
    return 'unknown'


def trend(track,feature):
    # Median of separated slopes suppresses individual jittering detections.
    recent=[(t,feature(b)) for t,b in track if t>=track[-1][0]-1.05]
    slopes=[(b-a)/(j-i) for (i,a),(j,b) in combinations(recent,2) if j-i>.34]
    return median(slopes) if len(slopes)>=5 else None


def project(track,seconds):
    if len(track)<8:
        return None
    x,y,r,b=track[-1][1]
    w=r-x
    u=lambda a:(cx(a)-300)/width(a)
    inv=lambda a:1/width(a)
    du=trend(track,u)
    di=trend(track,inv)
    db=trend(track,lambda a:a[3])
    if None in (du,di,db):
        return None
    # Continue recent apparent motion in inverse-scale coordinates, damping long extrapolation.
    dt=seconds/(1+.18*seconds)
    scale=1+dt*w*di
    if not .54<scale<1.9:
        return None
    mid=300+((x+r)*.5-300 + du*w*dt)/scale
    bottom=b+db*dt
    if not 0<mid<640 or not 0<bottom<360:
        return None
    return [round(v,2) for v in (mid-w/(2*scale),bottom-(b-y)/scale,mid+w/(2*scale),bottom)]


def predict(rows,stamp,seed):
    """Freeze a forecast before looking at later detections or any private annotations."""
    past=[r for r in rows if stamp-2.2<=r[0]<=stamp]
    if not past or past[-1][0]!=stamp or any(a[0]>=b[0] for a,b in zip(past,past[1:])):
        raise ValueError('预测帧时间缺失或无序')
    lines=corridor(past)
    target=resolve_target(past,seed)
    lead=front(past[-1][1],target,lines) if target else None
    side,center=history(past,target),history(past,lead)
    votes=[]
    for (ts,a),(tc,b) in zip(reversed(side),reversed(center)):
        if ts!=tc or ts<stamp-.75 or a==b:
            break
        votes.append(rank(a,b))
    order=rank(target,lead)
    if len(votes)<7 or votes.count(order)<len(votes)*.75:
        order='unknown'
    if not target:
        reason='右车关联中断'
    elif not lines:
        reason='右侧车道线不稳定'
    elif not lead:
        reason='未能锁定本车道前车'
    elif len(votes)<7:
        reason='两车共同可见时间不足'
    elif order=='unknown':
        reason='框底高低与宽度差不足以区分前后'
    else:
        reason=''
    stages=[]
    speed=trend(side,cx) if len(side)>=8 else None
    for sec in HORIZONS:
        a,b=project(side,sec),project(center,sec)
        future=rank(a,b)
        slot=order if order==future else 'unknown'
        # A projected change in relative depth is a hypothesis only. Do not
        # promote it to a confident order while the two cues are still split.
        hint=future if len(votes)>=7 and slot=='unknown' else 'unknown'
        # Estimate proximity to the current lane boundary, not whether crossing is certain.
        gap=None
        if a and lines and lane_range(lines,a[3]):
            gap=round((cx(a)-line_at(lines[1],a[3]))/width(a),3)
        linear=round(cx(target)+speed*sec,3) if speed is not None else None
        stages.append(dict(seconds=sec,target=a,lead=b,gap=gap,slot=slot,hint=hint,linear=linear))
    def trail(track):
        return [[t,*b] for t,b in track if stamp-t<=1.3]
    return dict(time=stamp,target=target,lead=lead,lines=lines,order=order,
                reason=reason,support=len(votes),targetTrail=trail(side),
                leadTrail=trail(center),forecasts=stages)
