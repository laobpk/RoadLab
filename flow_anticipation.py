"""Camera-only evidence on every regular Daily row. GPS is used only for evaluation.

Images show relative motion and support no attribution to a particular pedal,
decision or vehicle. All measurements are in the fixed 640 x 360 crop.
"""
from bisect import bisect_right
from collections import Counter, deque
from statistics import median

from follow_replay import lane_pair
from interaction import associate, cx, front, lane_range, width

SPEED = 80
PREVIOUS, FUTURE = 3, 6
ALREADY, DROP = 3, 8
STATES = ('joint','closing','quiet','unknown')


def _slot(box, pair):
    bounds = lane_range(pair, box[3])
    if not bounds:
        return None
    a,b = bounds
    return (cx(box)-(a+b)/2)/(b-a)


def _track(past, box, side=0):
    """Match backwards and forwards, one vehicle, no skipped camera observations."""
    if len(past)<4 or past[-1][0]-past[0][0] < 1.25:
        return None
    points = []
    slots = []
    for i in range(len(past)-1,-1,-1):
        t, boxes, pair = past[i]
        if i < len(past)-1:
            last = points[-1][1:]
            box = associate(last,boxes)
            if not box or associate(box,past[i+1][1]) != last:
                return None
        if width(box)<15 or not 174<=box[3]<=270 or box[3]-box[1]<10:
            return None
        if pair:
            pos = _slot(box,pair)
            if pos is None or abs(pos-side) > (.36 if side==0 else .45):
                return None
            if side==0 and front(boxes,None,pair)!=box:
                return None
            slots.append(pos)
        points.append([t,*box])
    if len(slots)<3 or max(slots)-min(slots)>.30:
        return None
    return points[::-1]


def _motion(points):
    # Use only separated pairs to avoid amplifying jitter between close frames.
    widths = []
    bottoms = []
    for i,(t,x,_,r,b) in enumerate(points):
        for u,l,_,h,y in points[i+1:]:
            if u-t>=.8:
                widths.append(100*((h-l)/(r-x)-1)/(u-t))
                bottoms.append((y-b)/(u-t))
    if len(widths)<2:
        return None
    growth,down = median(widths),median(bottoms)
    a,z=points[0][1:],points[-1][1:]
    closing = (growth>=10 and down>=1.5 and width(z)-width(a)>=4 and z[3]-a[3]>=2
               and width(z)>=width(points[-2][1:])-1 and z[3]>=points[-2][4]-1)
    return dict(growth=round(growth,1),down=round(down,1),closing=closing)


def _observe(past):
    t,boxes,pair = past[-1]
    unknown=dict(t=t,state='unknown')
    if not pair:
        return dict(unknown,reason='双侧标线不足')
    b = front(boxes,None,pair)
    if not b:
        return dict(unknown,reason='前车不明确')
    path = _track(past,b)
    m = _motion(path) if path else None
    if not m:
        return dict(unknown,reason='同车连续证据不足')
    o=dict(t=t,state='closing' if m['closing'] else 'quiet',path=path,
           growth=m['growth'],down=m['down'])
    # Adjacent vehicle evidence needs its own unambiguous track. Absence
    # does not establish a clear lane or an available gap.
    if m['closing']:
        for a in sorted(boxes, key=lambda a:-a[3]):
            if a[4]<.5 or a[:4]==b:
                continue
            side = 1 if cx(a)>cx(b) else -1
            neighbor = _track(past,a[:4],side)
            other = _motion(neighbor) if neighbor else None
            if other and other['closing']:
                o.update(state='joint',neighbor=neighbor,side='R' if side==1 else 'L')
                break
    return o


def observe(rows):
    """Stream strictly forward. No GPS, trigger selection, lane change labels or future boxes."""
    history = deque(maxlen=4)
    previous = None
    for t,boxes,lines in rows:
        if history and not .10 < t-history[-1][0] <= .80:
            history.clear()
        history.append((t,boxes,lane_pair(lines)))
        current = _observe(history)
        if current['state'] in ('closing','joint'):
            # Retain the FIRST trigger only while the underlying tracks overlap.
            # A 1 Hz GPS evaluation tick can be much later than the camera evidence.
            if previous and 'since' in previous and previous['path'][1:]==current['path'][:-1]:
                current['since']=previous['since']
            else:
                current['since']=t
        previous=current
        yield current


def _valid(points):
    return all(.75<=b[0]-a[0]<=1.25 for a,b in zip(points,points[1:]))


