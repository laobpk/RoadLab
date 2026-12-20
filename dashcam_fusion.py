"""Compare image-space proposals in report.json. Offline, no media or sensors."""
from collections import Counter
import argparse
from pathlib import Path
import json

from dashcam_review import INPUTS, check, overlap

OUT=Path(__file__).resolve().parent/'build'/'dashcam'
DUP=.5
PREV=.3
MARGIN=.01


def interior(box,roi):
    """Only use complete zoom proposals, avoid truncation at the crop boundary."""
    l,t,r,b=roi
    mx,my=MARGIN*(r-l),MARGIN*(b-t)
    return box[0]>=l+mx and box[2]<=r-mx and box[1]>=t+my and box[3]<=b-my


def candidates(row,roi):
    central=[]
    fixed=[]
    for src in ['full','crop']:
        for i,obj in enumerate(row[src]):
            hit=dict(src=src,index=i,box=obj['box'],score=obj['score'],label=obj['label'])
            if interior(hit['box'],roi):
                central.append(hit)
            elif src=='full':
                fixed.append(hit)
    # Keep all peripheral and boundary full-frame boxes unchanged. In the
    # interior prefer original whole-frame reports, then higher score.
    central.sort(key=lambda a:(a['src']!='full',-a['score']))
    return fixed,central


def fuse(row,roi):
    fixed,central=candidates(row,roi)
    accepted=fixed.copy()
    stats=Counter(protected=len(fixed),cropBoundary=len(row['crop'])-sum(a['src']=='crop' for a in central))
    overlaps=[]
    for obj in central:
        available=next((a for a in accepted if overlap(obj['box'],a['box'])>=DUP),None)
        if available is not None:
            stats['duplicate']+=1
            if available['label']!=obj['label']:
                stats['disagree']+=1
            overlaps.append([obj['src'],obj['index'],available['src'],available['index']])
            continue
        accepted.append(obj)
    # References point to original proposals, not a synthesized rectangle.
    for p in fixed:
        assert p in accepted
    return accepted,stats,overlaps,fixed+central


def reference(items,a):
    l,t,r,b=a
    inside=0
    best=0
    label=None
    for p in items:
        x,y,u,v=[f*n for f,n in zip(p['box'],[640,360,640,360])]
        if l<=(x+u)*.5<=r and t<=(y+v)*.5<=b:
            inside+=1
        iou=overlap((x,y,u,v),a)
        if iou>best:
            best=iou
            label=p['label']
    return dict(bestIoU=round(best,6),matched=best>=.5,closestClass=label,centersInside=inside)


def study(data):
    example={c['id']:c.get('inputSha256') for c in data['clips']}==INPUTS
    anchors={(r['id'],r['time']):r['target'] for r in check(data)['rows']} if example else {}
    keys=['full','crop','union','nms','confirmed']
    result=dict(roi=data['crop'],hz=data['hz'],threshold=data['threshold'],duplicateIoU=DUP,
                cropMargin=MARGIN,prevIoU=PREV,modelSha256=data['modelSha256'],
                frames='Each kept proposal points to its source and index in report.json.',
                clips=[],totals={})
    for clip in data['clips']:
        rows=[]
        tally={mode:dict(boxes=0,nonempty=0,anchors=0,matched=0,multiCenter=0) for mode in keys}
        explanation=Counter()
        previous=[]
        last=None
        for row in clip['rows']:
            t=row['t']
            if last is not None:
                if t<=last:
                    raise ValueError('Non-monotonic timestamps')
                if t-last>1.5/data['hz']:
                    previous=[]
            last=t
            naive,stats,dups,current=fuse(row,data['crop'])
            merged=[obj for obj in naive if obj['src']=='full' or
                    any(overlap(obj['box'],p['box'])>=PREV for p in previous)]
            stats['unconfirmed']=len(naive)-len(merged)
            explanation.update(stats)
            # Only earlier frames are consulted. Do not propagate or fabricate
            # boxes when the current full and crop images return no vehicles.
            previous=current
            groups={'full':row['full'],'crop':row['crop'],'union':row['full']+row['crop'],'nms':naive,'confirmed':merged}
            anchor=anchors.get((clip['id'],t))
            review={}
            for k,boxes in groups.items():
                counters=tally[k]
                counters['boxes']+=len(boxes)
                counters['nonempty']+=bool(boxes)
                if anchor:
                    review[k]=reference(boxes,anchor)
                    counters['anchors']+=1
                    counters['matched']+=review[k]['matched']
                    counters['multiCenter']+=review[k]['centersInside']>1
            frame=dict(t=t,collapsed=dups,
                       nms=[[a['src'],a['index']] for a in naive],
                       confirmed=[[a['src'],a['index']] for a in merged])
            if anchor:
                frame.update(target=anchor,review=review)
            rows.append(frame)
        result['clips'].append(dict(id=clip['id'],inputSha256=clip.get('inputSha256'),summary=tally,
                                    counts=dict(explanation),rows=rows))
    for mode in keys:
        totals=Counter()
        for clip in result['clips']:
            totals.update(clip['summary'][mode])
        result['totals'][mode]=dict(totals)
    return result


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report',nargs='?',type=Path,default=OUT/'report.json')
    args=parser.parse_args()
    result=study(json.loads(args.report.read_bytes()))
    path=args.report.with_name('fusion.json')
    if path.resolve()==args.report.resolve():
        raise SystemExit('Cannot overwrite an input')
    path.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding='utf8')
    print(result['totals'])
    for c in result['clips']:
        print(c['id'],c['counts'],[(k,d['matched'],d['multiCenter'],d['nonempty']) for k,d in c['summary'].items()])
