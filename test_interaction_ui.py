"""Check local timestamp alignment and controls. Pass an existing interaction report."""
from pathlib import Path
import sys
import time

from playwright.sync_api import sync_playwright


def verify(path):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        page=browser.new_page(offline=True,viewport=dict(width=1440,height=820))
        page.set_default_timeout(6000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(path.resolve().as_uri())
        def aligned():
            until=time.monotonic()+5
            while not page.evaluate("""wanted<0 ? !$('msg').hidden :
                    wanted===shown && $('msg').hidden && !video.seeking &&
                    video.currentSrc===source && Math.abs(video.currentTime-wanted)<.003"""):
                if time.monotonic()>until:
                    raise AssertionError([errors,page.evaluate("[wanted,shown,video.currentTime,$('msg').textContent]")])
                page.wait_for_timeout(35)
        if page.locator('#empty').is_visible():
            browser.close()
            return
        aligned()
        assert page.evaluate('scrollY===0')
        n=0
        for key in ('selected','first'):
            page.locator('#'+key).click()
            for b in page.locator('#cases button').all():
                b.click()
                aligned()
                assert page.evaluate('!revealed && wanted===current.time')
                for i,v in enumerate(['one','two']):
                    page.locator('#'+v).click()
                    assert page.evaluate('i=>h===i && !revealed',i)
                    page.locator('#show').click()
                    aligned()
                    assert page.evaluate("""revealed && (wanted<0||wanted===current.checks[step][h].time)""")
                    page.locator('#show').click()
                    aligned()
                n+=1
                if page.locator('#timeline').is_visible():
                    for tick in page.locator('#steps button').all():
                        tick.click()
                        aligned()
                        assert page.evaluate('!revealed && current.steps[step].time===wanted')
        page.locator('#selected').click()
        if page.locator('#timeline').is_visible():
            page.locator('#auto').click()
            page.wait_for_timeout(820)
            if page.evaluate('!!timer'):
                page.locator('#auto').click()
            aligned()
            assert page.evaluate('step>=1 && !timer')
        for width in (1440,980,390):
            page.set_viewport_size(dict(width=width,height=835))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors
        page.locator('header a').click()
        assert page.locator('#lab').is_visible()
        page.locator('#lab').click()
        aligned()
        browser.close()
        print('Interaction replay passed:',n,'case selections and both horizons')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
