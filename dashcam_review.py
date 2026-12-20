"""Reproduce 20 approximate visual checks of the 2026-12-18 examples."""
import json
from pathlib import Path
OUT=Path(__file__).resolve().parent/'build'/'dashcam'
INPUTS={
    'A':'3db40236e5045a5cfd02e105f843672e69e03861456b074fcc5002d6cc50a5ec',
    'B':'cfd31bd9034c752b01565647368a621d4d156e0029c026d22a283655853a1639',
    'C':'e33f62c93bb71ebebb3932f61977ae64db9fae126892a776f7fa78a333b58c66',
    'D':'50822c6d8d0776ab11e92a01dae4e704627b625425c1d55f0593fd8060282c1d'
}

# One visually selected target per clip. Coordinates measured on unannotated
# 320x216 central previews beginning at x=160,y=108 in the 640x360 images.
TARGETS = {
    'A': [(88,70,207,171),(84,64,216,174),(68,62,214,174),(76,61,220,175),(68,61,218,177)],
    'B': [(124,99,148,119),(121,98,148,120),(115,98,141,118),(109,98,134,120),(92,97,121,122)],
    'C': [(147,101,178,122),(158,100,192,123),(166,100,207,125),(178,99,226,129),(190,97,261,137)],
    'D': [(99,94,153,138),(100,94,153,137),(98,94,150,137),(97,94,149,136),(96,93,148,136)]
}


def overlap(a,b):
    l,t,r,d=a
    x,y,u,v=b
    intersection=max(0,min(r,u)-max(x,l))*max(0,min(d,v)-max(y,t))
    return intersection/((r-l)*(d-t)+(u-x)*(v-y)-intersection)


def check(report):
    result={'iouThreshold':.5,'keys':'manual boxes in 640x360 pixels; scores are best IoU with any returned vehicle box',
            'rows':[], 'summary':{}}
    if {c['id']:c.get('inputSha256') for c in report['clips']}!=INPUTS:
        raise ValueError('These visual anchors only apply to the four reviewed local clips.')
    for clip in report['clips']:
        key=clip['id']
        rows=[]
        for second,(x,y,u,v) in enumerate(TARGETS[key]):
            row=clip['rows'][report['hz']*second]
            assert row['t']==second
            anchor=[x+160,y+108,u+160,v+108]
            check={'id':key,'time':second,'target':anchor}
            for name in ['full','crop']:
                best=max((overlap(anchor,[p*n for p,n in zip(d['box'],[640,360,640,360])]) for d in row[name]),default=0)
                check[name]=round(best,6)
            rows.append(check)
        result['rows'].extend(rows)
        result['summary'][key]={name:sum(row[name]>=result['iouThreshold'] for row in rows) for name in ['full','crop']}
    return result


if __name__=='__main__':
    result=check(json.loads((OUT/'report.json').read_bytes()))
    (OUT/'anchors.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),encoding='utf8')
    for row in result['rows']:
        print(row['id'],row['time'],row['full'],row['crop'])
    print(result['summary'])
