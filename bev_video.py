"""Export the local four-camera replay in simulation time."""
import json,subprocess,sys
from playwright.sync_api import sync_playwright
from server import URL,ROOT
from surround import STORE
def render(key):
    with sync_playwright() as p:
        b=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        w=b.new_page(viewport=dict(width=1472,height=1096))
        w.goto(URL+'/bev.html#'+key)
        w.wait_for_selector('#plan b')
        w.screenshot(path=ROOT/'build/bev.png',full_page=True)
        proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','image2pipe','-framerate','5','-i','-',
            '-c:v','libx264','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',
            str(ROOT/'build/roadlab-bev.mp4')],stdin=subprocess.PIPE)
        try:
            for n in range(101):
                w.locator('#seek').evaluate('(e,i)=>{e.value=i;e.dispatchEvent(new Event("input"))}',n)
                w.wait_for_selector(f'#atlas[data-frame="{n}"]')
                proc.stdin.write(w.screenshot(type='jpeg',quality=96))
        finally:
            proc.stdin.close()
            assert proc.wait()==0
            b.close()
if __name__=='__main__':
    render(sys.argv[1] if len(sys.argv)>1 else next(p.parent.name for p in sorted(STORE.glob('*/run.json'),reverse=True)
            if any(c['s']<0 for c in json.loads(p.read_bytes())['world']['cars'])))
