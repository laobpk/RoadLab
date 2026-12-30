"""Freeze the model at each anchor, then compare with held-out camera detections."""
import json
from statistics import mean

from gpu_replay import ROOT, SESSIONS, atomic, read_speed
import shadow_review
import follow_report
from interaction import HORIZONS, predict, cx, rank
from interaction_data import DEST, load
from interaction_check import group_follow


def assess(forecast, after):
    """The matcher receives only the initial observations, never the projected positions."""
    start=forecast['time']
    times=[]
    for seconds in HORIZONS:
        nearest=min((row[0] for row in after), key=lambda t:abs(t-start-seconds), default=None)
        times.append(nearest if nearest and abs(nearest-start-seconds)<=.04 else start+seconds)
    found=group_follow(after,start,forecast['target'],forecast['lead'],times)
    for future,test in zip(forecast['forecasts'],found):
        test['available']=any(t==test['time'] for t,_,_ in after)
        test['order']=rank(test['target'],test['lead'])
        test['compared']=future['slot']!='unknown' and test['order']!='unknown'
        test['same']=test['compared'] and future['slot']==test['order']
        if future['target'] and test['target'] and future['linear'] is not None:
            test['error']=round(abs(cx(future['target'])-cx(test['target'])),2)
            test['hold']=round(abs(cx(forecast['target'])-cx(test['target'])),2)
            test['linear']=round(abs(cx(test['target'])-future['linear']),2)
    return found


def make_case(rows,anchor):
    t=anchor['time']
    stamps=[(s[0],s) for s in anchor['journey']]+[(t,anchor['seed'])]
    # The horizon and both image-space forecasts are fixed before any hold-out comparison.
    frozen=[predict([r for r in rows if at-2.2<=r[0]<=at],at,seed) for at,seed in stamps]
    checks=[assess(p,[r for r in rows if p['time']<r[0]<=p['time']+2.1]) for p in frozen]
    first=frozen[0]
    # The two anchors can be several seconds apart. Only describe a reversal
    # if an independent forward association still identifies both original cars.
    connected=False
    if len(frozen)>1 and first['lead'] and first['target']:
        end,=group_follow(rows,first['time'],first['target'],first['lead'],[t])
        connected=all(end[k] is not None and end[k]==frozen[-1][k] for k in ('target','lead'))
    reversal=connected and {first['order'],frozen[-1]['order']}=={'between','beyond'}
    return dict(time=t,mode=anchor['mode'],early=anchor['early'],connected=connected,
                reversal=reversal,steps=frozen,checks=checks)


def stats(cases,index):
    checks=[c['checks'][-1][index] for c in cases]
    pairs=[r for r in checks if 'error' in r]
    return dict(count=len(cases),paired=len(pairs),
                inferred=sum(c['steps'][-1]['forecasts'][index]['slot']!='unknown' for c in cases),
                compared=sum(r['compared'] for r in checks),same=sum(r['same'] for r in checks),
                error=round(mean(r['error'] for r in pairs),2) if pairs else None,
                linear=round(mean(r['linear'] for r in pairs),2) if pairs else None,
                hold=round(mean(r['hold'] for r in pairs),2) if pairs else None)


def build(trips,continuous=None):
    prepared=[]
    for trip in trips:
        anchors,rows=load(trip['session'])
        cases=[make_case(rows,a) for a in anchors]
        gps=read_speed(SESSIONS/trip['session'])
        shadow_review.review(cases,gps)
        if continuous is not None:
            continuous.append(dict(session=trip['session'],video=trip['video'],
                                   cases=follow_report.encounters(anchors,rows,gps)))
        prepared.append(dict(session=trip['session'],video=trip['video'],cases=cases))
    all_cases=[c for trip in prepared for c in trip['cases']]
    groups={'first':[c for c in all_cases if c['early']],
            'selected':[c for c in all_cases if c['mode']!='approach']}
    metrics={k:[stats(v,i) for i in range(len(HORIZONS))] for k,v in groups.items()}
    return dict(trips=prepared,metrics=metrics,
                shadow={k:shadow_review.counts(v) for k,v in groups.items()})


def publish(trips,follow=False):
    continuous=[]
    data=build(trips,continuous)
    text=json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'))
    template=(ROOT/'interaction.html').read_text(encoding='utf8')
    if template.count('/*REPORT*/null')!=1:
        raise ValueError('多车交互模板缺少数据入口')
    atomic(DEST/'interaction.json',text)
    page=DEST/'interaction.html'
    atomic(page,template.replace('/*REPORT*/null',text.replace('<','\\u003c')))
    print('多车交互报告',page)
    review=follow_report.publish(continuous)
    return review if follow else page
