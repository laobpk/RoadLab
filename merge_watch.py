"""Offline replay of right-neighbour evidence. No steering or speed outputs."""
from dataclasses import dataclass, field
from itertools import combinations
import argparse
import json
from math import hypot
import os
from pathlib import Path
import re
from statistics import median
from urllib.parse import quote
import webbrowser

from gpu_replay import OUTPUT, SESSIONS, ROOT, atomic, key
from merge_signal import MAX_AGE, regular_rows, extract

DEST=ROOT/'build'/'merge-watch'


def right_boundary(lines):
    """Fit the nearest consistent dashes for this fixed, uncalibrated mount."""
    points=[]
    for y,*xs in lines:
        if 191<=y<=256:
            candidates=[(l+r)/2 for l,r in zip(xs[::2],xs[1::2]) if 3<=r-l<=24
                        and abs((l+r)/2-(378+1.8*(y-212)))<=39]
            if candidates:
                points.append((y,min(candidates,key=lambda x: abs(x-(378+1.8*(y-212))))))
    if len(points)<3:
        return None
    slopes=[(b-a)/(j-i) for (i,a),(j,b) in combinations(points,2) if j-i>=20]
    if not slopes:
        return None
    m=median(slopes)
    if not 1.0<=m<=2.55:
        return None
    x=median([v-m*(y-212) for y,v in points])
    support=[y for y,v in points if abs(v-x-m*(y-212))<=5]
    if len(support)<3 or max(support)-min(support)<20:
        return None
    return x,m,min(support),max(support)


def measure(box, line):
    x,y,r,b,_=box
    if not line or b<line[2]-12 or b>line[3]+12:
        return None,None
    edge=line[0]+line[1]*(b-212)
    return round(edge,2),round(((x+r)*.5-edge)/(r-x),4)


def usable(box):
    x,y,r,b,p=box
    return (p>=.5 and 40<=r-x<=205 and b-y>=26 and 185<=b<=275
            and r<639 and x+r>600 and .75<=(r-x)/(b-y)<=2.45)


def cost(a,b):
    x,y,r,v=a
    X,Y,R,V,_=b
    scale=(R-X)/(r-x)
    if not .66<=scale<=1.45:
        return 1e6
    return hypot((x+r-X-R)*.5/(r-x), (v-V)/(v-y))+abs(scale-1)*.6


def lamp(box,lights):
    """Left part of the visible vehicle. A colour blob alone is not a turn signal."""
    l,t,r,b=box
    w,h=r-l,b-t
    valid=[]
    for x,y,area,bw,bh in lights:
        u,v=(x-l)/w,(y-t)/h
        # Night glare can exceed the housing, but a bloom covering most of
        # the vehicle cannot be localized to one lamp.
        if not (.12<=v<=.64 and max(5,.001*w*h)<=area<=.09*w*h
                and 2<=bh<=.5*h and 3<=bw<=.48*w):
            continue
        if .04<u<.98:
            valid.append((u,v,area))
    if any(u>.62 for u,v,a in valid):
        return None
    return max((p for p in valid if p[0]<.56),key=lambda p:p[2],default=None)


