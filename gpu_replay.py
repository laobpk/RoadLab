"""Offline YOLOP for local, completed ADAS Recorder trips. No phone control."""
import argparse
import csv
import hashlib
import inspect
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import webbrowser
from urllib.parse import quote

import numpy as np

from recorder_paths import ROOT, SESSIONS, REPLAY

MODEL = REPLAY/'models'/'yolop-640.onnx'
ENV = ROOT/'build'/'gpu-env'
OUTPUT = ROOT/'build'/'gpu-trips'
DAY = re.compile(r'[0-9]{8}_[0-9]{6}')
CUDA = 'CUDAExecutionProvider'
NORMAL_HZ, DETAIL_HZ = 2, 10
THRESHOLD = .25
KNOWN_MODEL = 'cd66a3e0087a7258ae07768cc02cb742eed93865727ae4c9baf969b8fa190696'


def verify_profile(entries):
    # A provider in get_available_providers() does not prove any network kernels ran.
    conv = {}
    providers = {}
    for item in entries:
        if item.get('cat') != 'Node':
            continue
        args = item.get('args', {})
        provider = args.get('provider')
        if not provider:
            continue
        providers[provider] = providers.get(provider, 0) + 1
        if 'Conv' in args.get('op_name', ''):
            conv[provider] = conv.get(provider, 0) + 1
    if not conv.get(CUDA) or set(conv) != {CUDA}:
        raise RuntimeError('未确认所有卷积在 CUDA 上执行，已停止。')
    return dict(convolutions=conv, nodes=providers)


class CudaDetector:
    def __init__(self):
        if 'onnxruntime' in sys.modules:
            raise RuntimeError('请在独立 Python 进程中启动复核。')
        import torch
        device = next((i for i in range(torch.cuda.device_count())
                       if 'RTX 4070' in torch.cuda.get_device_name(i)), None)
        if device is None:
            raise RuntimeError('未检测到可用的 RTX 4070，保留待处理行程。')
        self.name = torch.cuda.get_device_name(device)
        if not (ENV/'onnxruntime').is_dir():
            raise RuntimeError('请先配置 build/gpu-env 中的 GPU 版 ONNX Runtime。')
        sys.path.insert(0, str(ENV))
        import onnxruntime as ort
        if CUDA not in ort.get_available_providers():
            raise RuntimeError('当前 ONNX Runtime 未提供 CUDA，未切换到 CPU。')
        sys.path.insert(0, str(REPLAY))
        from experiment_yolop_objects import decode
        self.decode = decode
        self.canvas = np.full((1,3,640,640),114,dtype=np.float32)
        self.gain = np.asarray([1/(255*n) for n in (.229,.224,.225)],np.float32)[:,None,None]
        self.bias = np.asarray([.485/.229,.456/.224,.406/.225],np.float32)[:,None,None]
        self.canvas[0] *= self.gain
        self.canvas[0] -= self.bias
        self.ys = np.array([180+round(10.8*i) for i in range(15)])
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        opts.enable_profiling = True
        with tempfile.TemporaryDirectory(dir=OUTPUT) as temp:
            opts.profile_file_prefix = str(Path(temp)/'probe')
            self.session = ort.InferenceSession(str(MODEL), sess_options=opts, providers=[
                (CUDA, dict(device_id=device, cudnn_conv_algo_search='HEURISTIC', use_tf32='0'))])
            self.session.disable_fallback()
            if self.session.get_providers()[0] != CUDA:
                raise RuntimeError('CUDA 初始化失败，拒绝 CPU 回退。')
            self.input = self.session.get_inputs()[0].name
            self.infer(np.zeros((360,640,3),dtype=np.uint8))
            trace = Path(self.session.end_profiling())
            self.audit = verify_profile(json.loads(trace.read_text(encoding='utf8')))
        self.audit.update(device=self.name, runtime=ort.__version__, modelSha256=KNOWN_MODEL)
        print(self.name, '· GPU 预检通过 · CUDA 卷积', self.audit['convolutions'][CUDA],flush=True)

    def infer(self, rgb):
        inner = self.canvas[0,:,140:500,:]
        np.multiply(rgb.transpose(2,0,1),self.gain,out=inner)
        inner -= self.bias
        raw, seg = self.session.run(['det_out','lane_line_seg'], {self.input:self.canvas})
        if raw.shape != (1,25200,6) or seg.shape != (1,2,640,640):
            raise ValueError('YOLOP 输出维度不匹配')
        objects = self.decode(raw[0],(640,360),(1,0,140,640,360),THRESHOLD)
        boxes = [[round(a*n,2) for a,n in zip(obj['box'],(640,360,640,360))]+[obj['score']]
                 for obj in objects]
        scores = seg[0][:,140+self.ys,:]
        if not np.isfinite(scores).all():
            raise ValueError('车道候选含无效数值')
        mask = scores[1] > scores[0]
        edges = np.diff(np.pad(mask,((0,0),(1,1))),axis=1)
        lines = [[int(y),*np.flatnonzero(row).tolist()] for y,row in zip(self.ys,edges) if row.any()]
        return boxes,lines


