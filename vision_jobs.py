"""Single background RGB experiment. Completed results are immutable on disk."""
import json, re, threading, time, traceback
from functools import lru_cache
from vision import STORE, execute, configure

@lru_cache(maxsize=128)
def summary(path):
    data=json.loads(path.read_bytes())
    w=data['cfg'].get('world',{})
    return dict(id=path.parent.name,scene=data['cfg']['scene'],event=data['cfg'].get('event'),blind=data['blind'],
                weather=w.get('weather'),source=w.get('source',{}).get('name'),
                bend=data['cfg'].get('bend'),dashed=data['cfg'].get('dashed'),speed=data['cfg'].get('speed'),
                profile=data['profile'],score=data['score'],threshold=data['threshold'])

def runs():
    return [summary(p) for p in sorted(STORE.glob('*/run.json'),reverse=True)
            if re.fullmatch(r'[0-9]{19}',p.parent.name)]

def resource(name):
    if not re.fullmatch(r'[0-9]{19}/([0-9]{3}\.png|run\.json|perception\.jsonl)',name): return
    path=STORE/name
    if path.is_file() and path.resolve().is_relative_to(STORE.resolve()): return path

class Jobs:
    def __init__(self):
        self.lock=threading.Lock()
        self.stop=threading.Event()
        self.state=dict(status='idle')

    def update(self,**kwargs):
        with self.lock: self.state.update(kwargs)

    def snapshot(self):
        with self.lock: return dict(self.state)

    def dispatch(self,opts):
        if opts.get('cancel'):
            with self.lock:
                if opts['cancel']==self.state.get('id'): self.stop.set()
            return self.snapshot()
        if opts.get('scene')=='faults':
            from faults import config
            config(opts)
        elif opts.get('scene')=='surround':
            if 'world' not in opts:raise ValueError('请选择四路测试场景')
        else:configure(opts)
        if 'world' in opts:
            from studio import validate
            validate(opts['world'])
        with self.lock:
            if self.state['status']=='running': raise ValueError('另一个实验正在运行')
            runid=str(time.time_ns())
            self.state=dict(status='running',id=runid,count=0,total=0)
            self.stop.clear()
            threading.Thread(target=self.work,args=(opts,runid),daemon=True).start()
            return dict(self.state)

    def work(self,opts,runid):
        def progress(count,total,obs):
            self.update(count=count,total=total,obs=obs)
        try:
            if opts.get('scene')=='faults':
                import faults
                faults.experiment(opts,faults.STORE/runid,progress,self.stop.is_set)
            elif opts.get('scene')=='surround':
                import surround
                surround.experiment(opts,surround.STORE/runid,progress,self.stop.is_set)
            else:execute(opts,STORE/runid,progress,self.stop.is_set)
            self.update(status='done')
        except InterruptedError:
            self.update(status='cancelled')
        except Exception as e:
            traceback.print_exc()
            self.update(status='error',error=str(e)[:400])

class SurroundJobs(Jobs):
    def dispatch(self,opts):
        return super().dispatch(dict(opts,scene='surround'))

jobs=Jobs()
surround_jobs=SurroundJobs()
fault_jobs=Jobs()
