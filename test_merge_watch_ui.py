"""Exercise merge_watch.html in offline Chrome using synthetic data and a blank local clip."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

import av
import numpy as np
from playwright.sync_api import sync_playwright


def fixture(root):
    with av.open(str(root/'blank.mp4'),'w') as output:
        stream=output.add_stream('libx264',rate=15)
        stream.width,stream.height=320,180
        for _ in range(90):
            frame=av.VideoFrame.from_ndarray(np.zeros((180,320,3),dtype=np.uint8),format='rgb24')
            output.mux(stream.encode(frame))
        output.mux(stream.encode())
    candidate=dict(time=2.5,watch=1.5,start=.2,end=5,flashes=[1,2.4],reference=3.75,
                   samples=[[i/2,0,0,10,10,10 if i!=5 else None,(7-i)/8 if i!=5 else None]
                            for i in range(1,10)],note='示例 <b>raw</b>')
    control=dict(candidate,time=3,flashes=[],samples=[],watch=None,reference=None)
    common=dict(duration=6,frames=90,tracks=10,first=2,eligible=5,video='blank.mp4')
    data=dict(trips=[dict(common,session='20260101_090000',events=[],control=control),
                     dict(common,session='20260101_170000',events=[candidate,candidate],control=control),
                     dict(common,session='20260102_090000',events=[])])
    template=Path(__file__).with_name('merge_watch.html').read_text(encoding='utf8')
    assert template.count('/*REPORT*/null')==1
    page=root/'index.html'
    page.write_text(template.replace('/*REPORT*/null',json.dumps(data)),encoding='utf8')
    return page.as_uri()


def verify():
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        url=fixture(Path(tmp))
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        page=browser.new_page(offline=True,viewport=dict(width=1440,height=900))
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url)
        def until(expr):
            deadline=time.monotonic()+5
            while not page.evaluate(expr):
                if time.monotonic()>deadline:
                    raise AssertionError((expr,errors))
                page.wait_for_timeout(30)
        until('v.readyState>=2 && !v.seeking && Math.abs(v.currentTime-2.5)<.01')
        assert page.locator('#events button').count()==3
        assert page.locator('#cues button').count()==5
        assert '<b>raw</b>' in page.locator('#note').inner_text()
        for b in page.locator('#cues button').all():
            b.click()
            until(f'!v.seeking && Math.abs(v.currentTime-{b.evaluate("b=>b.at")})<.01')
        page.locator('#plot').click()
        until('Math.abs(v.currentTime-2.6)<.2')
        page.locator('#replay').click()
        until('!v.paused && v.currentTime>.45 && v.currentTime<2')
        page.locator('#play').click()
        until('v.paused')
        page.locator('#events button').last.click()
        until('control && Math.abs(v.currentTime-3)<.01')
        page.locator('#trips button').last.click()
        assert page.locator('#empty').is_visible()
        page.locator('#trips button').first.click()
        until('v.readyState>=2 && !v.seeking && control && Math.abs(v.currentTime-3)<.01')
        for width in (1440,960,375):
            page.set_viewport_size(dict(width=width,height=900))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors
        browser.close()
        print('Merge observation offline UI passed.')


if __name__=='__main__':
    verify()