def read_speed(folder):
    with (folder/'camera_timestamps.csv').open(encoding='utf-8-sig',newline='') as f:
        first = next(csv.DictReader(f),None)
    if not first:
        raise ValueError('缺少相机时间戳，无法对齐')
    offset = int(first['sensor_timestamp_ns']) - 1000*int(first['codec_pts_us'])
    points = []
    with (folder/'gps.csv').open(encoding='utf-8-sig',newline='') as f:
        for row in csv.DictReader(f):
            try:
                t = (int(row['location_elapsed_ns'])-offset)/1e9
                v,acc = float(row['speed_mps'])*3.6,float(row['accuracy_m'])
            except (ValueError,TypeError,KeyError):
                continue
            if (0<=t and 0<acc<=10 and 0<=v<350 and (not points or t>points[-1][0])):
                points.append([round(t,6),round(v,3)])
    return points


def find_events(gps, seconds, focus=()):
    """Offline selections by measured motion only. No pedal or hazard labels."""
    picked=[]
    def add(peak,title,detail):
        if not 0<=peak<seconds or any(abs(e['peak']-peak)<20 for e in picked):
            return False
        picked.append(dict(peak=round(peak,4),start=round(max(0,peak-8),4),
                           end=round(min(seconds,peak+10),4),title=title,detail=detail))
        return True
    for t in focus:
        add(t,'指定复核','手动指定的复核时间，按视频原始时间戳采样。')
    groups=[[],[],[]]
    for i in range(len(gps)-6):
        span=gps[i:i+7]
        if not all(.75<=b[0]-a[0]<=1.25 for a,b in zip(span,span[1:])):
            continue
        v0=span[0][1]
        for j in (3,6):
            dt=span[j][0]-span[0][0]
            v1=span[j][1]
            difference=v0-v1
            decel=difference/(3.6*dt)
            k=None
            if j==3 and v0>=25 and decel>1.1:
                k,score=0,decel
            elif j==6 and v0>=85 and .15<=decel<=.7 and all(
                    b[1]<a[1] for a,b in zip(span,span[1:])):
                k,score=1,v0
            elif j==6 and difference<-20 and v0<45:
                k,score=2,-decel
            if k is not None:
                groups[k].append((score,span[0][0]+dt/2,
                    f'GPS 在 {dt:.1f} 秒内由 {v0:.1f} 变为 {v1:.1f} km/h。未推断踏板动作。'))
    for label,group,n in zip(('明显减速','高速缓降','低速提速'),groups,(3,3,1)):
        for _,t,detail in sorted(group,reverse=True):
            if add(t,label,detail):
                n-=1
            if n==0:
                break
    if not picked and seconds>0:
        add(seconds/2,'行程抽检','未筛出典型变速窗口，保留视频中段抽检。')
    return sorted(picked,key=lambda x:x['start'])


