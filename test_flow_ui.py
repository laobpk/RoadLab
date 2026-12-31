"""Open a local generated flow page, check real media and distance alignment offline."""
from pathlib import Path
import sys
import time

from playwright.sync_api import sync_playwright


def verify(path):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        page = browser.new_page(offline=True, viewport=dict(width=1400,height=920))
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(path.resolve().as_uri())

        def ready():
            deadline=time.monotonic()+5
            while not page.evaluate("!film.seeking && film.readyState>=2 && Math.abs(film.currentTime-rangeStart)<.02"):
                if time.monotonic()>deadline:
                    raise AssertionError([errors,page.evaluate("[trip.id,rangeStart,film.currentTime,film.readyState]")])
                page.wait_for_timeout(40)

        n=pairs=frames=0
        for name in page.evaluate('trips.map(t=>t.id)'):
            page.select_option('#trips',name)
            ready()
            assert page.evaluate('base===trip && trip.id')==name
            total=page.evaluate('base.picks.length')
            for i in range(total):
                if i:
                    page.click('#next')
                    ready()
                n+=1
                assert page.locator('#marks button').count()==page.evaluate('origin.count')
                page.locator('#marks button').first.click()
                try:
                    page.locator('#box').wait_for(state='visible')
                    if not i:
                        page.locator('#marks button').first.click()
                        page.locator('#box').wait_for(state='visible')
                except Exception as exc:
                    raise AssertionError([errors,page.evaluate(
                        "[trip.id,position,wanted,decodedTime,film.currentTime,film.seeking,film.readyState,$('hint').textContent]")]) from exc
                assert page.evaluate('Math.abs(decodedTime-wanted[0])<=.002')
                frames+=1
                if i==0:
                    page.click('#pass')
                    page.wait_for_timeout(280)
                    assert page.evaluate("!film.paused && $('box').hidden && limit>selected.t")
                    page.click('#again')
                    ready()
                if page.is_visible('#distance'):
                    if not pairs or not i:
                        page.click('#both')
                        page.click('#ahead')
                        page.click('#ahead')
                        page.click('#back')
                        for letter in ('A','B'):
                            page.locator('#wait'+letter).wait_for(state='hidden')
                            assert page.evaluate("id=>document.getElementById(id).readyState>=2",'frame'+letter)
                        page.click('#close')
                        page.wait_for_function("() => !document.getElementById('frameA').hasAttribute('src')",polling=50)
                        page.locator('#offset').press('Home')
                    page.locator('#offset').press('ArrowRight')
                    assert page.evaluate('offset>0 && Math.abs(film.currentTime-rangeStart-pair.profile[1][1])<.02')
                    page.locator('#comparison button').nth(1).click()
                    assert page.evaluate('trip!==base && Math.abs(film.currentTime-rangeStart-pair.profile[1][2])<.02')
                    page.click('#again')
                    ready()
                    page.locator('#comparison button').first.click()
                    assert page.evaluate('trip===base && Math.abs(film.currentTime-rangeStart-pair.profile[1][1])<.02')
                    pairs+=1
            page.select_option('#filter','2')
            page.locator('#graph').click(position=dict(x=32,y=40))
            assert page.evaluate('film.currentTime<.05')
            page.set_viewport_size(dict(width=390,height=850))
            assert page.evaluate('document.documentElement.scrollWidth<=390')
            page.set_viewport_size(dict(width=1400,height=920))
        if page.is_visible('#daily'):
            name=page.evaluate('trip.id')
            page.click('#daily')
            page.locator('header a[href*="flow.html"]').click()
            ready()
            assert page.evaluate('trip.id')==name
        assert not errors,errors
        browser.close()
        print('Flow UI passed:',n,'selections,',frames,'aligned frames,',pairs,'comparisons')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
