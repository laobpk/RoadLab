"""Retrospective same-lead evidence after Daily's existing approach cues.

Do not use these labels to trigger an action. Neither a smaller image nor
a change in our GPS speed identifies a pedal, a distance, or a clear lane.
"""
from bisect import bisect_left
from statistics import median

from flow_anticipation import _slot
from follow_replay import lane_pair
from interaction import associate, front, width


LABELS = dict(opening='前车框先大后小', closing='前车框持续变大', level='趋势未确认',
              lateral='横移干扰', lost='同车证据中断')


def _result(trail, kind, reason, t=None):
    return dict(kind=kind, label=LABELS[kind], reason=reason,
                t=trail[-1][0] if t is None else t, trail=trail)


def _trend(trail):
    # Compare three-frame medians. One isolated expansion or dip is not a turn.
    def window(j):
        points=trail[j:j+3]
        return median(width(p[1:]) for p in points),median(p[4] for p in points)

    first=window(0)
    mid=window(len(trail)//2-1)
    last=window(len(trail)-3)
    # Use the bottom from the very same window as the width peak.
    peak=max(window(j) for j in range(len(trail)-5))
    retreat=max(4,.08*peak[0])
    if (peak[0]-last[0]>=retreat and peak[1]-last[1]>=2 and
            all(peak[0]-width(p[1:])>=retreat and peak[1]-p[4]>=2 for p in trail[-2:])):
        return _result(trail,'opening',
                       f'从峰值窗到末窗，框宽 {peak[0]:.1f} → {last[0]:.1f} px，'
                       f'底边上移 {peak[1]-last[1]:.1f} px。')
    if (all(b[0]-a[0]>=max(4,.08*a[0]) and b[1]-a[1]>=2
            for a,b in ((first,mid),(mid,last))) and
            width(trail[-1][1:])>=last[0]-1 and trail[-1][4]>=last[1]-1):
        return _result(trail,'closing',
                       f'首、中、末窗框宽 {first[0]:.1f} → {mid[0]:.1f} → {last[0]:.1f} px，'
                       f'底边下移 {last[1]-first[1]:.1f} px。')
    return _result(trail,'level','同车框宽与底边未同时达到变化门槛，不能据此判断间距稳定。')


def _next_box(rows, j, previous):
    if not .10<rows[j][0]-rows[j-1][0]<=.80:
        return None
    box=associate(previous,rows[j][1])
    if (box is not None and associate(box,rows[j-1][1])==previous and
            width(box)>=15 and box[3]-box[1]>=10 and 174<=box[3]<=270):
        return box


def _connected(rows, start, end):
    """Box continuity only. Two non-overlapping cues need not be independent.

    Ignore lane role here because both cars can move between lanes. This hint
    must never be used to repair a lost lead in the actual six-second review.
    """
    i,point=start
    j,target=end
    box=point[1:]
    for k in range(i+1,j+1):
        box=_next_box(rows,k,box)
        if box is None:
            return False
    return j>i and box==target[1:]


def _follow(rows, start, point, end):
    trail=[point]
    previous=point[1:]
    positions=[]
    missing=0
    for j in range(start,len(rows)):
        t,boxes,lines=rows[j]
        if t>end:
            break
        if j>start:
            box=_next_box(rows,j,previous)
            if box is None:
                return _result(trail,'lost','采样或前车匹配中断，未跨帧续接其他车辆。',t)
            trail.append([t,*box])
            previous=box

        pair=lane_pair(lines)
        if not pair:
            missing+=1
            if missing>2:
                return _result(trail,'lost','连续三帧缺少双侧标线，本车道归属不明。')
            continue
        missing=0
        pos=_slot(previous,pair)
        if pos is None:
            return _result(trail,'lost','无法确认前车在本车道的位置。')
        positions.append(pos)
        if max(positions)-min(positions)>.30 or abs(pos)>.36:
            return _result(trail,'lateral','车框相对标线明显横移，不能归结为纵向距离变化。')
        if front(boxes,None,pair)!=previous:
            return _result(trail,'lost','原车不再是唯一明确的本车道前车。')

    if len(trail)<9 or end-trail[-1][0]>.6 or missing>=2 or len(positions)*2<len(trail):
        return _result(trail,'lost','末段缺少前车或标线支持，未把出画当成拉开。')
    return _trend(trail)


def review(rows, research):
    """Attach after selection and pairing. Keep all cues and controls intact."""
    times=[r[0] for r in rows]
    previous=None
    for item in research['comparisons']:
        cue=item['cue']
        t=cue['seen']
        i=bisect_left(times,t)
        if i==len(rows) or times[i]!=t:
            raise ValueError('接近提示与原片采样时刻不一致')
        point=research['observations'][i]['path'][-1]
        if point[0]!=t:
            raise ValueError('接近提示与原片采样时刻不一致')
        # The already reviewed crossing may outlive the original track.
        # Stop matching there even when a different lead comes into view.
        crossing=next((x['t'] for x in research['lateral'] if t<=x['t']<=cue['end']),None)
        result=_follow(rows,i,point,cue['end'] if crossing is None else crossing)
        if crossing is not None:
            result=_result(result['trail'],'lateral',
                           '检验窗口内检出标线过轴，无法单独判断纵向变化。',crossing)
        if previous is not None and _connected(rows,previous,(i,point)):
            result['prevSeen']=previous[1][0]
        previous=(i,point)
        cue['release']=result
