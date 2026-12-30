"""Synthetic object-level regression fixture. No camera frames, learned model or vehicle I/O."""
import sys, json, argparse, hashlib, subprocess, tempfile
from pathlib import Path
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parent
opt=argparse.ArgumentParser()
opt.add_argument('recorder',type=Path,nargs='?',help='optional legacy adas-recorder directory')
opt.add_argument('--out',type=Path,default=ROOT/'out')
args=opt.parse_args()
if args.recorder:
    lib=args.recorder.resolve()/'tools/replay'
else:
    from recorder_paths import REPLAY
    lib=REPLAY
if not all((lib/name).is_file() for name in ('lane_relation.py','export_scene.py')):
    opt.error('缺少场景回放模块，请核对 recorder.local.json 中的 replay 目录')
sys.path.insert(0,str(lib))
import lane_relation as lr
import export_scene as es
assert Path(es.__file__).parent==lib and Path(lr.__file__).parent==lib
out=args.out
out.mkdir(parents=True,exist_ok=True)
step=100_000_000
base=60_000_000_000
names={'clean':'双侧标线','rail':'右标线漏检，远侧护栏替代','gap':'连续丢样'}
def pose(t):
    # Relative motion: target is 2 m/s slower. Its full rear width is 1.8 m.
    u=min(1,max(0,(t-2.2)/2.6))
    return 3.6*(1-u*u*(3-2*u)),29-2*t
def line(x,y):
    return 320+(y-160)*x/1.5
def sample(i,k):
    t=i/2
    x,z=pose(t)
    y=160+470*1.5/z
    box=[line(x-.9,y),y-470*1.5/z,line(x+.9,y),y,.98]
    # One alternate hypothesis: an adjacent roadside feature gets classified as a line.
    edges=[-1.8,5.4 if k=='rail' and 1<=t<4.5 else 1.8]
    polygons=[];runs=[]
    for x0 in edges:
        # Clip to image boundaries before constructing a normalised polygon.
        h=min(315,160+315*1.5/(abs(x0)+.055))
        polygons.append([[line(x0+a,b)/640,b/360] for a,b in [(-.055,164),(.055,164),(.055,h),(-.055,h)]])
    for y0 in range(165,316,3):
        for x0 in edges:
            l=max(0,round(line(x0-.055,y0)))
            r=min(640,round(line(x0+.055,y0)))
            if r>l:runs.extend([y0,l,r])
    row=dict(synthetic=True,case=k,schemaVersion=2,sensorTimestampNs=base+i*5*step-20_000_000,
             receivedNs=base+i*5*step,completedNs=base+(i*5+2)*step,coordinateSpace='camera_yuv_unrotated',
             imageWidth=640,imageHeight=360,vehicleBoxes=[box],vehicleCandidates=1,sceneLaneRuns=runs)
    f={'objects':[{'classId':2,'box':[v/n for v,n in zip(box,[640,360,640,360])]}],'lanes':polygons}
    res=lr.describe(dict(status='observed',sourceTime=t,frame=f),shape_gate=True)['items'][0]
    return row,res
def dump(path,rows):
    path.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows),encoding='utf8')
rows={};obs={};screens={}
for k in names:
    items=[sample(i,k) for i in range(17) if not(k=='gap' and 3<=i<=9)]
    rows[k]=[a[0] for a in items]
    obs[k]={r['receivedNs']:v for r,v in items}
    dest=out/k;dest.mkdir(exist_ok=True)
    dump(dest/'perception.jsonl',rows[k])
    dump(dest/'relations.jsonl',[dict(receivedNs=ts,**v) for ts,v in obs[k].items()])
    screens[k]=list(es.samples(rows[k]))
    for j,v in enumerate(screens[k]):
        ts=base+j*step
        allowed=[r for r in rows[k] if r['completedNs']<=ts and ts-r['receivedNs']<es.TTL]
        assert v is (allowed[-1] if allowed else None)
    assert all(e['egoLane']=='unknown' and e['collisionRisk']=='unknown' for e in obs[k].values())
assert all(len(a)==92 for a in screens.values())
assert obs['clean'][base+10*step]['relation']=='right_of_pair'
assert obs['rail'][base+10*step]['relation']=='inside_pair'
assert all(screens['gap'][i] is None for i in range(35,52))
assert screens['gap'][34] and screens['gap'][52]
dump(out/'truth.jsonl',[{'receivedNs':base+i*step,'targetCenterRightM':pose(i/10)[0],
     'targetRearAheadM':pose(i/10)[1],'egoLaneRightBoundaryM':1.8,'targetWidthM':1.8} for i in range(92)])