def scheduled(frames, events, hz=NORMAL_HZ, dense=DETAIL_HZ):
    """Absolute PTS grid, no duplicated frames or backfilling through gaps."""
    last=-1.
    next_tick=0.
    rate=0
    for t,frame in frames:
        if not math.isfinite(t) or t<=last:
            raise ValueError('视频时间戳不连续或倒退')
        last=t
        target=dense if any(e['start']<=t<e['end'] for e in events) else hz
        if target!=rate:
            next_tick=t
            rate=target
        if t+1e-6>=next_tick:
            next_tick=(math.floor((t+1e-6)*rate)+1)/rate
            yield t,frame


def iter_frames(stream,media,counters):
    for frame in media.decode(stream):
        if frame.pts is None:
            raise ValueError('视频帧缺少 PTS')
        t=float(frame.pts*frame.time_base)
        if frame.width*9 != frame.height*16:
            raise ValueError('需要 16:9 的 ADAS Recorder 原片')
        counters['count']+=1
        counters['last']=t
        yield t,frame


def process(folder,detector,focus):
    import av
    video=folder/'camera.mp4'
    start=time.perf_counter()
    rows=[]
    gps=read_speed(folder)
    counts={'count':0,'last':0}
    with av.open(str(video)) as media:
        stream=media.streams.video[0]
        stream.thread_type='AUTO'
        stream.thread_count=4
        duration=float(stream.duration*stream.time_base) if stream.duration else (media.duration or 0)/1e6
        expected=stream.frames
        events=find_events(gps,duration,focus)
        frames=iter_frames(stream,media,counts)
        for t,frame in scheduled(frames,events):
            rgb=frame.reformat(width=640,height=360,format='rgb24',interpolation='AREA').to_ndarray()
            boxes,lines=detector.infer(rgb)
            rows.append([round(t,6),boxes,lines])
            if len(rows)%750==0:
                print(f'  {len(rows)} 次识别 · 原片 {t:.0f} / {duration:.0f} 秒',flush=True)
        if not rows or (expected and expected!=counts['count']) or duration-counts['last']>2:
            raise ValueError('原片未完整解码，未保存为已完成')
    return dict(schema='roadlab.offline.1',gpu=detector.name,audit=detector.audit,
                hz=NORMAL_HZ,denseHz=DETAIL_HZ,sourceFrames=counts['count'],
                seconds=round(time.perf_counter()-start,2),duration=duration,
                events=events,gps=gps,rows=rows)


def key(folder,focus):
    # Edits to rendering or private notes must not trigger hours of new inference.
    compute=[verify_profile,CudaDetector,read_speed,find_events,scheduled,iter_frames,process]
    source=''.join(inspect.getsource(f) for f in compute if inspect.isclass(f) or inspect.isfunction(f))
    parts=[KNOWN_MODEL,NORMAL_HZ,DETAIL_HZ,THRESHOLD,focus,source]
    for path in [folder/f for f in ('camera.mp4','gps.csv','camera_timestamps.csv','session.json')]+[
            REPLAY/'perception.py', REPLAY/'experiment_yolop_objects.py']:
        st=path.stat()
        parts.append([st.st_size,st.st_mtime_ns])
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def atomic(path,text):
    with tempfile.NamedTemporaryFile('w',encoding='utf-8',dir=path.parent,delete=False) as tmp:
        tmp.write(text)
    Path(tmp.name).replace(path)


def render(data,folder,destination):
    try:
        video=quote(Path(os.path.relpath(folder/'camera.mp4',destination)).as_posix())
    except ValueError:
        video=(folder/'camera.mp4').resolve().as_uri()
    content=json.dumps(dict(data,video=video),ensure_ascii=False,separators=(',',':'),
                       allow_nan=False).replace('<','\\u003c')
    page=(ROOT/'gpu_trip.html').read_text(encoding='utf8')
    if page.count('/*REPORT*/null')!=1:
        raise ValueError('报告模板缺少数据入口')
    atomic(destination/'index.html',page.replace('/*REPORT*/null',content))


