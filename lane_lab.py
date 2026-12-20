"""RoadLab curved track. Only fit_lane() supplies lateral measurements."""
import ctypes as C
import math, json, time, hashlib, statistics
from engine import DLL,D,P,CAMERA,FIELDS,prepare,num
from vision import Perception,renderer,encode_log

def fit_lane(runs):
    """Back-project paired YOLOP mask spans, tracking from near to far."""
    import numpy as np
    rows={}
    for y,l,r in zip(runs[::3],runs[1::3],runs[2::3]):
        if 186<=y<=315 and r>l and (r-l)*1.5/(y-160)<.55:
            rows.setdefault(y,[]).append(((l+r)/2-320)*1.5/(y-160))
    pts=[]
    for y in sorted(rows,reverse=True):
        z=705/(y-160)
        pairs=[((a+b)/2,b-a) for a in rows[y] for b in rows[y] if 3.12<b-a<4.15]
        if not pairs:continue
        pred=pts[-1][1] if pts else 0
        x,w=min(pairs,key=lambda pair:abs(pair[0]-pred)+.55*abs(pair[1]-3.6))
        if pts and abs(x-pred)>.26+.38*(z-pts[-1][0]):continue
        if not pts and (abs(x)>1.4 or z>13):continue
        pts.append((z,x,w))
    if len(pts)<6 or pts[-1][0]-pts[0][0]<6 or pts[-1][0]<14:return None
    a=np.array(pts)
    for _ in range(2):
        z,x=a[:,:2].T
        if len(z)<6 or z[-1]-z[0]<6 or z[-1]<14:return None
        coef=np.polynomial.polynomial.polyfit(z,x,2,w=np.sqrt(z))
        residual=np.abs(np.polynomial.polynomial.polyval(z,coef)-x)
        a=a[residual<.19]
    if len(a)<6 or not np.isfinite(coef).all() or abs(coef[2])>.016:return None
    return dict(coeff=coef.tolist(),pairs=len(a),width=float(np.median(a[:,2])),
                near=float(a[0,0]),far=float(a[-1,0]),residual=float(np.median(residual)))

def integrate(cfg,camera):
    args=prepare({**cfg,'scene':'cut','speed':17})
    run=DLL.runLanes
    run.argtypes=[D,P,C.c_int,P,CAMERA]
    run.restype=C.c_int
    n=run(cfg['speed'],args[3],args[4],args[-1],camera)
    if n<=0:raise RuntimeError('车道实验中止')
    return [args[-1][i*len(FIELDS):(i+1)*len(FIELDS)] for i in range(n)]

def evaluate(rows,amp,dashed,origin=0.):
    # Lateral clearance in world x at the corresponding longitudinal station.
    # Score both front and rear corners, including inside edge of the paint.
    centre=lambda s:origin+amp*(1-math.cos(s/38))
    limit=1.8-(.07 if dashed else .075)
    path=[]
    for i,row in enumerate(rows):
        x,s,_,yaw=row[:4]
        c,h=math.cos(yaw),math.sin(yaw)
        outer=max(abs(x+u*c+v*h-centre(s-u*h+v*c))
                  for u in (-.93,.93) for v in (-2.25,2.25))
        path.append(dict(offset=x-centre(s),margin=limit-outer,centre=centre(s)))
    error=[abs(r['offset']) for r in path]
    first=next((i for i,r in enumerate(path) if r['margin']<=0),None)
    return path,dict(firstExit=None if first is None else first/50,
                     maxError=round(max(error),4),meanError=round(statistics.mean(error),4),
                     minMargin=round(min(r['margin'] for r in path),4))

def experiment(opts,cfg,out,progress,stop):
    bend=num(opts.get('bend',10),-16,16)
    if abs(bend)<4:raise ValueError('请选择弯度 4 至 16 米')
    cfg.update(bend=bend,dashed=bool(opts.get('dashed',False)),speed=num(opts.get('laneSpeed',15),10,22))
    blind=bool(opts.get('blind',False))
    samples=[];failure=[]
    out.mkdir(parents=True,exist_ok=False)
    start=time.perf_counter()
    progress(0,len(cfg['times']),None)
    net=Perception()
    cv,np=net.cv,net.np
    with renderer(bend,cfg['dashed']) as capture:
        @CAMERA
        def camera(tick,ego,target,m):
            try:
                if stop():raise InterruptedError('已停止')
                i=len(samples)
                a,b=cfg['times'][i]
                raw=capture(ego,target)
                masked=blind and 2.5<=a<6.5
                if masked:raw=cv.imencode('.png',np.zeros((360,640,3),np.uint8))[1].tobytes()
                rgb=cv.cvtColor(cv.imdecode(np.frombuffer(raw,np.uint8),cv.IMREAD_COLOR),cv.COLOR_BGR2RGB)
                stamp=time.perf_counter()
                pred=net.infer(rgb,.35)
                fit=fit_lane(pred['runs'])
                ms=round(1000*(time.perf_counter()-stamp),2)
                if fit:
                    m[0],m[1],m[2]=fit['coeff']
                name=f'{i:03}.png'
                (out/name).write_bytes(raw)
                obs=dict(a=a,b=b,tick=tick,masked=masked,image=name,hit=None,fit=fit,
                         sha256=hashlib.sha256(raw).hexdigest(),pcMs=ms,**pred)
                samples.append(obs);progress(i+1,len(cfg['times']),obs)
                return int(fit is not None)
            except BaseException as err:
                failure.append(err);return -1
        try:frames=integrate(cfg,camera)
        except RuntimeError:
            if failure:raise failure[0]
            raise
    # Truth and zero-steer reference are computed after the closed loop finishes.
    path,score=evaluate(frames,bend,cfg['dashed'])
    off=integrate(cfg,CAMERA(lambda *_:0))
    _,reference=evaluate(off,bend,cfg['dashed'])
    score.update(stop=20,samples=len(samples),usable=sum(bool(s['fit']) for s in samples),
                 elapsed=round(time.perf_counter()-start,2),
                 unavailable=sum(f[13]==2 for f in frames[:-1])/50)
    data=dict(type='vision',version=3,profile=opts.get('profile','five'),cfg=cfg,threshold=.35,
              blind=blind,modelSha256=net.det.sha,stepSeconds=.02,fields=FIELDS,frames=frames,
              samples=samples,path=path,score=score,reference=reference,
              camera=dict(width=640,height=360,fx=470,fy=470,cx=320,cy=160,heightM=1.5))
    (out/'perception.jsonl').write_text(''.join(json.dumps(encode_log(s))+'\n' for s in samples),encoding='utf8')
    tmp=out/'run.tmp'
    tmp.write_text(json.dumps(data,allow_nan=False,separators=(',',':')),encoding='utf8')
    tmp.replace(out/'run.json')
    return data