summary={'synthetic':True,'sampleHz':2,'deliveryDelayMs':200,'frameHz':10,'displayTTLms':2500,
         'atReceivedSecond1':{k:obs[k][base+10*step]['relation'] for k in names},
         'blankAfterDropSeconds':[3.5,5.2],'replayFrameCount':92,
         'files':{f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in [lib/'lane_relation.py',lib/'export_scene.py']}}
(out/'report.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
print(summary)
fontdir=Path('C:/Windows/Fonts')
fonts={s:ImageFont.truetype(str(fontdir/'msyh.ttc'),s) for s in [16,18,20,22,26,34]}
def draw(j):
    im=Image.new('RGB',(1440,810),'#07121e')
    d=ImageDraw.Draw(im)
    def label(x,y,text,sz=18,col='#dfeaf4'):
        d.text((x,y),text,fill=col,font=fonts[sz])
    label(44,30,'ROADLAB    /    01',18,'#63eed0')
    label(44,65,'同一次加塞，三种感知输入',34)
    label(1010,41,'合成观测   /   2 Hz   /   完成延迟 200 ms',18)
    label(1010,74,'回放时钟   %04.1f s'% (j/10),22,'#62eed2')
    x,z=pose(j/10)
    d.rounded_rectangle((42,139,455,719),12,fill='#102133')
    label(64,157,'仿真真值 · 俯视',22)
    label(64,196,'金色车辆相对自车的横向位置  %+.2f m'%x,16,'#a6bfce')
    # Uniform scale for both axes. Ego front is the origin.
    scale=11.8
    def px(x):return 226+scale*x
    def py(z):return 643-scale*z
    for k in (-1.8,1.8,5.4):
        for y in range(244,698,26):
            d.line((px(k),y,px(k),y+15),fill='#7597ab',width=2)
    d.line((px(5.4)+4,243,px(5.4)+4,701),fill='#fc9f68',width=3)
    for u,v,col in [(0,-4.3,'#5dedd2'),(x,z,'#ffc65d')]:
        d.rounded_rectangle((px(u-.9),py(v+4.3),px(u+.9),py(v)),4,fill=col)
        d.rectangle((px(u-.68),py(v+3.35),px(u+.68),py(v+2.4)),fill='#163344')
    label(95,647,'自车',18,'#5dedd2')
    label(312,py(z)-38,'前方车辆',18,'#ffc65d')
    label(314,674,'护栏',16,'#fc9f68')
    for k,top in zip(names,[139,338,537]):
        d.rounded_rectangle((478,top,1397,top+182),12,fill='#102133')
        r=screens[k][j]
        frame=es.draw(r)
        im.paste(Image.fromarray(frame[:,:,::-1]).resize((320,180),Image.Resampling.LANCZOS),(480,top+1))
        label(824,top+19,names[k],22)
        if r is not None:
            ts=r['receivedNs'];item=obs[k][ts]
            desc={'right_of_pair':'在边界对右侧','inside_pair':'在边界对之间','crosses_boundary':'与边界相交','unknown':'未知'}[item['relation']]
            label(824,top+63,desc+'   /   '+item['relation'],22,'#ffd67d' if k=='rail' else '#65efd2')
            label(824,top+115,'观测年龄 %d ms    ·    本车道归属未知    ·    碰撞风险未知'%((base+j*step-ts)//1_000_000),16,'#a5bed4')
        else:
            label(824,top+70,'结果已过期，等待新样本' if j>2 else '等待首次结果',22,'#ffb881')
    label(43,751,'使用 ADAS Recorder 的局部边界关系与回放代码。车辆框和候选线为人工生成，未运行相机模型。',18,'#95b0c7')
    return im
with tempfile.TemporaryDirectory(dir=out) as td:
    src=Path(td)/'test.mp4'
    es.export(out/'clean'/'perception.jsonl',src)
    cap=cv2.VideoCapture(str(src));count=0
    while cap.read()[0]:count+=1
    cap.release()
    assert count==92
p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-s','1440x810','-framerate','10','-i','-','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','16','-movflags','+faststart',str(out/'cut-in.mp4')],stdin=subprocess.PIPE)
for j in range(92):
    im=draw(j)
    if j==19:im.save(out/'comparison.png')
    p.stdin.write(im.tobytes())
p.stdin.close()
assert p.wait()==0
