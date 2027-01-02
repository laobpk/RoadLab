"""What was visible at the original approach cue, using four frames up to 'seen'.

Independent of speed outcomes, later lane changes and the six-second follow-up.
Coordinates are in the uncalibrated 640 x 360 detector view.
"""
from bisect import bisect_left

from distance_context import classify, _slot
from flow_anticipation import _track, _motion
from follow_replay import lane_pair
from interaction import cx, rank, width
from merge_watch import right_boundary


def _support(lines):
    # Match lane_pair's mirrored left fit, retaining the observed y limits
    # discarded by that function. The intersection may be empty.
    right=right_boundary(lines)
    left=right_boundary([[y,*(600-x for x in reversed(xs))] for y,*xs in lines])
    if left and right:
        lo=max(left[2],right[2])
        hi=min(left[3],right[3])
        if lo<=hi:
            return [lo,hi]


def _far(boxes,pair,roles,span):
    """Report a projection, an obstruction or missing evidence. Never infer free space."""
    if 'lead' not in roles or not span:
        return dict(kind='unsupported')
    lo,hi=span
    if 'far' in roles:
        y=boxes[roles.index('far')][3]
        return dict(kind='projection',outside=not lo<=y<=hi)
    # A smaller box near the projected centre can overlap the lead. Only
    # describe this ambiguity, never promote a rejected box to a far car.
    lead=boxes[roles.index('lead')]
    for b in boxes:
        slot=_slot(b,pair)
        if (not slot or abs(slot[0])>.22 or abs(slot[0])+slot[1]>.5 or
                rank(b,lead)!='beyond' or b[4]<.55 or width(b)>.70*width(lead)):
            continue
        w=max(0,min(b[2],lead[2])-max(b[0],lead[0]))
        h=max(0,min(b[3],lead[3])-max(b[1],lead[1]))
        overlap=w*h/(width(b)*(b[3]-b[1]))
        if overlap>.30:
            return dict(kind='overlap',percent=round(100*overlap),
                        extra=round(max(lo-b[3],b[3]-hi,0),1))
    return dict(kind='missing')


def _neighbors(history,roles,lead):
    # Reuse the original motion gate. Count strict per-frame projected
    # roles only for one and the same track, not a succession of side cars.
    support=[]
    # Keep the exact neighbour highlighted by flow_anticipation._observe,
    # even if a second simultaneous track has a stronger projection.
    joint=None
    for box in sorted(history[-1][1],key=lambda b:-b[3]):
        if box[4]<.50 or box[:4]==lead:
            continue
        side=1 if cx(box)>cx(lead) else -1
        track=_track(history,box[:4],side)
        motion=_motion(track) if track else None
        if not motion:
            continue
        count=sum(any(r=='side' and b[:4]==p[1:] for r,b in zip(labels,boxes))
                  for p,(_,boxes,_),labels in zip(track,history,roles))
        support.append(count)
        if motion['closing'] and joint is None:
            joint=count
    # None means no qualifying track, 0 means a track without strict support.
    return max(support,default=None),joint


def _visibility(window,lead):
    history=[(t,boxes,lane_pair(lines)) for t,boxes,lines in window]
    roles=[classify(row) for row in window]
    span=_support(window[-1][2])
    side,joint=_neighbors(history,roles,lead)
    return dict(marks=sum(bool(pair) for _,_,pair in history),span=span,bottom=lead[3],
                side=side,joint=joint,far=_far(history[-1][1],history[-1][2],roles[-1],span))


def review(rows,research):
    """Annotate selected cues without altering comparisons, controls or detector caches."""
    times=[r[0] for r in rows]
    for item in research['comparisons']:
        cue=item['cue']
        t=cue['seen']
        i=bisect_left(times,t)
        if i<3 or i==len(rows) or times[i]!=t or t>cue['t']:
            raise ValueError('观察时刻与原片时间不一致')
        window=rows[i-3:i+1]
        path=research['observations'][i]['path']
        if [p[0] for p in path]!=times[i-3:i+1] or any(
                not .10<b[0]-a[0]<=.80 for a,b in zip(window,window[1:])):
            raise ValueError('前车轨迹与四帧采样不一致')
        cue['visibility']=_visibility(window,path[-1][1:])
