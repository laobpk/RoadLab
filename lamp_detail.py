"""Revisit only the four exact frames of each local colour candidate.

Test for a *new spot*, never whether the driver braked. No motion or speed
measurements are used. Crops are discarded as soon as the test finishes.
"""
import cv2
import numpy as np

from lamp_pixels import sample


def classify(crops):
    """A horizontal highlight in the same place on both newer samples.

    These are exploratory thresholds on a 40 x 30 RGB crop. Require the
    change to beat both earlier frames, allowing one pixel of box jitter.
    """
    r,g,b=crops.astype(np.float32).transpose(3,0,1,2)
    kernel=np.ones((3,3),np.uint8)
    before=cv2.dilate(r[:2].max(0),kernel)
    gain=r[2:]-before
    # Compare against the middle of the body, outside the three lamp
    # windows. Red spill can brighten the whole body around a clipped core.
    body=np.median(r[:,11:22,12:28],axis=(1,2))
    rise=body[2:]-body[:2].min()
    red=r[2:]-np.maximum(g[2:],b[2:])
    bright=((r[2:]>=200)&(red>=20)) | ((r[2:]>180)&(red>85))
    white=(r[2:]>240)&(g[2:]>170)&(b[2:]>125)
    local=bright & (gain>rise[:,None,None]+25)
    # White can support a clipped centre only *after* the independent
    # three-zone red test. An all-white frame cannot pass that first test.
    hot=((local|white)&(gain>32))[:,:8,13:27].astype(np.uint8)
    # Each frame needs a run of three neighbouring pixels. Require those
    # runs to overlap, tolerating a one pixel displacement.
    bars=[cv2.erode(mask,np.ones((1,3),np.uint8),borderValue=0) for mask in hot]
    if (bars[0]&cv2.dilate(bars[1],kernel)).any():
        return 'spot'
    if rise.min()>=25:
        return 'body'
    return 'unclear'


def _frames(src,stream,start):
    # A keyframe seek saves decoding the whole trip again. sample() checks
    # exact presentation timestamps, including those of both baseline frames.
    src.seek(int(start/stream.time_base),stream=stream)
    for frame in src.decode(stream):
        if frame.pts is None or (frame.width,frame.height)!=(1280,720):
            raise ValueError('无法对齐灯区原片')
        yield round(float(frame.pts*frame.time_base),6),frame


def patches(video,events):
    import av
    with av.open(str(video)) as src:
        stream=src.streams.video[0]
        stream.thread_type='AUTO'
        stream.thread_count=4
        for e in events:
            rows=[(p['t'],[[*p['box'],1]],[]) for p in e['trail']]
            frames=_frames(src,stream,rows[0][0])
            crops=[a for _,_,a in sample(frames,rows)]
            if len(crops)!=4:
                raise ValueError('候选缺少灯区原帧')
            yield np.stack(crops)
