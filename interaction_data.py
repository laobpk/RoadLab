"""Build short, native-PTS observation windows without touching the Daily results."""
from functools import lru_cache
import hashlib
import json

from gpu_replay import CudaDetector, KNOWN_MODEL, MODEL, SESSIONS, OUTPUT, atomic, key
from merge_watch import DEST, run
from merge_signal import extract
from trip_context import missing_frames

PAST, FUTURE = 2.2, 2.15
# Every first approach gets the same review length, even without a later trigger.
FOLLOW_SECONDS = 14


@lru_cache(maxsize=1)
def detector():
    if hashlib.sha256(MODEL.read_bytes()).hexdigest()!=KNOWN_MODEL:
        raise ValueError('请核对本地 YOLOP 权重版本')
    return CudaDetector()


def anchors(tracks):
    """A frame for every approach, plus the later first trigger when present."""
    result=[]
    for index,tr in enumerate(tracks):
        if tr.approach is None:
            continue
        times=[t for t in (tr.motion,tr.decision) if t is not None]
        trigger=min(times) if times else None
        for t in sorted({tr.approach,trigger} - {None}):
            # The model sees only the past identity seed. No future track or driver notes.
            seed=next(row[:5] for row in reversed(tr.samples) if row[0]<=t)
            journey=[r[:5] for r in tr.samples if tr.approach<=r[0]<t and t-tr.approach<=12]
            result.append(dict(time=t,seed=seed,early=t==tr.approach,journey=journey,track=index,
                               mode=('joint' if t==tr.decision else 'motion') if t==trigger else 'approach'))
    return sorted(result,key=lambda e:e['time'])


def windows(events, duration):
    merged=[]
    for e in sorted(events,key=lambda x:x['journey'][0][0] if x['journey'] else x['time']):
        start=max(0,(e['journey'][0][0] if e['journey'] else e['time'])-PAST)
        ahead=FOLLOW_SECONDS+.01 if e['early'] else FUTURE
        end=min(e['time']+ahead,duration)
        if merged and start<=merged[-1][1]:
            merged[-1][1]=max(end,merged[-1][1])
        else:
            merged.append([start,end])
    return merged


def dense(name, data, intervals):
    folder=SESSIONS/name
    dest=DEST/'dense'
    dest.mkdir(parents=True,exist_ok=True)
    cache=dest/(name+'.json')
    base={r[0]:r for r in data['rows']}
    extra=OUTPUT/name/'extra-frames.json'
    if extra.is_file():
        prior=json.loads(extra.read_text(encoding='utf8'))
        if prior.get('key')==data['key']:
            base.update((r[0],r) for r in prior['rows'])
    if not intervals:
        return []
    if cache.is_file():
        prior=json.loads(cache.read_text(encoding='utf8'))
        if prior.get('key')==data['key']:
            if prior.get('windows')==intervals:
                return prior['rows']
            base.update((r[0],r) for r in prior['rows'])
    net=detector()
    fresh=list(missing_frames(folder/'camera.mp4',intervals,set(base),net))
    base.update((r[0],r) for r in fresh)
    rows=[base[t] for t in sorted(base) if any(a<=t<b for a,b in intervals)]
    if key(folder,[])!=data['key']:
        raise ValueError('原片或分析代码已变化，请重新运行 Daily')
    atomic(cache,json.dumps(dict(key=data['key'],windows=intervals,rows=rows,audit=net.audit),
                            allow_nan=False,separators=(',',':')))
    print(name,'补算',len(fresh),'帧，与已有结果合并后',len(rows),'帧',flush=True)
    return rows


def load(name):
    data=json.loads((OUTPUT/name/'analysis.json').read_text(encoding='utf8'))
    if data['key']!=key(SESSIONS/name,[]):
        raise ValueError('Daily 结果已过期')
    stream=extract(SESSIONS/name/'camera.mp4',data,DEST/(name+'.json'))
    events=anchors(run(data['rows'],stream))
    rows=dense(name,data,windows(events,data['duration']))
    return events,rows