@dataclass
class Track:
    samples: list=field(default_factory=list)
    flashes: list=field(default_factory=list)
    last_flash: tuple=None
    last_frame: float=None
    dark: int=0
    armed: bool=False
    streak: int=0
    previous: tuple=None
    eligible: bool=False
    watch: float=None
    decision: float=None
    approach: float=None
    double: float=None
    nearer: int=0
    context: str=None
    motion: float=None
    motion_context: str=None

    def update(self,t,box,line,boxes):
        x,y,r,b,p=box
        edge,gap=measure(box,line)
        self.samples.append([t,x,y,r,b,edge,gap])
        # A sustained lower, wider box in front is only an image-space depth hint.
        lead=any(score>=.6 and 243<=(left+right)/2<=336 and right-left>1.1*(r-x)
                 and bottom>b+10 and (left+right)/2<x
                 for left,top,right,bottom,score in boxes)
        self.nearer=self.nearer+1 if lead else 0

    def position(self,t):
        row=self.samples[-1]
        dx=dy=0
        if len(self.samples)>1:
            last=self.samples[-2]
            dt=row[0]-last[0]
            dx=(row[1]+row[3]-last[1]-last[3])*.5*(t-row[0])/dt
            dy=(row[4]-last[4])*(t-row[0])/dt
        return row[1]+dx,row[2]+dy,row[3]+dx,row[4]+dy

    def closing(self):
        if len(self.samples)<3:
            return False
        a,b,c=self.samples[-3:]
        if any(s[6] is None for s in (a,b,c)) or not -.15<c[6]<1.35 or a[6]<=.25:
            return False
        if c[0]-a[0]>1.18 or max(abs(a[5]-b[5]),abs(c[5]-b[5]))>15:
            return False
        # Strong perspective changes and turning cameras can mimic a lateral shift.
        w=c[3]-c[1]
        if not .80<w/(a[3]-a[1])<1.25:
            return False
        self.eligible=True
        dx=(a[1]+a[3]-c[1]-c[3])*.5/w
        return dx>.10 and a[6]-c[6]>.10 and b[6]-c[6]>.015 and a[6]-b[6]>-.035

    def frame(self,t,lights):
        if self.last_frame is not None and t-self.last_frame>.14:
            self.dark=self.streak=0
            self.armed=False
            self.last_flash=None
            self.double=None
        self.last_frame=t
        lit=lamp(self.position(t),lights)
        if lit is None:
            self.dark+=1
            self.streak=0
            if self.dark>=3:
                self.armed=True
        else:
            if self.armed:
                if self.streak and abs(lit[0]-self.previous[0])<.15 and abs(lit[1]-self.previous[1])<.15:
                    self.streak+=1
                else:
                    self.streak=1
                if self.streak==2:
                    self.armed=False
                    self.flashes.append(t)
                    self.double=None
                    if self.last_flash:
                        ts,u,v=self.last_flash
                        if .45<=t-ts<=1.25 and abs(u-lit[0])<.2 and abs(v-lit[1])<.17:
                            self.double=t
                    self.last_flash=t,lit[0],lit[1]
            self.dark=0
        self.previous=lit
        inward=self.closing()
        if inward:
            context='lead' if self.nearer>=2 else 'unknown'
            if self.approach is None:
                self.approach=t
            if (self.motion is None and self.samples[-1][-1]<=.45 and
                    max(s[-1] for s in self.samples[-3:])>.50):
                self.motion=t
                self.motion_context=context
            if self.last_flash and t-self.last_flash[0]<=.85:
                if self.watch is None:
                    self.watch=t
                if self.double is not None and t-self.double<=.7 and self.decision is None:
                    self.decision=t
                    self.context=context


def link(active,boxes,t,line):
    """Only accept unambiguous, mutual matches. Retire the rest immediately."""
    candidates=[b for b in boxes if usable(b)]
    choices=[(cost(tr.samples[-1][1:5],box),i,j)
             for i,tr in enumerate(active) if 0<t-tr.samples[-1][0]<=.62
             for j,box in enumerate(candidates)]
    out=[]
    for j,box in enumerate(candidates):
        d,i,_=min((v for v in choices if v[2]==j),default=(1e6,-1,j))
        match=d<.6 and all(dd>d+.1 for dd,ii,jj in choices
                           if (i==ii or j==jj) and (ii,jj)!=(i,j))
        tr=active[i] if match else Track()
        tr.update(t,box,line,boxes)
        out.append(tr)
    return out


def run(rows,stream):
    it=iter(regular_rows(rows))
    pending=next(it,None)
    tracks=[]
    active=[]
    for t,light in stream:
        while pending and pending[0]<=t:
            stamp,boxes,lines=pending
            active=link(active,boxes,stamp,right_boundary(lines))
            tracks.extend(tr for tr in active if len(tr.samples)==1)
            pending=next(it,None)
        for tr in active:
            if t-tr.samples[-1][0]<=MAX_AGE:
                tr.frame(t,light)
    return tracks


def clip(tr, duration, control=False):
    # The review interval can include later frames. Neither trigger uses these.
    at=tr.approach if control else min(v for v in (tr.motion,tr.decision) if v is not None)
    start,end=max(0,at-4),min(duration,at+6)
    joint=tr.decision is not None and tr.decision<=at
    return dict(time=at,start=start,end=end,kind='control' if control else 'joint' if joint else 'motion',
                context=tr.context if joint else tr.motion_context,
                watch=tr.watch if tr.watch is not None and start<=tr.watch<=end else None,
                flashes=[v for v in tr.flashes if start<=v<end],
                samples=[s for s in tr.samples if start<=s[0]<=end])


