"""Record a repeatable 0.8 lab walkthrough. Requires a running local server."""
import subprocess
from playwright.sync_api import sync_playwright
from server import URL,ROOT

def main():
    with sync_playwright() as p:
        b=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=b.new_page(viewport={'width':1440,'height':1180})
        page.set_default_timeout(20000)
        page.goto(URL+'/lens.html')
        page.wait_for_selector('#stitch[data-render]')
        out=ROOT/'build/roadlab-optics.mp4'
        proc=subprocess.Popen(['ffmpeg','-y','-v','error','-f','image2pipe','-framerate','10','-i','-','-vf','scale=1440:1180','-c:v','libx264','-pix_fmt','yuv420p','-crf','16','-movflags','+faststart',str(out)],stdin=subprocess.PIPE)
        def record(n=1):
            page.wait_for_selector('#infer:enabled')
            assert page.is_hidden('#error'),page.inner_text('#error')
            raw=page.screenshot(type='jpeg',quality=96)
            for _ in range(n):proc.stdin.write(raw)
        def set_value(key,v):
            page.locator('#'+key).evaluate('(e,v)=>{e.value=v;e.dispatchEvent(new Event("input"))}',v)
            page.wait_for_selector('#infer:enabled')
        def infer():
            page.click('#infer')
            page.wait_for_selector('#results:text("车辆框")')
        try:
            record(14)
            page.click('#source');record(11);page.click('#source')
            page.click('#calib')
            for yaw in range(1,11):
                set_value('yaw',yaw/2);record()
            record(16)
            page.click('#solve')
            page.wait_for_selector('#fit:text("残差")')
            record(24)
            page.click('#reset')
            page.select_option('#scene','traffic')
            page.wait_for_selector('#infer:enabled')
            infer();record(20)
            page.click('#calib');set_value('pitch',21);infer();record(25)
            page.click('#sync');infer();record(12)
            page.click('#actual')
            for v in ('180','190','200'):
                page.select_option('#fov',v);page.click('#sync');record(8)
            page.click('#source')
            for i in range(0,25):
                set_value('frame',i);record(2)
            page.click('#source');record(10)
        finally:
            proc.stdin.close()
            assert proc.wait()==0
            b.close()

if __name__=='__main__':main()
