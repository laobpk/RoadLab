"""Export synchronized front detections and third-person replay for one completed S bend."""
import base64,io,json,math,subprocess
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
from engine import ROOT
from vision import STORE
from server import URL

def demo(joint=False):
    for p in sorted(STORE.glob('*/run.json')):
        d=json.loads(p.read_bytes())
        if d['cfg']['scene']!=('joint' if joint else 'bend'):continue
        if joint and (d['cfg']['event']!='merge' or d['cfg']['speed']!=15 or d['cfg']['times'][0][1]!=.2):continue
        if d['cfg'].get('bend')==10 and not d['cfg']['dashed'] and d['profile']=='five' and not d['blind']:
            return p.parent,d
    raise RuntimeError('Run python vision.py --scene bend first')

def overlay(root,s):
    if not s:return Image.new('RGB',(640,360),'#111b26')
    im=Image.open(root/s['image']).convert('RGB')
    g=ImageDraw.Draw(im,'RGBA')
    r=s['runs']
    for y,l,h in zip(r[::3],r[1::3],r[2::3]):g.rectangle([l,y,h-1,y+2],fill=(23,255,215,180))
    if s['fit']:
        a,b,c=s['fit']['coeff']
        def pts(x):
            return [(320+470*(a+z*b+z*z*c+x)/z,160+705/z) for i in range(160)
                    for z in [s['fit']['near']+i*(s['fit']['far']-s['fit']['near'])/159]]
        g.polygon(pts(-1.72)+pts(1.72)[::-1],fill=(60,175,255,48))
        g.line(pts(0),fill='#ffdc6d',width=3)
    for car in s.get('candidates',[]):
        l,t,r,b,_=s['boxes'][car['index']]
        lead=car==s['hit']
        color='#ffd779' if lead else '#c8d8e8'
        g.rectangle((l,t,r,b),outline=color,width=2)
        x,y=(l,t-19) if lead else (r-53,b+2)
        g.rectangle((x,y,x+52,y+17),fill='#111b26')
        g.text((x+3,y),('LEAD ' if lead else 'ID ')+str(car['track']),fill=color,font=ImageFont.truetype('C:/Windows/Fonts/consolab.ttf',13))
    return im

def main(joint=False,studio=None):
    if studio:
        joint=True
        folder=STORE/studio
        data=json.loads((folder/'run.json').read_bytes())
        assert data['cfg']['event']=='studio' and data['profile']=='five' and data['cfg']['times'][0][1]==.2
    else:folder,data=demo(joint)
    mint='#63edc0';grey='#9faece';gold='#ffcd7a'
    fonts={s:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',s) for s in (16,18,20,24,30)}
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=browser.new_page()
        page.goto(URL)
        page.evaluate("""async ()=>{
         const {makeScene}=await import('/scene.js');
         const c=document.createElement('canvas');
         c.style='width:640px;height:360px;position:fixed;left:-900px';
         document.body.appendChild(c);
         const draw=makeScene(c);
         window.capture=f=>{draw(f,0,false);return c.toDataURL('image/jpeg',.95).split(',')[1]};
        }""")
        dest=ROOT/'build'/('roadlab-studio.mp4' if studio else 'roadlab-joint.mp4' if joint else 'roadlab-bend.mp4')
        proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-s','1440x840','-framerate','25','-i','-','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(dest)],stdin=subprocess.PIPE)
        for j in range(525):
            i=min(1000,j*2)
            t=i/50
            row=dict(zip(data['fields'],data['frames'][i]))
            raw=page.evaluate('f=>capture(f)',dict(**row,bend=data['cfg']['bend'],dashed=data['cfg']['dashed'],traffic=data['path'][i].get('traffic'),world=data['cfg'].get('world'),time=t))
            obs=next((s for s in reversed(data['samples']) if s['b']<=t+1e-9),None)
            im=Image.new('RGB',(1440,840),'#0a1018');g=ImageDraw.Draw(im)
            def text(x,y,v,n=18,c='#edf6ff'):g.text((x,y),v,font=fonts[n],fill=c)
            text(46,25,'ROADLAB    /    '+('0.5    STUDIO' if studio else '0.4' if joint else '0.3')+'      +      YOLOP',18,mint)
            text(46,56,'山谷高速  ·  匝道分流与前车制动' if studio else '连续弯道  ·  跟车与切入目标切换' if joint else '连续弯道  ·  视觉转向实验',30)
            text(1000,33,'采样  5 Hz      /      模拟延迟  200 ms',18,grey)
            text(1000,66,f'仿真时间   {t:05.2f} s       /   20.00 s',20)
            for x,title,label,frame in [(44,'前视相机  /  识别叠图','等待首帧' if not obs else f"采样时刻  {obs['a']:.2f} s",overlay(folder,obs)),
                (736,'同一时刻  /  追车视角',f"{row['v']*3.6:.1f} km/h",Image.open(io.BytesIO(base64.b64decode(raw))))]:
                g.rounded_rectangle((x,122,x+660,555),13,fill='#15202e')
                text(x+18,137,title,20);text(x+474,139,label,18,mint)
                im.paste(frame,(x+10,180))
            state=data['path'][i]
            k=row['curvature']*1000
            turn='向右' if k>.1 else '向左' if k<-.1 else '直行'
            if joint:
                hit=obs and obs['hit']
                label=('无目标' if obs else '等待首帧') if not hit else f"#{hit['track']}   ·   {hit['gap']:.2f} m"
                extra=[(406,'中心偏差',f"{state['offset']:+.2f} m"),(700,'请求加速度',f"{row['desiredAccelMps2']:+.2f} m/s²"),(1045,'跟车目标  /  视觉净距',label)]
            else:
                extra=[(406,'中心偏差',f"{state['offset']:+.2f} m"),(700,'压线余量',f"{state['margin']:.2f} m"),(1045,'关闭视觉转向的对照组',f"{data['reference']['firstExit']:.2f} s 首次压线")]
            for x,key,value in [(48,'转向曲率',f'{turn}    {abs(k):.2f} / km'),*extra]:
                text(x,576,key,16,grey);text(x,603,value,24,gold if x==1045 else mint)
            text(48,674,'行驶轨迹',20)
            text(48,711,'横向放大',16,grey)
            def pt(j,v):return (220+1.13*j,706+(v-10)*4.5)
            for width,col in [(21,'#94aec5'),(17,'#1e3041')]:
                g.line([pt(n,h['centre']) for n,h in enumerate(data['path'])],fill=col,width=width)
            g.line([pt(n,r[0]) for n,r in enumerate(data['frames'][:i+1])],fill=mint,width=4)
            x,y=pt(i,row['x']);g.ellipse((x-7,y-7,x+7,y+7),fill=gold)
            text(48,788,'金框为当前跟车目标，灰框为其他候选。车辆编号来自视觉跟踪。仅供离线仿真。' if joint else '青色为模型分割，金线为拟合车道中心。转向由延迟交付的视觉测量与自车运动决定。仅供离线仿真。',18,grey)
            if i==(240 if joint else 380):im.save(ROOT/'build'/('studio-video.png' if studio else 'joint-video.png' if joint else 'bend-video.png'))
            proc.stdin.write(im.tobytes())
        proc.stdin.close()
        assert proc.wait()==0
        browser.close()
if __name__=='__main__':
    import sys
    main('--joint' in sys.argv,sys.argv[sys.argv.index('--studio')+1] if '--studio' in sys.argv else None)
