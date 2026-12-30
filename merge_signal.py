"""Colour evidence from original video, separately from the offline detector and notes."""
import hashlib
import json
import math
from pathlib import Path

import cv2
import numpy as np

from gpu_replay import atomic

MAX_AGE = .56


def regular_rows(rows):
    """First available detection in each half-second, ignoring extra analysis windows."""
    previous = -1
    for row in rows:
        tick = math.floor((row[0]+1e-6)*2)
        if tick > previous:
            previous = tick
            yield row


def regions(boxes):
    # Only bound the work per frame. Association and lamp checks happen later.
    for x,y,r,b,p in boxes:
        w,h = r-x,b-y
        if w >= 30 and h >= 20 and x+r >= 575 and p >= .35:
            yield max(0,int(x-.25*w)),max(0,int(y)),min(640,math.ceil(r+.22*w)),min(360,math.ceil(b))


def components(frame, bounds):
    """Z Flip5 AVC limited-range BT.709. Coordinates follow the 640x360 detections."""
    x,y,r,b = bounds
    def plane(p):
        return np.frombuffer(p,dtype=np.uint8).reshape(p.height,p.line_size)
    # Keep the chroma resolution. Score connected amber regions, not isolated hot pixels.
    if frame.format.name=='yuv420p' and frame.colorspace==1 and frame.color_range==1:
        luma = plane(frame.planes[0])[2*y:2*b,2*x:2*r]
        Y = cv2.resize(luma,(r-x,b-y),interpolation=cv2.INTER_AREA).astype(np.float32)
        U,V = (plane(p)[y:b,x:r].astype(np.float32)-128 for p in frame.planes[1:])
        Y = (Y-16)*1.1644
        red,green,blue = Y+1.7927*V, Y-.2132*U-.5329*V, Y+2.1124*U
    else:
        rgb=frame.reformat(width=640,height=360,format='rgb24',interpolation='AREA').to_ndarray()
        red,green,blue=rgb[y:b,x:r].astype(np.float32).transpose(2,0,1)
    mask=((red>220)&(green>105)&(blue<160)&(green-blue>49)&(red-blue>96)).astype('uint8')
    if not mask.any():
        return []
    _,_,stats,centers=cv2.connectedComponentsWithStats(mask,connectivity=8)
    return [[round(x+cx,1),round(y+cy,1),int(area),int(width),int(height)]
            for (_,_,width,height,area),(cx,cy) in zip(stats[1:],centers[1:]) if area>=3]


def observe(frames,rows):
    pending = iter(regular_rows(rows))
    row = next(pending,None)
    last = None
    roi = None
    prev = -1
    for t,frame in frames:
        if not math.isfinite(t) or t<=prev:
            raise ValueError('原片时间戳不递增')
        prev=t
        while row and row[0] <= t:
            last=row[0]
            rs=list(regions(row[1]))
            roi = None
            if rs:
                left,top,right,bottom=zip(*rs)
                roi=min(left),min(top),max(right),max(bottom)
            row=next(pending,None)
        yield [t,components(frame,roi) if roi and t-last<=MAX_AGE else []]


def source_frames(video):
    import av
    with av.open(str(video)) as src:
        stream=src.streams.video[0]
        stream.thread_type='AUTO'
        stream.thread_count=4
        for frame in src.decode(stream):
            if (frame.width,frame.height)!=(1280,720) or frame.pts is None:
                raise ValueError('本实验仅支持带原始时间戳的 1280 × 720 行程')
            yield round(float(frame.pts*frame.time_base),6),frame


def extract(video, data, cache):
    fingerprint=hashlib.sha256(Path(__file__).read_bytes()+data['key'].encode()).hexdigest()
    if cache.is_file():
        old=json.loads(cache.read_text(encoding='utf8'))
        if old['key']==fingerprint and len(old['stream'])==data['sourceFrames']:
            return old['stream']
    before=video.stat()
    stream=[]
    for pair in observe(source_frames(video), data['rows']):
        stream.append(pair)
        if len(stream)%15000==0:
            print('原帧检查',len(stream),'/',data['sourceFrames'],flush=True)
    after=video.stat()
    if (len(stream)!=data['sourceFrames'] or not stream
            or (before.st_size,before.st_mtime_ns)!=(after.st_size,after.st_mtime_ns)):
        raise ValueError('录像不完整或已变化，未发布缓存')
    atomic(cache,json.dumps(dict(key=fingerprint,stream=stream),separators=(',',':')))
    return stream
