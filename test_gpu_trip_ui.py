"""Run against an existing local report. No network, no recording or screen capture."""
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright


def verify(report):
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        page=browser.new_page(viewport=dict(width=1440,height=950),offline=True)
        page.set_default_timeout(9000)
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
        page.goto(report.resolve().as_uri(),wait_until='domcontentloaded')

        def until(predicate):
            deadline=time.monotonic()+8
            while not page.evaluate(predicate):
                if time.monotonic()>deadline:
                    raise AssertionError('Timeout while waiting for '+predicate)
                page.wait_for_timeout(40)

        def check():
            try:
                until("""ready && wanted>=0 && shown===wanted &&
                    !v.seeking && !decoder.seeking && $('message').hidden && $('error').hidden""")
            except Exception:
                print(errors[:2])
                print(page.evaluate("""[ready,wanted,shown,decoder.readyState,v.readyState,
                        decoder.currentTime,rows[wanted]?.[0],$('message').textContent]"""))
                raise
            return page.evaluate('shown')

        first=check()
        page.locator('#next').click()
        assert check()==first+1
        page.locator('#prev').click()
        assert check()==first
        buttons=page.locator('#events button')
        for i in range(buttons.count()):
            buttons.nth(i).click()
            check()
            assert page.evaluate('Math.abs(v.currentTime-active.peak)<.01')
            for bar in ['#cues','#stops']:
                anchors=page.locator(bar+' button')
                for j in range(anchors.count()):
                    target=anchors.nth(j).evaluate('b=>b.at')
                    anchors.nth(j).click()
                    check()
                    assert page.evaluate('t=>Math.abs(v.currentTime-t)<.01',target)
                    if page.locator('#return').is_visible():
                        page.locator('#return').click()
                        check()
            if page.evaluate('!!active.native'):
                assert page.evaluate("""rows.filter(([t])=>active.start<=t&&t<active.end)
                    .every(([t],i,part)=>!i||t>part[i-1][0])""")
                assert page.locator('#sampling').inner_text().endswith('逐帧复核')
            if page.evaluate('!!active.trace'):
                assert page.locator('#local').is_visible()
                page.locator('#strip').click()
                check()
                assert page.evaluate("!$('hair').hidden && Math.abs(v.currentTime-(active.trace.imu[0][0]+active.trace.imu.at(-1)[0])/2)<.2")
            else:
                assert not page.locator('#local').is_visible()
            buttons.nth(i).click()
            check()
        page.locator('#replay').click()
        until('!v.paused && v.currentTime>active.start+.6')
        page.locator('#play').click()
        check()
        page.locator('#plot').click(position=dict(x=420,y=40))
        check()
        assert page.evaluate('active===whole')
        for selector in ['#boxes','#lanes']:
            page.locator(selector).uncheck()
            check()
        assert not errors,errors
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.set_viewport_size(dict(width=390,height=844))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        print(f'Checked {buttons.count()-1} windows, cue/stop links, frames, playback, timeline and layout')
        browser.close()


if __name__=='__main__':
    verify(Path(sys.argv[1]))
