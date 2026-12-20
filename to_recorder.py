"""Project a RoadLab experiment into the ADAS Recorder scene-v1 log subset."""
import argparse, json, math, sys, tempfile
from pathlib import Path
from engine import ROOT, FIELDS, prepare, simulate
from recorder_paths import REPLAY

def project(f):
    # Flat road, straight parallel markings. Camera at the front centre.
    # 640x360, focal length 470 px, height 1.5 m, horizon at y=160.
    c,s=math.cos(f['yaw']),math.sin(f['yaw'])
    x0=f['x']+2.25*s
    z0=f['s']+2.25*c
    runs=[]
    if c>.05:
        for y in range(166,360,3):
            z=470*1.5/(y-160)
            for x in [-5.4,-1.8,1.8,5.4]:
                u=320+470*((x-x0)-s*z)/(c*z)
                w=470*.07/(c*z)
                left,right=max(0,round(u-w)),min(640,round(u+w))
                if left<right:runs.extend([y,left,right])
    pts=[]
    for side in (-.93,.93):
        tc,ts=math.cos(f['tyaw']),math.sin(f['tyaw'])
        dx=f['tx']-2.25*ts+side*tc-x0
        dz=f['ts']-2.25*tc-side*ts-z0
        z=dx*s+dz*c
        if z>.1: pts.append((320+470*(dx*c-dz*s)/z,160+705/z))
    boxes=[]
    if len(pts)==2:
        left,right=max(0,min(p[0] for p in pts)),min(640,max(p[0] for p in pts))
        if right>left:boxes.append([left,160,right,min(360,max(p[1] for p in pts)),1.0])
    return boxes,runs

def convert(cfg,frames):
    schedule=prepare(cfg)[3]
    base=60_000_000_000
    for a,b in zip(schedule[::2],schedule[1::2]):
        tick=math.ceil(a*50-1e-8)
        if tick>=len(frames): break
        boxes,runs=project(frames[tick])
        yield dict(synthetic=True,schemaVersion=2,coordinateSpace='camera_yuv_unrotated',
                   imageWidth=640,imageHeight=360,sensorTimestampNs=base+round(a*1e9),
                   receivedNs=base+round(a*1e9),completedNs=base+round(b*1e9),
                   vehicleCandidates=len(boxes),vehicleBoxes=boxes,sceneLaneRuns=runs)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('experiment',nargs='?',type=Path,help='simulation JSON downloaded from RoadLab')
    args=ap.parse_args()
    if args.experiment:
        data=json.loads(args.experiment.read_text(encoding='utf8'))
        if data.get('type')=='vision':
            from vision import encode_log
            rows=[encode_log(s) for s in data['samples']]
        elif data.get('type')=='simulation' and data['stepSeconds']==.02:
            rows=list(convert(data['cfg'],data['frames']))
        else:
            raise ValueError('Expected a RoadLab simulation or vision JSON')
    else:
        cfg={}
        frames=[dict(zip(FIELDS,row)) for row in simulate(cfg)]
        rows=list(convert(cfg,frames))
    if not rows: raise ValueError('No sample within this run')
    output=Path(tempfile.mkdtemp(prefix='scene-',dir=ROOT/'build'))
    log=output/'perception.jsonl'
    log.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf8')
    print(log)
    lib=REPLAY
    if not (lib/'export_scene.py').exists(): return
    sys.path.insert(0,str(lib))
    import export_scene
    import cv2
    video=output/'scene.mp4'
    export_scene.export(log,video)
    cap=cv2.VideoCapture(str(video))
    n=0
    while cap.read()[0]: n+=1
    cap.release()
    assert n==len(list(export_scene.samples(rows)))
    print(video, 'samples:',len(rows),'decoded:',n)

if __name__=='__main__':main()
