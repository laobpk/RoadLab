"""Reference scenarios shared by Studio, automated checks and the local report."""
import json
from engine import ROOT
from studio import validate,preview

def cases():
    def car(lane,s,v):return dict(lane=lane,s=s,v=v,role='stay')
    valley=dict(speed=18,bend=5,dashed=True,branch='none',tunnel=218)
    works=dict(speed=17,bend=-4,egoLane=1,work=94,dashed=True,weather='day',tunnel=210)
    traffic=[car(0,44,10),car(1,24,15),car(1,69,16)]
    route=[car(-1,28,16),car(0,64,19)]
    blocked=[car(-1,28,16),car(0,75,0)]
    return [dict(name=title,id=key,world=validate(dict(w,cars=cars)),policy='plan') for key,title,w,cars in (
        ('pass','主动超车 · 返回中道',valley,traffic),
        ('wait','后车逼近 · 等待空隙',valley,traffic+[car(-1,-32,27)]),
        ('bypass','右道施工 · 提前绕行',works,route),
        ('stop','邻道被堵 · 停车等待',works,blocked),
        ('solid','实线约束 · 保持跟车',dict(valley,dashed=False),traffic))]

def report():
    entries=[]
    for case in cases():
        for policy in ['plan','follow','cruise']:
            d=preview(dict(world=case['world'],policy=policy))
            entries.append(dict(id=case['id'],policy=policy,score=d['score'],transitions=d['transitions']))
    return entries

if __name__=='__main__':
    folder=ROOT/'scenarios'
    folder.mkdir(exist_ok=True)
    for case in cases():
        (folder/('plan-'+case['id']+'.json')).write_text(json.dumps(case,ensure_ascii=False,indent=2),encoding='utf8')
    data=report()
    (ROOT/'build'/'decisions.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
    for r in data:print(r['id'],r['policy'],r['score'],[(i/50,k) for i,k,_ in r['transitions']])
