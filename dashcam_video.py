"""Produce a local, muted diagnostic film from the 5 Hz cached study."""
from functools import lru_cache
import subprocess
import cv2
from PIL import Image,ImageDraw, ImageFont
from dashcam_study import OUT, PRIVATE, json, np, HZ
from dashcam_review import check

CAPTIONS={
    'A':('日间雨滴与湿路','近处车辆轮廓清晰，中央裁剪会舍弃两侧交通参与者。'),
    'B':('暗处的白色前车','第 2、3、4 秒，整幅输入没有返回车框，裁剪后找到了白车。'),
    'C':('路灯眩光与反射','车灯可能被拆成多个候选框。两种输入都只匹配了 5 个核对点中的 3 个。'),
    'D':('密集车流与尾灯','一辆车可能有多个类别候选框。有框的画面比例不能代表准确率。')
}
DARK='#09111B'
WHITE='#EFF6FF'
GRAY='#A0B4C9'
GREEN='#5CF1D2'
ORANGE='#F5BD74'
PURPLE='#B79CFF'
GRID='#314258'
BLUE='#7DABFF'
W,H=1600,900
PANE_W=746
PANE_H=420
Y0=197


@lru_cache(None)
def font(n,weight):
    path={'mono':'consolab.ttf','bold':'msyhbd.ttc','normal':'msyh.ttc'}[weight]
    return ImageFont.truetype('C:/Windows/Fonts/'+path,n)


def txt(g,x,y,text,size=20,color=WHITE,face='normal',anchor='lm'):
    g.text((x,y),str(text),font=font(size,face),fill=color,anchor=anchor)


def thumbnail(p,clip):
    frame=cv2.imread(str(p))
    if frame is None:
        raise ValueError('Missing cached frame '+p.name)
    # Display only. Measurements were made on unblurred pixels.
    frame[306:]=[25,17,9]
    frame[:42]=[25,17,9]
    frame[:110,:310]=cv2.GaussianBlur(frame[:110,:310],(31,31),11)
    sigma=2.1 if clip in 'AD' else 1.2
    frame=cv2.GaussianBlur(frame,(15,15),sigma)
    if clip in 'AD':
        frame[215:295]=cv2.GaussianBlur(frame[215:295],(23,23),3.7)
    return Image.fromarray(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))


def box(g,x,rect,field,color,width=2):
    x0,y0,r,d=rect
    if field=='crop':
        x0,y0,r,d=(x0-.25)*2,(y0-.30)*2,(r-.25)*2,(d-.30)*2
    g.rectangle([x+x0*PANE_W,Y0+y0*PANE_H,x+r*PANE_W,Y0+d*PANE_H],outline=color,width=width)


def render(clip,anchors,n):
    tag=clip['id']
    row=clip['rows'][n]
    title,note=CAPTIONS[tag]
    im=Image.new('RGB',(W,H),DARK)
    g=ImageDraw.Draw(im)
    txt(g,46,44,'ROADLAB   /   WET WEATHER     +     '+tag+'    0'+str(1+ord(tag)-65)+' / 04',22,GREEN,'mono')
    txt(g,46,97,title,40,WHITE,'bold')
    txt(g,1553,45,'4K  HEVC     /     YOLOX     /     5 Hz',22,GRAY,'mono','rm')
    txt(g,1553,98,'%05.2f s'%row['t'],37,WHITE,'mono','rm')
    frame=thumbnail(PRIVATE/'frames'/f'{tag}-{n:03d}.jpg',tag)
    full=frame.resize((PANE_W,PANE_H),Image.Resampling.BILINEAR)
    roi=frame.crop((160,108,480,288)).resize((PANE_W,PANE_H),Image.Resampling.BILINEAR)
    im.paste(full,(44,Y0))
    im.paste(roi,(810,Y0))
    for key,x,name,c in [('full',44,'整幅缩放',GREEN),('crop',810,'原片中央裁剪',ORANGE)]:
        txt(g,x,161,name,25,c,'bold')
        txt(g,x+PANE_W,161,'640 × 360   /   '+('有车框' if row[key] else '无车框'),20,c if row[key] else GRAY,'normal','rm')
        if key=='full':
            for poly in row['lanes']:
                g.line([(x+p[0]*PANE_W,Y0+p[1]*PANE_H) for p in poly],fill=PURPLE,width=2)
            box(g,x,(.25,.30,.75,.80),key,'#DFDFDF',1)
        for d in row[key]:
            box(g,x,d['box'],key,c)
        g.rectangle([x,Y0,x+PANE_W,Y0+PANE_H],outline=GRID,width=1)
        for i,s in enumerate(clip['rows']):
            px=x+i*7.46
            g.rectangle([px,639,px+5,657],fill=c if s[key] else GRID)
        cursor=x+(n+.5)*7.46
        g.line([cursor,631,cursor,665],fill=WHITE,width=3)
        txt(g,x,693,'20 秒有框帧    '+str(clip[key]['nonempty'])+' / 100',21,WHITE,'bold')
        txt(g,x+PANE_W,693,'前车核对    '+str(anchors['summary'][tag][key])+' / 5',21,c,'bold','rm')
    g.line([45,734,1555,734],fill=GRID,width=1)
    txt(g,45,776,note,24,WHITE,'bold')
    txt(g,45,837,'紫线为 YOLOP 候选。白框标出裁剪区。两图均经模糊处理，检测使用原始视频。',20,GRAY)
    txt(g,1555,837,'离线观测  /  无车身信号',20,GRAY,'normal','rm')
    return im


def main():
    report=json.loads((OUT/'report.json').read_bytes())
    assert report['hz']==HZ and report['secondsPerClip']==20
    anchors=check(report)
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-s',f'{W}x{H}',
         '-pix_fmt','rgb24','-r',str(HZ),'-i','-','-an','-vf','fps=25,format=yuv420p',
         '-c:v','libx264','-threads','4','-crf','17','-movflags','+faststart',str(OUT/'conditions.mp4')]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
        for clip in report['clips']:
            for n in range(30):
                frame=render(clip,anchors,n)
                if n==10:
                    frame.save(OUT/('scene-'+clip['id']+'.jpg'),quality=95)
                proc.stdin.write(frame.tobytes())
        proc.stdin.close()
    if proc.returncode:
        raise RuntimeError('Video encoder failed')


if __name__=='__main__':
    main()
