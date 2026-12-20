"""Paired readout of the unwarped fisheye and ideal pinhole using the same YOLOP."""
from functools import lru_cache
import base64, struct, threading
from vision import Perception
from engine import num

lock=threading.Lock()

@lru_cache(maxsize=1)
def detector():
    return Perception()

def compare(payload):
    height=num(payload['height'],.4,2)
    images=payload['images']
    if not isinstance(images,list) or len(images)!=2:raise ValueError('需要一对图像')
    rows=[]
    with lock:
        net=detector()
        cv=net.cv
        for encoded in images:
            raw=base64.b64decode(encoded,validate=True)
            if len(raw)<33 or raw[:16]!=b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' or struct.unpack('>II',raw[16:24])!=(640,360):
                raise ValueError('图像必须是 640 × 360 PNG')
            image=cv.imdecode(net.np.frombuffer(raw,net.np.uint8),cv.IMREAD_COLOR)
            if image is None:raise ValueError('图像解码失败')
            result=net.infer(cv.cvtColor(image,cv.COLOR_BGR2RGB),.36)
            items=[]
            for l,t,r,b,conf in result['boxes']:
                depth=height*268.51188/(b-180) if b>182 and b<359 else None
                items.append(dict(box=[l,t,r,b],confidence=conf,depth=depth))
            rows.append(items)
    return dict(reference=rows[0],corrected=rows[1],model=net.det.sha)
