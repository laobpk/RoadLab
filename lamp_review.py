"""Compare rear light candidates with independent motion observations."""
from bisect import bisect_left, bisect_right
import hashlib
import json
from pathlib import Path

import lamp_detail
import lamp_pixels
from lamp_signal import observe
from flow_anticipation import tests_at_fixes
from gpu_replay import atomic, SESSIONS
from merge_signal import regular_rows
from interaction import associate


def outcome(groups,t):
    """Approximately six seconds from the first GPS fix at or after confirmation."""
    for g in groups:
        if not g or not g[0][0]<=t<=g[-1][0]:
            continue
        i=bisect_left(g,[t])
        part=g[i:i+7]
        if len(part)<7 or any(not .75<=b[0]-a[0]<=1.25 for a,b in zip(part,part[1:])):
            return None
        if part[0][0]-t>1.25 or abs(part[-1][0]-part[0][0]-6)>.35:
            return None
        low,v=min(part[1:],key=lambda p:p[1])
        delta=part[0][1]-v
        return dict(gps=part[0][0],v=part[0][1],end=part[-1][0],low=low,
                    delta=round(max(delta,0),1),drop=delta>=8)
    return None


def motion_check(rows,observations,i,event):
    """Do not credit a light with the approach of a different vehicle."""
    if event['role']!='lead':
        return None
    a=event['trail'][-1]['box']
    t=event['t']
    for j in range(i,len(rows)):
        u,boxes,_=rows[j]
        if u-t>6:
            break
        if j>i:
            if u-rows[j-1][0]>.8:
                break
            b=associate(a,boxes)
            if b is None or associate(b,rows[j-1][1])!=a:
                break
            a=b
        o=observations[j]
        if o.get('path') and o['path'][-1][1:]!=a:
            break
        if 'since' in o:
            return o['since']
    return None


def annotate(events,rows,groups,research):
    ts=[row[0] for row in rows]
    et=[e['t'] for e in events]
    observations=research['observations']
    for e in events:
        t=e['t']
        e['seen']=t
        e['motion']=motion_check(rows,observations,bisect_left(ts,t),e)
        e['end']=t+6
        e.update(outcome(groups,t) or {})
    # Keep exactly the original eligibility and timing rules. Never retime
    # an alert to the first bright frame. These overlapping fixes are not trials.
    matrix={s:[0,0] for s in ('lead','side','both','uncertain','none')}
    for c in tests_at_fixes(groups,observations):
        t=c['t']
        recent=events[bisect_left(et,t-2):bisect_right(et,t)]
        roles={e['role'] for e in recent if e.get('detail')=='spot'}
        kind='both' if len(roles)>1 else next(iter(roles),'uncertain' if recent else 'none')
        matrix[kind][0]+=int(c['drop'])
        matrix[kind][1]+=1
    return dict(events=events,matrix=matrix)


def build(path,data,trip,version,*,extract=False):
    cache=path.parent/'lamp-review.json'
    tag=[version,lamp_pixels.fingerprint(data['key'])]
    if cache.exists():
        try:
            match=json.loads(cache.read_bytes())
            if match['tag']==tag:
                return match['result']
        except (ValueError,KeyError,TypeError):
            pass
    rows=list(regular_rows(data['rows']))
    video=SESSIONS/trip['id']/'camera.mp4'
    evidence=lamp_pixels.load(video,rows,data['key'],path.parent/'lamp-metrics.npz',extract=extract)
    if evidence is None:
        return None
    coverage=dict(rows=0,far=0,successive=0)
    events=list(observe(rows,*evidence,coverage=coverage))
    if events and extract:
        try:
            details=[lamp_detail.classify(a) for a in lamp_detail.patches(video,events)]
            for event,detail in zip(events,details,strict=True):
                event['detail']=detail
        except (ValueError,ImportError,RuntimeError,OSError) as exc:
            print(trip['id'],'原片局部复核不可用，保留待核记录',exc,flush=True)
            for event in events:
                event.pop('detail',None)
    result=annotate(events,rows,trip['groups'],trip['_research'])
    result['coverage']=coverage
    # A read-only refresh must not prevent the next --lights run from
    # completing a missing spatial check.
    if any('detail' not in e for e in events):
        return result
    atomic(cache,json.dumps(dict(tag=tag,result=result),separators=(',',':'),allow_nan=False))
    return result


def version(base):
    digest=hashlib.sha256(base.encode())
    for module in ('lamp_review','lamp_detail','lamp_signal','distance_context'):
        digest.update(Path(__file__).with_name(module+'.py').read_bytes())
    return digest.hexdigest()