def analyze(folders,focus,force=False):
    import trip_context
    detector=None
    def get_detector():
        nonlocal detector
        if detector is None:
            if hashlib.sha256(MODEL.read_bytes()).hexdigest()!=KNOWN_MODEL:
                raise ValueError('请核对本地 YOLOP 权重版本')
            detector=CudaDetector()
        return detector
    outputs=[]
    OUTPUT.mkdir(parents=True,exist_ok=True)
    for folder in folders:
        folder=folder.resolve()
        manifest=json.loads((folder/'session.json').read_text(encoding='utf-8-sig'))
        if (not DAY.fullmatch(folder.name) or manifest.get('id')!=folder.name
                or manifest.get('status')!='STOPPED' or manifest.get('sceneOnly')
                or not (folder/'camera.mp4').is_file()):
            continue
        base=OUTPUT/folder.name
        if focus:
            # A spot check must not replace the ordinary daily analysis.
            base=base/('focus-'+hashlib.sha256(json.dumps(focus).encode()).hexdigest()[:12])
        base.mkdir(parents=True,exist_ok=True)
        cache=base/'analysis.json'
        tag=key(folder,focus)
        data=None
        if cache.is_file() and not force:
            try:
                prior=json.loads(cache.read_text(encoding='utf-8'))
            except ValueError:
                prior=None
            if isinstance(prior,dict) and prior.get('key')==tag and prior.get('rows'):
                data=prior
                print('复用已完成的分析',folder.name,flush=True)
        if data is None:
            print('开始 GPU 复核',folder.name,flush=True)
            data=process(folder,get_detector(),focus)
            if key(folder,focus)!=tag:
                raise RuntimeError('原始行程在处理期间发生变化')
            data['key']=tag
            atomic(cache,json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False))
            print(f"  完成 {len(data['rows'])} 帧分析，耗时 {data['seconds']} 秒",flush=True)
        page=base/'index.html'
        revision=base/'report.sha256'
        stamp=trip_context.report_stamp(folder,cache,focus)
        if not page.exists() or not revision.is_file() or revision.read_text()!=stamp:
            report=trip_context.decorate(data,folder,base,get_detector,focus,atomic)
            render(report,folder,base)
            atomic(revision,stamp)
        outputs.append(page)
    return outputs


def main():
    cli=argparse.ArgumentParser(description='Z Flip5 采集，RTX 4070 离线复核')
    cli.add_argument('--usb',action='store_true',help='从已授权的手机增量导入')
    cli.add_argument('--since',default='20261229',help='包含该日及以后的行程 YYYYMMDD')
    cli.add_argument('--session',type=Path,help='本机指定的单次完整行程目录')
    cli.add_argument('--focus',type=float,action='append',default=[],help='加密采样位置（视频秒）')
    cli.add_argument('--force',action='store_true',help='忽略已有缓存，重新处理')
    cli.add_argument('--open',action='store_true')
    args=cli.parse_args()
    if args.session and args.usb or (args.focus and not args.session):
        cli.error('指定片段需配合 --session 使用，单次目录不同时指定 USB')
    if args.usb:
        from pull_recorder import pull_new
        print('新增行程',len(pull_new(args.since)),flush=True)
    if not re.fullmatch('[0-9]{8}',args.since):
        cli.error('日期格式应为 YYYYMMDD')
    folders=[args.session] if args.session else sorted(p for p in SESSIONS.iterdir()
        if DAY.fullmatch(p.name) and p.name[:8]>=args.since and p.is_dir()
        and (p/'session.json').is_file() and not p.is_symlink())
    reports=analyze(folders,args.focus,args.force)
    if not reports:
        print('没有已完成的录像行程')
        return
    print('最近的复核报告',reports[-1],flush=True)
    if not args.session:
        try:
            from flow_report import publish
            publish(lights=args.usb)
        except (OSError,ValueError,ImportError,RuntimeError) as exc:
            print('行程复核已保留，全程通行暂未更新。',exc,flush=True)
    if args.open:
        webbrowser.open(reports[-1].as_uri())


if __name__=='__main__':
    try:
        main()
    except (OSError,ValueError,ImportError,RuntimeError) as exc:
        sys.exit(f'复核未完成，原始行程已保留。{exc}')
