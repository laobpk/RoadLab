"""Look for a change in three rear light regions. No GPS or future observations."""
from dataclasses import dataclass
from collections import deque
import numpy as np

from distance_context import classify
from interaction import associate, width

# Crops normalized to 40 x 30. High centre and left/right rear light regions.
ZONES=((13,0,27,10),(0,4,12,19),(28,4,40,19))


def metrics(colors):
    """Red support, white cores, red intensity. A white core alone cannot trigger."""
    for i in range(0,len(colors),256):
        rgb=colors[i:i+256].astype(np.float32)
        r,g,b=rgb.transpose(3,0,1,2)
        red=np.clip((r-130)/85,0,1)*np.clip(np.minimum(r-g,1.25*(r-b))/70,0,1)
        white=(r>240)&(g>170)&(b>125)
        out=[]
        for x,y,u,v in ZONES:
            k=np.s_[:,y:v,x:u]
            out.extend([red[k].sum((1,2)),white[k].sum((1,2)),r[k].mean((1,2))])
        amber=(r>195)&(g>106)&(g-b>50)&(r-b>90)
        out.extend([red[:,:8,13:20].sum((1,2)),red[:,:8,20:27].sum((1,2)),
                    amber[:,:20].sum((1,2)),red[:,20:].sum((1,2))])
        yield from np.stack(out,axis=1)


def changed(before,after):
    """A sizeable simultaneous change is required, scaled to preceding illumination."""
    # Both halves of the high centre must brighten. Reject amber flashes
    # and vehicles with a bright low strip reflected into the upper body.
    if (min(after[9:11]-before[9:11])<2 or after[11]>24 or before[12]>70):
        return False
    before=before[:9].reshape(3,3)
    after=after[:9].reshape(3,3)
    support=after[:,0]-before[:,0]
    energy=support+.65*(after[:,1]-before[:,1])
    intensity=after[:,2]-before[:,2]
    bright=before[:,0].mean()>18
    if after[0,0]<6 or support[0]<max(5,.25*before[0,0]) or intensity[0]<(21 if bright else 12):
        return False
    for k in (1,2):
        if (after[k,0]<6 or energy[k]<max(2.4,.20*before[k,0])
                or intensity[k]<(10 if bright else 4)):
            return False
    return True


@dataclass
class Patch:
    t: float
    box: list
    role: str
    values: np.ndarray


def _candidate(track):
    if len(track)<4 or track[-1].t-track[-4].t<1.24:
        return False
    window=list(track)[-4:]
    if window[-1].role not in ('lead','side') or any(p.role!=window[-1].role for p in window):
        return False
    base=(window[0].values+window[1].values)/2
    # Reject flicker in the baseline and a sudden re-crop onto a different lamp.
    if abs(window[0].values[2]-window[1].values[2])>24:
        return False
    if max(width(p.box) for p in window)>1.55*min(width(p.box) for p in window):
        return False
    return all(changed(base,p.values) for p in window[2:])


def _event(track):
    window=list(track)[-4:]
    def snapshot(p):
        return dict(t=p.t,box=p.box,red=[round(float(x),1) for x in p.values[:9:3]])
    return dict(t=window[-1].t,onset=window[-2].t,role=window[-1].role,
                trail=[snapshot(p) for p in window])


def observe(rows,indices,values,coverage=None):
    """Per-frame, reversible box association. Drop an identity on the first gap."""
    previous={}
    old_boxes=[]
    pairs=iter(zip(indices,values,strict=True))
    pair=next(pairs,None)
    recent={}
    projected=False
    for i,row in enumerate(rows):
        t,boxes,_=row
        roles=classify(row)
        if coverage is not None:
            # Count geometrical opportunities only. Even two successive
            # candidates would not establish that they are the same car.
            coverage['rows']+=1
            coverage['far']+=int('far' in roles)
            coverage['successive']+=int(projected and 'far' in roles and t-rows[i-1][0]<=.8)
            projected='far' in roles
        tracks={}
        while pair is not None and pair[0][0]==i:
            (_,j),features=pair
            box=boxes[j][:4]
            role=roles[j]
            pair=next(pairs,None)
            if role not in ('lead','side') or width(box)<18:
                continue
            old=associate(box,old_boxes)
            track=None
            if old and associate(old,boxes)==box:
                track=previous.get(tuple(old))
            if not track or not .15<t-track[-1].t<=.8:
                track=deque(maxlen=10)
            track.append(Patch(t,box,role,features))
            tracks[tuple(box)]=track
            if _candidate(track):
                # Same vehicle cannot be counted again while its last event is in this track.
                if any((p.t,tuple(p.box)) in recent for p in track):
                    continue
                recent[(t,tuple(box))]=True
                yield _event(track)
        previous,old_boxes=tracks,boxes
        if recent:
            recent={k:v for k,v in recent.items() if t-k[0]<=4}
    if pair is not None:
        raise ValueError('灯区颜色与检测行不一致')


def run(rows,indices,colors):
    return list(observe(rows,indices,metrics(colors)))
