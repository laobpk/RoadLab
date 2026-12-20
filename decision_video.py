"""Render two actual planner runs with synchronized local traffic diagrams."""
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw,ImageFont
from decision_cases import cases
from studio import preview,centre
from server import ROOT,URL
import base64,io,subprocess

mint='#63ebc0';grey='#a8bcd1';gold='#ffca72'
colors=['#fc8b3c','#468aff','#f05b68','#eddfb6']
titles={'cruise':'巡航','pass':'向左超车','hold':'保持借道','follow':'跟车','return':'返回原道','stop':'接近施工区','bypass':'施工绕行'}
fonts={n:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n) for n in (15,17,18,20,24,27,30)}
def diagram(g,x,w,row):
    def pos(dx,z):return (x+175+(z-row[1])*5.65,661+dx*8.5)
    def box(point,width,height,color):
        a,b=point
        g.rounded_rectangle((a-width/2,b-height/2,a+width/2,b+height/2),4,fill=color)
    g.rounded_rectangle((x,614,x+640,708),7,fill='#243646')
    for y in [646,676]:
        for i in range(10,625,25):g.line((x+i,y,x+i+13,y),fill='#658194',width=2)
    if w['work']:
        a,b=pos(3.6,w['work'])
        if a<x+632 and a+254>x+8:
            for i in range(0,254,14):
                if x+8<a+i<x+632:box((a+i,b),10,20,'#ec8e51')
    for i,(cx,z,*_) in enumerate(row[9]):
        pt=pos(cx-centre(z,w),z)
        if x+12<=pt[0]<=x+628:box(pt,24,14,colors[i])
    box(pos(row[0]-centre(row[1],w),row[1]),26,15,mint)

def main():
    scenarios=cases()
    runs=[preview(scenarios[i]) for i in (1,2)]
    dest=ROOT/'build'/'roadlab-decisions.mp4'
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=browser.new_page()
        page.goto(URL+'/studio.css')
        page.evaluate("""async ()=>{
          const {makeScene}=await import('/scene.js');
          const list=Array.from({length:2},()=>{
            const c=document.createElement('canvas');
            c.style='position:fixed;left:-900px;width:640px;height:360px';
            document.body.appendChild(c);
            const draw=makeScene(c);
            return f=>{draw(f,0,true);return c.toDataURL('image/jpeg',.96).split(',')[1]}
          });
          window.capture=poses=>poses.map((f,i)=>list[i](f));
        }""")
        proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-s','1440x840','-framerate','25','-i','-','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(dest)],stdin=subprocess.PIPE)
        try:
            for j in range(501):
                im=Image.new('RGB',(1440,840),'#0a1018');g=ImageDraw.Draw(im)
                def text(x,y,v,n=18,c='#edf6ff'):g.text((x,y),v,font=fonts[n],fill=c)
                text(44,22,'ROADLAB    /    0.6       +       PLANNING',18,mint)
                text(44,53,'同一套决策逻辑，两个驾驶场景',30)
                text(1010,30,'仿真地图与周边车流    /    10 Hz 决策',18,grey)
                text(1010,64,f'仿真时间   {j/25:05.2f} s      /    20.00 s',20)
                poses=[]
                for d in runs:
                    x,s,v,yaw,a,k,_,_,_,cars=d['frames'][j]
                    traffic=[dict(x=q[0],s=q[1],yaw=q[2],brake=q[3]) for q in cars]
                    w=d['world']
                    poses.append(dict(x=x,s=s,yaw=yaw,accel=a,curvature=k,tx=0,ts=0,tyaw=0,traffic=traffic,world=w,bend=w['bend'],dashed=w['dashed'],time=j/25,plan=d['decisions'][j]))
                images=page.evaluate('poses=>capture(poses)',poses)
                for k,d in enumerate(runs):
                    left=42+692*k;x=left+19
                    g.rounded_rectangle((left,113,left+664,757),15,fill='#141f2c')
                    f=d['frames'][j];plan=d['decisions'][j]
                    text(x,127,['01    后车逼近，等待超车空隙','02    右道施工，提前绕行'][k],20)
                    text(x+501,127,f'{f[2]*3.6:.1f} km/h',20,mint)
                    im.paste(Image.open(io.BytesIO(base64.b64decode(images[k]))),(left+12,171))
                    text(x,546,titles[plan['mode']],24,mint)
                    text(x+175,550,plan['reason'],18)
                    text(x+499,550,f'{f[4]:+.2f} m/s²',18,gold)
                    text(x,584,'周边车辆    /    向右行驶  →',15,grey)
                    text(x+484,584,f'纵向   {f[1]:.1f} m',15,grey)
                    diagram(g,left+12,d['world'],f)
                    text(x,720,'评估'+['左道','中道','右道'][plan['target']+1],17)
                    for n,key in enumerate(['front','rear']):
                        gap=plan[key]
                        text(x+179+n*219,720,['前方  ','后方  '][n]+('—' if gap is None else f'{gap:.1f} m'),17,grey)
                text(46,783,'绿色车块为自车，路面色带为当前规划路径。虚线表示车道分隔线。仅供离线仿真研究。',18,grey)
                g.rectangle((0,835,1439*j/500,839),fill=mint)
                if j==143:im.save(ROOT/'build'/'decisions-video.png')
                proc.stdin.write(im.tobytes())
        finally:
            proc.stdin.close()
            code=proc.wait()
            browser.close()
        if code:raise RuntimeError('ffmpeg failed')
if __name__=='__main__':main()
