"""Render two completed camera loops with different occlusion inputs side by side."""
import json, subprocess, math
from PIL import Image, ImageDraw, ImageFont
from vision import STORE, ROOT

def pair():
    choices={}
    for p in sorted(STORE.glob('*/run.json')):
        r=json.loads(p.read_bytes())
        if r['cfg']['scene']!='brake' or r['profile']!='five' or r['threshold']!=.35:continue
        if r['cfg']['times'][0][1]!=.2:continue
        choices.setdefault(r['blind'],(p.parent,r))
    left,right=choices[False],choices[True]
    assert left[1]['cfg']==right[1]['cfg'] and left[1]['modelSha256']==right[1]['modelSha256']
    return left,right

def main():
    a,b=pair()
    first=next(i for i,(u,v) in enumerate(zip(a[1]['frames'],b[1]['frames'])) if u[:6]!=v[:6])
    border='#273847';mint='#6aefc1';orange='#ffc066';muted='#9eb2c1'
    fonts={i:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',i) for i in (15,17,20,24,30)}
    frames={}
    def camera(folder,s):
        if s is None:return Image.new('RGB',(640,360),'#15212c')
        path=folder/s['image']
        if path not in frames:
            f=Image.open(path).convert('RGB')
            d=ImageDraw.Draw(f,'RGBA')
            arr=s['runs']
            for y,l,r in zip(arr[::3],arr[1::3],arr[2::3]):
                d.rectangle((l,y,r-1,y+2),fill=(28,255,211,164))
            for l,t,r,bt,score in s['boxes']:
                d.rectangle((l,t,r,bt),outline=orange,width=2)
                d.rectangle((l,t-22,l+88,t),fill='#101825')
                d.text((l+4,t-21),f'CAR  {score:.2f}',font=fonts[15],fill=orange)
            frames[path]=f
        return frames[path]
    output=ROOT/'build/rgb-comparison.mp4'
    proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-s','1440x900','-framerate','25','-i','-','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(output)],stdin=subprocess.PIPE)
    for j in range(300):
        tick=min(j*2,500)
        im=Image.new('RGB',(1440,900),'#0b1119')
        d=ImageDraw.Draw(im)
        def text(x,y,word,size=17,color='#eaf4fd'):
            d.text((x,y),word,font=fonts[size],fill=color)
        text(44,25,'ROADLAB     /     RGB    +    YOLOP',17,mint)
        text(44,54,'前车急减速  ·  同一控制器，两种相机输入',30)
        text(1034,33,'采样 5 Hz     /     延迟 200 ms',17,muted)
        text(1034,62,'仿真时间    %05.2f s'%(tick/50),24)
        for x,(folder,r),col,name in [(44,a,mint,'A     正常画面'),(736,b,orange,'B     2.5 至 6.5 秒遮挡镜头')]:
            i=min(tick,len(r['frames'])-1)
            f=r['frames'][i]
            obs=next((s for s in reversed(r['samples']) if s['b']<=i/50+1e-9),None)
            d.rounded_rectangle((x,116,x+660,681),12,fill='#131f2c',outline=border)
            text(x+16,130,name,20,col)
            text(x+466,134,'采样帧    '+('%.2f s'%obs['a'] if obs else '等待'),17,muted)
            im.paste(camera(folder,obs),(x+10,176))
            if obs is None or obs['masked']:text(x+230,332,'未收到相机观测' if not obs else '输入为全黑图像',24,muted)
            hit=obs and obs['hit']
            for dx,label,val in [(18,'速度  km/h',f'{f[2]*3.6:.1f}'),(164,'当前净距  m',f'{max(0,f[7]-f[1]-4.5):.2f}'),(314,'采样时估距  m',f"{hit['gap']:.2f}" if hit else '—'),(480,'请求加速度  m/s²',f'{f[-1]:+.1f}')]:
                text(x+dx,550,label,15,muted);text(x+dx,575,val,24)
            state='模拟碰撞，冻结终止帧' if f[14] else '等待首帧' if obs is None else '未取得有效测量，降级减速' if f[13]==2 else '使用视觉测量'
            if tick==500 and not f[14]:state='前 10 秒最小净距 %.2f m'%f[16]
            text(x+18,627,state,20,col)
        text(44,706,'自车速度  /  km/h',17)
        text(44,746,'轨迹开始分化',15,muted)
        text(44,772,f'{first/50:.2f} s',24,mint)
        x0=249
        for sec in range(11):
            x=x0+sec*111
            d.line((x,709,x,806),fill=border);text(x-4,812,f'{sec}s',15,muted)
        for (_,r),col in [(a,mint),(b,orange)]:
            pts=[(x0+111*i/50,805-1.02*f[2]*3.6) for i,f in enumerate(r['frames'][:tick+1])]
            if len(pts)>1:d.line(pts,fill=col,width=3)
            x,y=pts[-1];d.ellipse((x-4,y-4,x+4,y+4),fill=col)
        text(44,853,'模型仅接收合成图像。画面按结果交付时间显示，净距真值用于评测。实验结论不适用于实车。',17,muted)
        if j==178:im.save(ROOT/'build/rgb-comparison.png')
        proc.stdin.write(im.tobytes())
    proc.stdin.close()
    assert proc.wait()==0
    print(output,'first state divergence',first/50)
if __name__=='__main__': main()
