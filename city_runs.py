"""Deterministic, resumable road tests. Only generated numeric IDs are accepted."""
import json, re, time, hashlib, threading
from collections import Counter
from city import TYPES, VERSION, compare, integer, scenario
from engine import ROOT

STORE=ROOT/'build/city'
FINGERPRINT=hashlib.sha256(b''.join((ROOT/p).read_bytes() for p in
    ['city.py','city_runs.py','build/world.dll'])).hexdigest()[:16]
TAGS=('ok','fixed','both','regression')

def parse(opts):
    start=integer(opts.get('start',1000),0,2**31-1)
    count=integer(opts.get('count',100),1,10000)
    if start+count>2**31:raise ValueError('种子超出范围')
    kind=opts.get('kind','all')
    if kind not in (*TYPES,'all'):raise ValueError('未知类别')
    return dict(start=start,count=count,kind=kind,version=VERSION,engine=FINGERPRINT)

def folder(run):
    if not isinstance(run,str) or not re.fullmatch('[0-9]{19}',run):raise ValueError('无效运行编号')
    path=STORE/run
    if path.resolve().parent!=STORE.resolve():raise ValueError('目录不在本地存档内')
    return path

def atomic(path,value):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value,separators=(',',':'),allow_nan=False),encoding='utf8')
    tmp.replace(path)

def compact(match):
    c=match['cfg']
    def short(k):
        v=match[k]
        return [v['failure'],v['times'].get('failure'),v['speed'],v['s']]
    return [c['kind'],c['seed'],match['tag'],*short('a'),*short('b')]

def replay(opts):
    c=scenario(opts.get('seed'),opts.get('kind'))
    if opts.get('engine',FINGERPRINT)!=FINGERPRINT:raise ValueError('存档版本与当前引擎不同，请按原种子重跑')
    d=compare(c,True)
    d['engine']=FINGERPRINT
    d['checks']={}
    for key,change in [('capture',dict(gap=0)),('delay',dict(delay=0)),('lag',dict(lag=0)),
                       ('ideal',dict(delay=0,lag=0,gap=0))]:
        d['checks'][key]=compact(compare(dict(c,**change)))
    return d

def sweep(run,cfg,progress=lambda *_:None,stop=lambda:False,resume=False):
    root=folder(run)
    root.mkdir(parents=True,exist_ok=resume)
    path=root/'summary.json'
    data=json.loads(path.read_bytes()) if resume else dict(cfg=cfg,rows=[],seconds=0)
    if data['cfg']!=cfg or cfg['engine']!=FINGERPRINT:raise ValueError('不能跨版本或配置续跑')
    kinds=TYPES if cfg['kind']=='all' else (cfg['kind'],)
    rows=data['rows'];total=len(kinds)*cfg['count']
    elapsed=data['seconds'];begin=time.monotonic()
    def checkpoint():
        data.update(seconds=round(elapsed+time.monotonic()-begin,3),total=total,done=len(rows),
                    counts=dict(Counter(r[2] for r in rows)))
        atomic(path,data)
        atomic(root/'index.json',{k:v for k,v in data.items() if k!='rows'})
        progress(len(rows),total)
    checkpoint()
    for i in range(len(rows),total):
        if stop():break
        seed=cfg['start']+i//len(kinds)
        rows.append(compact(compare(scenario(seed,kinds[i%len(kinds)]))))
        if len(rows)%500==0:checkpoint()
        elif len(rows)%50==0:progress(len(rows),total)
    checkpoint()
    return data

def history():
    runs=[]
    for p in sorted(STORE.glob('*/index.json'),reverse=True):
        if re.fullmatch('[0-9]{19}',p.parent.name):
            runs.append(dict(id=p.parent.name,**json.loads(p.read_bytes())))
    return runs

class Suite:
    def __init__(self):
        self.lock=threading.Lock()
        self.cancel=threading.Event()
        self.state={'status':'idle'}

    def launch(self,opts):
        with self.lock:
            if 'cancel' in opts:
                if self.state.get('id')==opts['cancel']:self.cancel.set()
                return self.state
            if self.state['status']=='running':raise ValueError('本机批次正在运行')
            resume=opts.get('resume')
            if resume is not None:
                path=folder(resume)/'index.json'
                if not path.is_file():raise ValueError('找不到批次')
                info=json.loads(path.read_bytes())
                if info['done']==info['total']:raise ValueError('批次已完成')
                cfg=info['cfg']
            else:cfg=parse(opts)
            run=resume or str(time.time_ns())
            self.state=dict(id=run,status='running',done=0,total=cfg['count']*(len(TYPES) if cfg['kind']=='all' else 1))
            self.cancel.clear()
            threading.Thread(target=self.work,args=(run,cfg,bool(resume)),daemon=True).start()
            return self.state

    def work(self,run,cfg,resume):
        def update(**fields):
            with self.lock:self.state=dict(self.state,**fields)
        try:
            d=sweep(run,cfg,lambda n,total:update(done=n,total=total),self.cancel.is_set,resume)
            update(status='done' if d['done']==d['total'] else 'paused')
        except Exception as exc:update(status='error',error=str(exc)[:200])

suite=Suite()

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser()
    p.add_argument('--start',type=int,default=1000)
    p.add_argument('--count',type=int,default=100)
    p.add_argument('--kind',choices=('all',*TYPES),default='all')
    p.add_argument('--resume')
    p.add_argument('--replay',type=int)
    opts=p.parse_args()
    if opts.replay is not None:
        d=replay(dict(kind=opts.kind,seed=opts.replay))
        out=ROOT/'build'/f'city-{opts.kind}-{opts.replay}.json'
        atomic(out,d);print(out,compact(d))
    else:
        rid=opts.resume or str(time.time_ns())
        cfg=json.loads((folder(rid)/'index.json').read_bytes())['cfg'] if opts.resume else parse(vars(opts))
        print(folder(rid),flush=True)
        result=sweep(rid,cfg,resume=bool(opts.resume))
        print(result['counts'],result['seconds'])

