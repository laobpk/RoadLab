"""Deterministic batch/interactive API for the RoadLab native core."""
import ctypes as C
import json, math, statistics, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPORTS = ROOT.parents[1]/'New project 2/adas-recorder/reports'
DLL = C.CDLL(str(ROOT/'build/world.dll'))
run = DLL.simulate
D = C.c_double
P = C.POINTER(D)
run.argtypes = [C.c_int,D,D,P,C.c_int,P,C.c_int,P,C.c_void_p]
run.restype = C.c_int
CAMERA = C.CFUNCTYPE(C.c_int,C.c_int,P,P,P)
run_camera = DLL.simulateCamera
run_camera.argtypes = run.argtypes + [CAMERA]
run_camera.restype = C.c_int
FIELDS = 'x s v yaw curvature accel tx ts tv tyaw age observedX observedGap source contact edge nearest ttc desiredCurvatureInvM desiredAccelMps2'.split()
PROFILES = {'flip':REPORTS/'20261104_fast_validation/optimized-one-second/perception.jsonl',
            'fast':REPORTS/'20261104_fast_validation/optimized-half-second/perception.jsonl'}

def phone(path):
    rows = [json.loads(line) for line in path.read_text(encoding='utf8').splitlines() if line.strip()]
    origin = rows[0]['receivedNs']
    return [[(r[k]-origin)/1e9 for k in ('receivedNs','completedNs')] for r in rows]

def num(x,lo,hi):
    if type(x) not in (int,float) or not lo<=x<=hi:
        raise ValueError('参数超出范围')
    return x

def prepare(cfg):
    scenario = ['cut','brake','park'].index(cfg.get('scene','cut'))
    start = num(cfg.get('start',2.6),1,7)
    speed = num(cfg.get('speed',17),10,22)
    profile = cfg.get('profile','ideal')
    if profile in PROFILES:
        schedule = phone(PROFILES[profile])
    elif profile=='custom':
        schedule=cfg['times']
    elif profile in ('ideal','gap','lag'):
        delay=num(cfg.get('delay',100),0,2200)/1000
        schedule=[[i/10,i/10+delay] for i in range(201) if not(profile=='gap' and 25<=i<65)]
    else:
        raise ValueError('未知采样配置')
    if not schedule or len(schedule)>2500:
        raise ValueError('无效采样数量')
    samples=[]
    for t,end in schedule:
        num(t,0,86400)
        num(end,t,t+3600)
        if samples and (t<=samples[-2] or end<samples[-1]):
            raise ValueError('采样或完成时间倒退')
        if t>20: break
        samples.extend([t,end])
    if not samples: raise ValueError('前 20 秒无采样')
    keys=[]
    for tick,manual,steer,pedal in cfg.get('keys',[[0,0,0,0]]):
        if type(tick)!=int or not 0<=tick<=1000 or (keys and tick<=keys[-4]):
            raise ValueError('输入时间错误')
        keys.extend([tick,num(manual,0,1),num(steer,-1,1),num(pedal,-1,1)])
    if not keys or keys[0]!=0: raise ValueError('缺少初始输入')
    return scenario,start,speed,(D*len(samples))(*samples),len(samples)//2,(D*len(keys))(*keys),len(keys)//4,(D*(1001*len(FIELDS)))()

def simulate(cfg,external=None,camera=None):
    args=prepare(cfg)
    n=run(*args,external) if camera is None else run_camera(*args,external,camera)
    if n==-3: raise RuntimeError('相机任务中止')
    if n==-4: raise ValueError('相机返回了无效测量')
    if n<=0: raise ValueError('驾驶意图无效')
    flat=args[-1][:n*len(FIELDS)]
    return [flat[i:i+len(FIELDS)] for i in range(0,len(flat),len(FIELDS))]

def report(frames):
    end=frames[-1]
    return dict(stop=round((len(frames)-1)/50,2),contact=bool(end[14]),edge=bool(end[15]),
                gap=round(end[16],2) if end[16]<1e6 else None,
                peakDecel=round(-min(f[5] for f in frames),2),
                unavailable=round(sum(f[13]==2 for f in frames[:-1])/50,2))

if __name__=='__main__':
    rows=[]
    for scene in ('cut','brake','park'):
        for profile in ('ideal','gap','flip','fast'):
            if profile in PROFILES and not PROFILES[profile].exists(): continue
            row=dict(scene=scene,profile=profile)
            rows.append({**row,**report(simulate(row))})
    args=prepare({})
    rates=[]
    for repeat in range(5):
        start=time.perf_counter()
        count=sum(run(*args,None)-1 for _ in range(1000))
        rates.append(round(count/(time.perf_counter()-start)))
    result=dict(nativeTicksPerSecond=statistics.median(rates),runs=rates,results=rows)
    print(json.dumps(result,indent=2))
    (ROOT/'build/benchmark.json').write_text(json.dumps(result,indent=2))

