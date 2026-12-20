"""Compare old and new constant-speed steering with identical clock and road."""
import subprocess,base64,io
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
from report_joint import selected
from server import ROOT,URL

def main():
    cases={}
    for _,run in selected():
        c=run['cfg']
        if c['bend']==-15 and c['speed']==15 and c['dashed'] and run['profile']=='fast' and not run['blind']:
            cases.setdefault(c.get('event','legacy'),run)
    a,b=cases['legacy'],cases['solo']
    assert a['cfg']['times']==b['cfg']['times'] and a['modelSha256']==b['modelSha256']
    fonts={n:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n) for n in [17,19,23,30]}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=browser.new_page()
        page.goto(URL)
        page.evaluate("""async ()=>{
         const {makeScene}=await import('/scene.js');
         const c=document.createElement('canvas');
         c.style='width:640px;height:360px;position:fixed;left:-900px';document.body.appendChild(c);
         const draw=makeScene(c);
         window.snap=f=>{draw(f,0,false);return c.toDataURL('image/jpeg',.95).split(',')[1]};
        }""")
        dest=ROOT/'build/lane-ab.mp4'
        p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-s','1440x816','-framerate','25','-i','-','-c:v','libx264','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',str(dest)],stdin=subprocess.PIPE)
        for j in range(225):
            i=min(400,2*j)
            im=Image.new('RGB',(1440,816),'#0b111a');g=ImageDraw.Draw(im)
            mint='#68edc3';gold='#ffbb74';grey='#a4b5c5'
            def label(x,y,words,size=17,col='#f0f4fc'):g.text((x,y),words,font=fonts[size],fill=col)
            label(44,24,'ROADLAB    /    A + B',17,mint)
            label(44,54,'原车道复测   ·   左起急弯与虚线',30)
            label(981,35,'Z Flip5 半秒档实测时序    /    54 km/h',19,grey)
            label(981,67,f'仿真时间   {i/50:.2f} s',19)
            for run,x,col,title in [(a,44,gold,'0.3    单帧配对'),(b,736,mint,'0.4    跨帧关联与转向更新')]:
                row=dict(zip(run['fields'],run['frames'][i]))
                raw=page.evaluate('f=>snap(f)',dict(**row,bend=-15,dashed=True))
                g.rounded_rectangle((x,116,x+660,603),12,fill='#151f2a')
                label(x+16,130,title,23,col)
                im.paste(Image.open(io.BytesIO(base64.b64decode(raw))),(x+10,178))
                offset=run['path'][i]['offset']
                label(x+15,552,f'偏离原车道中心   {offset:+.2f} m',19)
                label(x+447,552,'已越过标线' if run['path'][i]['margin']<=0 else '原车道内',19,col)
                pts=[(211+j*2.87,728-v['offset']*24) for j,v in enumerate(run['path'][:i+1])]
                if i:g.line(pts,fill=col,width=3)
                xx,yy=pts[-1];g.ellipse((xx-5,yy-5,xx+5,yy+5),fill=col)
            for v,word in [(3.6,'右邻车道中心'),(1.8,'右侧标线'),(0,'原车道中心')]:
                yy=728-v*24;label(46,yy-13,word,17,grey)
                for x in range(211,1360,14):g.line((x,yy,x+6,yy),fill='#577185')
            label(44,765,'同一虚拟道路与初始状态，前 8 秒同步回放。横向误差来自仿真评分。两版同时存在感知与控制差异。',17,grey)
            if i==250:im.save(ROOT/'build/lane-ab.png')
            p.stdin.write(im.tobytes())
        p.stdin.close()
        assert p.wait()==0
        browser.close()
if __name__=='__main__':main()
