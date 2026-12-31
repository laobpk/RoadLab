"""Publish camera-only signals and their retrospective checks beside Flow."""
from bisect import bisect_left, bisect_right
import hashlib
import json

from flow_anchors import collect
from flow_anticipation import evaluate, STATES
from flow_yaw import evidence
from gpu_replay import ROOT, SESSIONS, atomic
from merge_signal import regular_rows


def source_version():
    digest=hashlib.sha256()
    for module in ('anticipation_report','flow_anticipation','flow_lateral','flow_yaw','traffic_flow',
                   'interaction','follow_replay','merge_watch','merge_signal'):
        digest.update((ROOT/(module+'.py')).read_bytes())
    return digest.hexdigest()


def review(path, data, trip, version):
    """Keep the full observations local, independent of highlights or anchor choices."""
    cache=path.parent/'anticipation-cache.json'
    folder=SESSIONS/path.parent.name
    tag=[version,data['key']]
    try:
        imu=(folder/'imu.csv').stat()
        tag.extend([imu.st_size,imu.st_mtime_ns])
    except OSError:
        pass
    if cache.is_file():
        try:
            saved=json.loads(cache.read_bytes())
            if saved['tag']==tag:
                return saved['result']
        except (ValueError,KeyError,TypeError):
            pass
    result=evaluate(list(regular_rows(data['rows'])),trip['groups'])
    lateral=result['lateral']
    for crossing,yaw in zip(lateral,evidence(folder,lateral)):
        if yaw:
            crossing['yaw']=yaw
    for pair in result['comparisons']:
        c=pair['cue']
        if 'cross' in c:
            x=next(x for x in lateral if x['t']==c['cross']['t'])
            yaw=x.get('yaw')
            if yaw and yaw['agree']:
                c['offset']=round(yaw['first']-c['since'],3)
    atomic(cache,json.dumps(dict(tag=tag,result=result),ensure_ascii=False,separators=(',',':'),allow_nan=False))
    return result


def _excerpt(trip, result, fixed):
    """Ship only the support around replayable cases. Keep the whole-trip counts."""
    spans=[(f['start']-15,f['end']+15) for f in fixed]
    for pair in result['comparisons']:
        spans.extend((min(c['t']-8,c.get('since') or c['t']),c['end']+5) for c in pair.values())
    spans.extend((c['t']-8,c['end']+5) for c in result['misses'])
    spans.extend((e['t']-8,e['end']+5) for e in (result.get('lamps') or {}).get('events',[]))
    ts=trip['_times']
    indices=set()
    for a,b in spans:
        indices.update(range(bisect_left(ts,a),bisect_right(ts,b)))
    out=dict(result)
    out['observations']=[result['observations'][i] for i in sorted(indices)]
    out.update(id=trip['id'],video=trip['video'],groups=trip['groups'],duration=trip['duration'])
    return out


def _summary(trips):
    samples={s:[sum(t['samples'][s][i] for t in trips) for i in (0,1)] for s in STATES}
    pairs=[p for t in trips for p in t['comparisons']]
    offsets=[p['cue']['offset'] for p in pairs if 'offset' in p['cue']]
    def counts(cases):
        cross=[c['cross'] for c in cases if 'cross' in c]
        return dict(n=len(cases),drop=sum(c['drop'] for c in cases),cross=len(cross),
                    later=sum(x['later'] for x in cross))
    return dict(samples=samples,all=counts([p['cue'] for p in pairs]),
                timing=dict(camera=sum(t>.5 for t in offsets),similar=sum(abs(t)<=.5 for t in offsets),
                            yaw=sum(t<-.5 for t in offsets),n=len(offsets)),
                cue=counts([p['cue'] for p in pairs if 'control' in p]),
                control=counts([p['control'] for p in pairs if 'control' in p]))


def publish(trips, root):
    anchors=collect(trips)
    result=[]
    for trip in trips:
        fixed=[t for a in anchors for t in [a,*a['matches']] if t['id']==trip['id']]
        result.append(_excerpt(trip,trip.pop('_research'),fixed))
    payload=dict(trips=result,anchors=anchors,summary=_summary(result))
    template=(ROOT/'anticipation.html').read_text(encoding='utf8')
    if template.count('/*REPORT*/null')!=1:
        raise ValueError('车流复盘模板缺少数据入口')
    raw=json.dumps(payload,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    page=root/'anticipation.html'
    atomic(page,template.replace('/*REPORT*/null',raw.replace('<','\\u003c')))
    print('车流复盘',len(anchors),'组固定路段，',payload['summary']['cue']['n'],'组同趟对照',page)
    return page
