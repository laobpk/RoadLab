"""Follow two frozen detections into held-out frames, independently of the forecast.

Only observed 640x360 boxes are returned. Agreement is with detections from
the same camera and detector, not a ground-truth vehicle identity or distance.
"""
from math import hypot, isfinite


def _area(box):
    return (box[2]-box[0]) * (box[3]-box[1])


def _intersection(a, b):
    return (max(0, min(a[2], b[2])-max(a[0], b[0])) *
            max(0, min(a[3], b[3])-max(a[1], b[1])))


def _valid(box):
    if box is None or len(box)<4 or not all(map(isfinite,box[:4])):
        return False
    x,y,r,b = box[:4]
    return x>=0 and y>=0 and r<=640 and b<=360 and r-x>=7 and b-y>=6


def _distance(a, b):
    """Tight local gates with some tolerance for quantization of small boxes."""
    w,h = a[2]-a[0], a[3]-a[1]
    dw,dh = abs(b[2]-b[0]-w), abs(b[3]-b[1]-h)
    dx,dy = abs(b[0]+b[2]-a[0]-a[2])/2, abs(b[3]-a[3])
    if (dw > max(.29*w, 3) or dh > max(.29*h, 3)
            or dx > max(.28*w, 3) or dy > max(.20*h, 2.5)):
        return None
    overlap = _intersection(a,b)
    if overlap / (_area(a)+_area(b)-overlap) < .38:
        return None
    return hypot(dx/w,dy/h) + .45*(dw/w+dh/h)


def _obstruction(box, boxes):
    if min(box[0], box[1], 640-box[2], 360-box[3]) < 1:
        return '检测框触及画面边缘'
    for other in boxes:
        # A large foreground car may hide a small one but remain observable itself.
        if (other is not box and other[3] >= box[3]-2
                and _intersection(box,other) > .35*_area(box)):
            return '框重叠，目标可能被遮挡'
    return ''


class _Follow:
    def __init__(self, t, box):
        self.box = list(box[:4]) if _valid(box) else None
        self.seen = t
        self.misses = 0
        self.lost = '' if self.box else '冻结帧没有可用目标'

    def propose(self, t, detections, rivals):
        if self.lost:
            return None
        if t-self.seen > .21:
            self.lost = '观测中断过久'
            return None
        ranked = sorted((cost,i) for i,box in enumerate(detections)
                        if (cost := _distance(self.box,box)) is not None)
        if not ranked:
            self.misses += 1
            self.lost = _obstruction(self.box,detections)
            if not self.lost and self.misses > 2:
                self.lost = '连续丢失目标'
            return None
        best,i = ranked[0]
        box = detections[i]
        # Reject a split as well as taking a nearby untracked vehicle's detection.
        if ((len(ranked) > 1 and ranked[1][0]-best <= .10)
                or any((score := _distance(other,box)) is not None and score <= best+.10
                       for other in rivals)):
            self.lost = '相邻车辆匹配有歧义'
            return None
        self.lost = _obstruction(box,detections)
        return None if self.lost else i


def group_follow(rows, start_time, target, lead, verify_times):
    """Check exact post-freeze PTS in caller order. Reasons are empty on success.

    A missing requested frame retains the requested timestamp and no boxes.
    Ambiguity permanently retires that identity. A short isolated miss can
    recover on a later actual detection, never by filling a requested frame.
    """
    times = list(verify_times)
    if not isfinite(start_time) or not all(isfinite(t) and t > start_time for t in times):
        raise ValueError('核对时刻必须在冻结帧之后')
    answers = [dict(time=t,target=None,lead=None,targetReason='缺少对应帧',leadReason='缺少对应帧')
               for t in times]
    remaining = set(range(len(times)))
    tracks = {'target': _Follow(start_time,target), 'lead': _Follow(start_time,lead)}
    previous = [tr.box for tr in tracks.values() if tr.box]
    for tr in tracks.values():
        if tr.box:
            tr.lost = _obstruction(tr.box,previous)
    last = start_time
    for t,boxes,_ in rows:
        if not remaining:
            break
        if t <= start_time:
            continue
        if not isfinite(t) or t <= last:
            raise ValueError('核对帧时间戳必须严格递增')
        last = t
        detections = [list(b[:4]) for b in boxes if len(b)>=5 and .45<=b[4]<=1 and _valid(b)]
        choices = {name:tr.propose(t,detections,[b for b in previous if b is not tr.box])
                   for name,tr in tracks.items()}
        if choices['target'] is not None and choices['target']==choices['lead']:
            for tr in tracks.values():
                tr.lost = '两个目标争用同一检测框'
        result = dict(time=t)
        for name,tr in tracks.items():
            i = choices[name]
            if i is not None and not tr.lost:
                tr.box,tr.seen,tr.misses = detections[i],t,0
                result[name],result[name+'Reason'] = tr.box,''
            else:
                result[name],result[name+'Reason'] = None,tr.lost or '本帧未匹配'
        previous = detections
        for idx in tuple(remaining):
            if abs(times[idx]-t) <= 1.01e-6:
                answers[idx] = result.copy()
            if times[idx]-t <= 1.01e-6:
                remaining.remove(idx)
    return answers