def summarize(tracks,duration):
    events=[]
    controls=[]
    for tr in tracks:
        if tr.motion is not None or tr.decision is not None:
            events.append(clip(tr,duration))
        elif tr.approach is not None:
            controls.append(clip(tr,duration,True))
    events.sort(key=lambda e:e['time'])
    # Select a long, well-covered non-trigger for inspection, never label it as a true negative.
    control=max(controls,key=lambda e:sum(s[6] is not None and abs(s[0]-e['time'])<4
                                        for s in e['samples']),default=None)
    return dict(tracks=len(tracks),eligible=sum(t.eligible for t in tracks),
                first=sum(t.watch is not None for t in tracks),
                approaches=sum(t.approach is not None for t in tracks),
                events=events,control=control)


def attach_notes(report):
    # Deliberately read *after* inference. Never feed labels, GPS, or selected windows to run().
    path=ROOT/'private'/'merge-notes'/(report['session']+'.json')
    if not path.is_file():
        return
    info=json.loads(path.read_text(encoding='utf-8-sig'))
    if info.get('sourceFrames')!=report['frames'] or info.get('session')!=report['session']:
        return
    for event in [*report['events'],report['control']]:
        if not event:
            continue
        item=next((n for n in info['items'] if n['time']==event['time']),None)
        if item:
            event['note']=str(item['note'])
            ref=item.get('reference')
            if isinstance(ref,(int,float)) and event['start']<=ref<=event['end']:
                event['reference']=ref


def review(cache):
    name=cache.parent.name
    folder=SESSIONS/name
    data=json.loads(cache.read_text(encoding='utf8'))
    if key(folder,[])!=data['key']:
        raise ValueError(f'{name} 原片或模型已变化，请先刷新 Daily')
    video=folder/'camera.mp4'
    stream=extract(video,data,DEST/(name+'.json'))
    tracks=run(data['rows'],stream)
    report=summarize(tracks,data['duration'])
    try:
        src=quote(Path(os.path.relpath(video,DEST)).as_posix())
    except ValueError:
        src=video.as_uri()
    report.update(session=name,duration=data['duration'],frames=len(stream),video=src)
    attach_notes(report)
    print(name,'观察条件满足',report['eligible'],'次，入选',len(report['events']),'段',flush=True)
    return report


def main():
    parser=argparse.ArgumentParser(description='基于已有 Daily 结果，离线观察右前方并入线索')
    parser.add_argument('--since',default='20261229')
    parser.add_argument('--open',action='store_true')
    parser.add_argument('--interaction',action='store_true',help='补齐局部原帧，生成多车交互预测对照')
    view=parser.add_mutually_exclusive_group()
    view.add_argument('--shadow',action='store_true',help='生成多车交互并优先打开实录影子驾驶')
    view.add_argument('--follow',action='store_true',help='逐帧复核右车靠近后何时恢复跟车')
    args=parser.parse_args()
    if not re.fullmatch('[0-9]{8}',args.since):
        parser.error('日期格式应为 YYYYMMDD')
    DEST.mkdir(exist_ok=True,parents=True)
    trips=[]
    for p in sorted(OUTPUT.glob('*/analysis.json')):
        if (re.fullmatch('[0-9]{8}_[0-9]{6}',p.parent.name) and p.parent.name[:8]>=args.since
                and (SESSIONS/p.parent.name/'camera.mp4').is_file()):
            trips.append(review(p))
    if not trips:
        raise SystemExit('找不到已完成且保留原片的 Daily 记录。')
    lab=None
    issue=None
    if args.interaction or args.shadow or args.follow:
        try:
            from interaction_report import publish
            lab=publish(trips,follow=args.follow)
        except (RuntimeError,ValueError,ImportError,OSError) as exc:
            issue=exc
    raw=json.dumps(dict(trips=trips,interaction=bool(lab)),separators=(',',':'),ensure_ascii=False,allow_nan=False)
    html=(ROOT/'merge_watch.html').read_text(encoding='utf8')
    if html.count('/*REPORT*/null')!=1:
        raise ValueError('模板缺少数据入口')
    page=DEST/'index.html'
    atomic(DEST/'summary.json',raw)
    atomic(page,html.replace('/*REPORT*/null',raw.replace('<','\\u003c')))
    print('并线观察报告',page)
    if args.open:
        webbrowser.open((lab or page).as_uri()+('#shadow' if lab and args.shadow else ''))
    if issue:
        raise SystemExit(f'基础并线观察已保留。多车交互未完成，原因是 {issue}')


if __name__=='__main__':
    main()
