"""Local dashcam study. No web service, telemetry, audio, or camera calibration."""
from pathlib import Path
from hashlib import sha256
import argparse
import json
import av
import numpy as np
import cv2
from drive_vision import REPLAY, THRESHOLD, _load

OUT = Path(__file__).resolve().parent/'build'/'dashcam'
PRIVATE = OUT/'private'
HZ = 5
SECONDS = 20
TYPES = {'汽车','卡车','公交车'}
CROP = (.25,.30,.75,.80)
DT = 1/HZ


def signature(path):
    h=sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()


def model():
    _, _, decoder = _load()
    expected = json.loads((REPLAY/'models'/'manifest.json').read_bytes())['models']
    for item in expected:
        if item['file'] in ('yolop-640.onnx','yolox.onnx'):
            weights = (REPLAY/'models'/item['file']).read_bytes()
            if sha256(weights).hexdigest() != item['sha256']:
                raise RuntimeError('Unexpected model weights')
    return decoder.Engine()


def images(path, start, stop):
    """Use the stream's presentation times, not the nominal frame rate."""
    with av.open(str(path)) as media:
        stream = media.streams.video[0]
        stream.thread_type = 'AUTO'
        offset = (stream.start_time or 0)*float(stream.time_base)
        if start>0:
            media.seek(int((start+offset)/float(stream.time_base)),stream=stream)
        for frame in media.decode(stream):
            if frame.pts is None:
                raise ValueError('No timestamp')
            t = round(float(frame.pts*frame.time_base)-offset,6)
            if t<start:
                continue
            if t>=stop:
                break
            yield t,frame


def transform(box):
    """Map the central high-resolution crop into full-image coordinates."""
    x0,y0,x1,y1 = CROP
    a,b,c,d = box['box']
    return {**box, 'box':[round(v,6) for v in (x0+a*(x1-x0),y0+b*(y1-y0),x0+c*(x1-x0),y0+d*(y1-y0))]}


def summary(rows,field):
    counts = [len(r[field]) for r in rows]
    return dict(nonempty=sum(n>0 for n in counts),count=sum(counts),
                longestEmptyRun=longest(n==0 for n in counts))


def longest(values):
    run=peak=0
    for empty in values:
        run=run+1 if empty else 0
        peak=max(run,peak)
    return peak


def analyze(engine,path,tag,cache,seconds):
    print('sampling',tag,flush=True)
    opts = {'threshold':THRESHOLD,'roiTop':.42,'roiBottom':.86}
    rows=[]
    previous=-1.
    times=[]
    for t,frame in images(path,0,seconds):
        if t<=previous:
            raise ValueError('Timestamps are not increasing')
        previous=t
        times.append(t)
        if t+1e-6 <len(rows)*DT:
            continue
        if t-len(rows)*DT >= DT:
            raise ValueError('Unsampled interval exceeds one detector period')
        if not rows:
            width,height = frame.width,frame.height
            if width*9 != height*16:
                raise ValueError('Expected a 16:9 recording')
        rgb=frame.to_ndarray(format='rgb24')
        small=cv2.resize(rgb,(640,360),interpolation=cv2.INTER_AREA)
        if cache:
            cv2.imwrite(str(cache/f'{tag}-{len(rows):03d}.jpg'),cv2.cvtColor(small,cv2.COLOR_RGB2BGR))
        x0,y0,x1,y1=(int(v*n) for v,n in zip(CROP,[width,height,width,height]))
        zoom=cv2.resize(rgb[y0:y1,x0:x1],(640,360),interpolation=cv2.INTER_AREA)
        result=engine.infer(small,opts)
        full=[o for o in result['objects'] if o['label'] in TYPES]
        crop=[transform(o) for o in engine.infer_objects(zoom,THRESHOLD) if o['label'] in TYPES]
        gray=cv2.cvtColor(small,cv2.COLOR_RGB2GRAY)[151:308,64:576]
        rows.append(dict(t=t,full=full,crop=crop,lanes=result['lanes'],
                         laneFraction=result['lanePixelFraction'],
                         dark=round(float((gray<=32).mean()),5),bright=round(float((gray>=220).mean()),5)))
    if len(rows)!=int(seconds*HZ):
        raise ValueError('Clip shorter than requested')
    return dict(id=tag,width=width,height=height,sourceFrames=len(times),maxGap=round(float(np.diff(times).max()),6),
                full=summary(rows,'full'),crop=summary(rows,'crop'),sampleCount=len(rows),
                medianLaneFraction=round(float(np.median([r['laneFraction'] for r in rows])),6),
                medianDark=round(float(np.median([r['dark'] for r in rows])),6),
                medianBright=round(float(np.median([r['bright'] for r in rows])),6),rows=rows,
                inputSha256=signature(path))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('paths',type=Path,nargs='+',help='Local 16:9 front camera clip(s)')
    parser.add_argument('--seconds',type=int,default=SECONDS,choices=range(1,61))
    parser.add_argument('--cache',action='store_true',help='Store small private JPEG frames for review')
    parser.add_argument('--out',type=Path,default=OUT/'ad-hoc'/'report.json')
    args=parser.parse_args()
    if any(p.resolve()==args.out.resolve() for p in args.paths):
        raise SystemExit('Output cannot overwrite an input')
    args.out.parent.mkdir(exist_ok=True,parents=True)
    cache = args.out.parent/'private'/'frames' if args.cache else None
    if cache:
        cache.mkdir(exist_ok=True,parents=True)
    engine=model()
    report=dict(source='video-only',modelSha256=engine.model_info,detector='YOLOX',lane='YOLOP',
                start=0,secondsPerClip=args.seconds,hz=HZ,threshold=THRESHOLD,
                crop=CROP,boxFormat='xyxy normalized to the original frame',clips=[])
    for i,p in enumerate(args.paths):
        clip=analyze(engine,p,chr(65+i),cache,args.seconds)
        report['clips'].append(clip)
        print({k:v for k,v in clip.items() if k!='rows'},flush=True)
        args.out.write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding='utf8')


if __name__=='__main__':
    main()