def tests_at_fixes(groups, observations):
    """Sample every eligible GPS tick, never match it to a future camera observation.

    Adjacent targets overlap. Counts describe sampled seconds, not independent
    incidents. Non-overlapping examples are chosen later for replay only.
    """
    ts = [o['t'] for o in observations]
    for g in groups:
        for i in range(PREVIOUS,len(g)-FUTURE):
            t,v = g[i]
            if v<SPEED:
                continue
            pts = g[i-PREVIOUS:i+FUTURE+1]
            if not _valid(pts) or abs(pts[-1][0]-t-FUTURE)>.35 or abs(t-pts[0][0]-PREVIOUS)>.35:
                continue
            # Exclude ongoing falls, even when v recovered after a mid-window dip.
            if max(p[1]-q[1] for j,p in enumerate(pts[:PREVIOUS]) for q in pts[j+1:PREVIOUS+1])>=ALREADY:
                continue
            k=bisect_right(ts,t)-1
            newest=observations[k] if k>=0 and t-ts[k]<=.6 else None
            low,speed = min(g[i+1:i+FUTURE+1],key=lambda p:p[1])
            yield dict(t=t,v=v,prior=round(v-pts[0][1],2),end=pts[-1][0],seen=newest['t'] if newest else None,
                       since=newest.get('since') if newest else None,
                       state=newest['state'] if newest else 'unknown',drop=v-speed>=DROP,
                       low=low,delta=round(max(0,v-speed),1))


def tally(cases):
    total = Counter(c['state'] for c in cases)
    drops = Counter(c['state'] for c in cases if c['drop'])
    return {s:[drops[s],total[s]] for s in STATES}


def comparisons(cases):
    """Per drive, keep first cues at least 7 s apart. Match without future outcomes.

    This is offline pairing across the trip. Spacing prevents overlap with any
    of the selected cues. Speed outcomes and lateral labels are never matched on.
    """
    used = []
    out = []
    for c in cases:
        if c['state'] in ('joint','closing') and (not used or c['t']-used[-1]>=7):
            used.append(c['t'])
            out.append(dict(cue=c))
    pool=[c for c in cases if c['state']=='quiet']
    for item in out:
        cue=item['cue']
        candidates = [(abs(c['v']-cue['v'])/5+abs(c['prior']-cue['prior'])/2,c['t'],c)
                      for c in pool if abs(c['v']-cue['v'])<=5 and abs(c['prior']-cue['prior'])<=2
                      and abs(c['t']-cue['t'])>=15 and all(abs(c['t']-t)>=7 for t in used)]
        if candidates:
            _,t,control=min(candidates)
            item['control']=control
            used.append(t)
    return out


def annotate(c, lateral):
    """Retrospective only. A projected crossing may already be in progress."""
    cross = next((x for x in lateral if c['t']<x['t']<=c['end']),None)
    if not cross:
        return
    c['cross'] = dict(t=cross['t'],start=cross['start'],side=cross['side'],
                      later=cross['start']>c['t'])


def evaluate(rows, groups):
    from flow_lateral import crossings
    observations=list(observe(rows))
    at_fixes=list(tests_at_fixes(groups,observations))
    comparisons_by_time=comparisons(at_fixes)
    lateral=crossings(rows)
    for pair in comparisons_by_time:
        for c in pair.values():
            annotate(c,lateral)
    # Also keep examples of actual falls with no usable cue. Give each drive
    # equal space, avoiding a long queue of adjacent GPS ticks from one event.
    misses=[]
    for c in at_fixes:
        if (c['drop'] and c['state'] in ('quiet','unknown')
                and all(abs(m['t']-c['t'])>=10 for m in misses)
                and sum(m['state']==c['state'] for m in misses)<2):
            annotate(c,lateral)
            misses.append(c)
    return dict(samples=tally(at_fixes),comparisons=comparisons_by_time,misses=misses,
                observations=observations,lateral=lateral,falls=falls(groups))


def falls(groups):
    """For retrospective review only. Return peak and threshold crossing, not braking onset."""
    found=[]
    for g in groups:
        armed=True
        for i in range(1,len(g)):
            left = max(0,i-FUTURE)
            t,v = g[i]
            part = g[left:i+1]
            if not _valid(part):
                armed=True
                continue
            high,speed = max(part,key=lambda p:(p[1],p[0]))
            if t-high>FUTURE+.35:
                continue
            if speed-v < ALREADY:
                armed=True
            if speed-v >= DROP and armed:
                found.append(dict(t=high,threshold=t,delta=round(speed-v,1)))
                armed=False
    return found
