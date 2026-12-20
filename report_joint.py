"""Generate a small, local audit table from completed joint runs."""
import csv,json
from vision import STORE,ROOT

def read():
    for path in sorted(STORE.glob('*/run.json')):
        data=json.loads(path.read_bytes())
        if data['cfg']['scene'] in ('joint','bend'):
            yield path.parent.name,data

def selected():
    for name,d in read():
        cfg=d['cfg']
        if cfg['scene']=='bend' and not (cfg['bend']==-15 and cfg['dashed'] and d['profile']=='fast'):continue
        yield name,d

def rows():
    for name,d in selected():
        cfg,s=d['cfg'],d['score']
        track=None
        changes=[]
        for o in d['samples']:
            audit=o.get('audit')
            if audit is None:continue
            if track is not None and track!=audit['actor']:
                changes.append(str(round(o['b'],4)))
            track=audit['actor']
        yield dict(runId=name,event=cfg.get('event','legacy'),bend=cfg['bend'],dashed=cfg['dashed'],
                   weather=cfg.get('world',{}).get('weather'),vehicles=len(cfg['world']['cars']) if 'world' in cfg else None,
                   peakDecelMps2=s.get('peakDecel'),outsideSec=s.get('outside'),workZoneSec=s.get('work'),
                   cruiseMps=cfg['speed'],profile=d['profile'],blind=d['blind'],
                   sampleCount=len(d['samples']),validLanes=s['usable'],firstExitSec=s['firstExit'],
                   minLaneMarginM=s['minMargin'],maxLateralErrorM=s['maxError'],
                   minGapM=round(s['gap'],3) if s.get('gap') is not None else None,
                   minSpeedMps=round(min(r[2] for r in d['frames']),3),collisionSec=s.get('contact'),
                   identifiedLeadChangesReadySec='|'.join(changes))
if __name__=='__main__':
    items=list(rows())
    if not items:raise SystemExit('No experiments found')
    with (ROOT/'build/joint-results.csv').open('w',newline='',encoding='utf-8-sig') as f:
        writer=csv.DictWriter(f,fieldnames=list(items[0]))
        writer.writeheader()
        writer.writerows(items)
    print(len(items),'runs')
