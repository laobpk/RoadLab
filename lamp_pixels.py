"""Private, local-only vehicle colour samples at Daily's regular presentation times."""
import hashlib
import inspect
import os
from pathlib import Path
import tempfile
from zipfile import BadZipFile

import cv2
import numpy as np

from merge_signal import source_frames
from lamp_signal import metrics, ZONES

SIZE=(40,30)


def eligible(box):
    x,y,r,b,p=box
    return (p>=.38 and 0<x<r<639 and 0<y<b and 160<=b<=280 and 12<=r-x<=210
            and 9<=b-y<=160 and .6<=(r-x)/(b-y)<=2.8)


def sample(frames,rows):
    """No seeking by nominal frame number. Missing or changed PTS invalidate the batch."""
    pending=iter(enumerate(rows))
    target=next(pending,None)
    for t,frame in frames:
        if target is None:
            return
        i,(stamp,boxes,_)=target
        if t<stamp:
            continue
        if t!=stamp:
            raise ValueError('灯光采样未匹配到原帧')
        rgb=None
        for j,box in enumerate(boxes):
            if not eligible(box):
                continue
            if rgb is None:
                rgb=frame.to_ndarray(format='rgb24')
            x,y,r,b=(int(round(u*2)) for u in box[:4])
            patch=rgb[y:b,x:r]
            yield i,j,cv2.resize(patch,SIZE,interpolation=cv2.INTER_AREA)
        target=next(pending,None)
    if target is not None:
        raise ValueError('原片未覆盖所有采样时刻')


def fingerprint(key):
    return hashlib.sha256(key.encode()+Path(__file__).read_bytes()+
                          inspect.getsource(metrics).encode()+repr(ZONES).encode()+
                          Path(__file__).with_name('merge_signal.py').read_bytes()).hexdigest()


def load(video,rows,key,cache,*,extract=False):
    """Store numbers only. Keep no vehicle images in the cache."""
    tag=fingerprint(key)
    if cache.is_file():
        try:
            with np.load(cache,allow_pickle=False) as saved:
                if str(saved['tag'])==tag:
                    indices,features=saved['indices'],saved['features']
                    if indices.shape==(len(features),2) and features.shape==(len(indices),13):
                        return indices,features
        except (KeyError,ValueError,OSError,BadZipFile,EOFError):
            pass
    if not extract:
        return None
    print('提取灯区颜色',video.parent.name,flush=True)
    indices=[]
    features=[]
    colors=[]
    for i,j,patch in sample(source_frames(video),rows):
        indices.append((i,j))
        colors.append(patch)
        if len(colors)==256:
            features.extend(metrics(np.asarray(colors)))
            colors.clear()
    if colors:
        features.extend(metrics(np.asarray(colors)))
    indices=np.asarray(indices,dtype=np.int32).reshape(-1,2)
    features=np.asarray(features,dtype=np.float32).reshape(-1,13)
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(dir=cache.parent,delete=False) as f:
            tmp=Path(f.name)
            np.savez_compressed(f,tag=tag,indices=indices,features=features)
        os.replace(tmp,cache)
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)
    print('原帧灯区已缓存',video.parent.name,len(indices),flush=True)
    return indices,features
