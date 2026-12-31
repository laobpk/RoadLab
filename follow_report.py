"""Render one review per first approach. Later triggers only affect navigation."""
import json

from follow_replay import CONFIRM, LABELS, replay
from gpu_replay import ROOT, atomic
from interaction_data import DEST, FOLLOW_SECONDS, PAST


def dropout(section, seed, frames, release):
    """Replay with exactly one detection hidden just before the first release.

    The intervention time is retrospective. No fault result can feed back into
    the unmodified run. Raw images, lane marks and timestamps are unchanged.
    """
    if not release:
        return None
    tick = release-1
    role = frames[release]['role']
    box = frames[tick][role]
    time = frames[tick]['time']
    changed = []
    removed = 0
    for t,boxes,lines in section:
        if t == time:
            kept = [b for b in boxes if b[:4]!=box]
            removed = len(boxes)-len(kept)
            boxes = kept
        changed.append([t,boxes,lines])
    if removed != 1:
        raise ValueError('缺帧对照未能唯一定位跟随对象')
    altered = replay(changed,seed,frames[0]['time'])
    if altered[:tick] != frames[:tick]:
        raise ValueError('缺帧干预影响了过去的判断')
    remembered = replay(changed,seed,frames[0]['time'],short_memory=True)
    def summary(steps):
        return dict(release=next((i for i,s in enumerate(steps) if s['released']), None),
                    states=[s['state'] for s in steps], proof=[s['proof'] for s in steps])
    memory = summary(remembered)
    memory['reused'] = bool(remembered[tick+1].get('reused'))
    memory['discarded'] = None
    if memory['reused']:
        # Do not attribute a later, unrelated dropout to this intervention.
        for i in range(tick+2,len(remembered)):
            if remembered[i].get('discarded'):
                memory['discarded'] = i
                break
            if remembered[i]['released']:
                break
    return dict(tick=tick, role=role, memory=memory, **summary(altered))


def encounters(anchors, rows, gps):
    result = []
    for event in anchors:
        if not event['early']:
            continue
        start = event['time']
        # A later trigger cannot extend, shorten or reseed the decision history.
        section = [r for r in rows if start-PAST <= r[0] <= start+FOLLOW_SECONDS]
        frames = replay(section, event['seed'], start)
        # Outside replay: later trigger and GPS are for human review only.
        trigger = next((a for a in anchors if a['track']==event['track']
                        and a['mode']!='approach'), None)
        points = [[t,v] for t,v in gps if start <= t <= frames[-1]['time']]
        def first(condition):
            return next((i for i,s in enumerate(frames) if condition(s)), None)
        markers = dict(entry=first(lambda s:s['active']),
                       ease=first(lambda s:s['state']=='ease'),
                       handover=first(lambda s:s['role']=='target'),
                       release=first(lambda s:s['released']))
        result.append(dict(time=start, selected=trigger['time'] if trigger else None,
                           mode=trigger['mode'] if trigger else 'approach',
                           frames=frames, markers=markers, gps=points,
                           dropout=dropout(section,event['seed'],frames,markers['release'])))
    return result


def publish(trips):
    data = dict(trips=trips, labels=LABELS, confirm=CONFIRM, seconds=FOLLOW_SECONDS)
    raw = json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'))
    page = DEST / 'follow.html'
    template = (ROOT/'follow.html').read_text(encoding='utf8')
    if template.count('/*REPORT*/null')!=1:
        raise ValueError('连续跟车模板缺少数据入口')
    atomic(DEST/'follow.json',raw)
    atomic(page,template.replace('/*REPORT*/null',raw.replace('<','\\u003c')))
    print('连续跟车报告',page)
    return page
