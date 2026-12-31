"""Play the generated local follow-up report without network access."""
from pathlib import Path
import sys
import time

from playwright.sync_api import sync_playwright


def verify(path):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        page = browser.new_page(offline=True, viewport=dict(width=1420, height=900))
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(5000)
        page.goto(path.resolve().as_uri())
        if page.locator('#empty').is_visible():
            assert not errors, errors
            browser.close()
            return

        def aligned():
            end = time.monotonic()+5
            while not page.evaluate("""!playing && shown===wanted && wanted===at(index).time &&
                     !$('play').disabled && $('msg').hidden && source===video.currentSrc &&
                     !video.seeking && Math.abs(video.currentTime-wanted)<.003"""):
                if time.monotonic()>end:
                    raise AssertionError([errors, page.evaluate(
                        "[index, wanted, shown, video.currentTime, $('msg').textContent]")])
                page.wait_for_timeout(30)

        n = dropped = 0
        for group in ('picked','all'):
            page.locator('#'+group).click()
            for case in page.locator('#cases button').all():
                case.click()
                aligned()
                n += 1
                assert page.evaluate("!fault && !reveal && index===(item.markers.entry??0)")
                for marker in page.locator('#marks button:enabled').all():
                    marker.click()
                    aligned()
                    assert page.evaluate("i=>index===i", int(marker.get_attribute('data-index')))
                page.locator('#gpsToggle').click()
                assert page.evaluate("reveal && $('gpsGraph').querySelectorAll('circle').length===item.gps.length")
                if page.locator('#faultToggle').is_visible():
                    dropped += 1
                    page.locator('#faultToggle').click()
                    aligned()
                    assert page.evaluate("""fault && index===item.markers.release-1 &&
                        item.dropout.states[index]==='unknown' && item.dropout.proof[index]===0 &&
                        item.dropout.memory.states[index]==='unknown' && item.dropout.memory.proof[index]===0 &&
                        $('perturbed').querySelectorAll('i').length>1 &&
                        $('remembered').querySelectorAll('i').length>1 &&
                        $('faultText').textContent.includes('短时记忆')""")
                    if page.locator('#jumpLater').is_enabled():
                        page.locator('#jumpLater').click()
                        aligned()
                        assert page.evaluate("index===item.dropout.release && index>item.markers.release")
                    if page.locator('#jumpMemory').is_enabled():
                        page.locator('#jumpMemory').click()
                        aligned()
                        assert page.evaluate("""index===item.dropout.memory.release &&
                            item.dropout.memory.states[index]==='follow' &&
                            $('faultText').textContent.includes((at(index).time-at(item.markers.release).time).toFixed(2))""")
                    if page.locator('#jumpDiscard').is_visible():
                        page.locator('#jumpDiscard').click()
                        aligned()
                        assert page.evaluate("""index===item.dropout.memory.discarded &&
                            item.dropout.memory.states[index]===item.dropout.states[index]""")
                    page.set_viewport_size(dict(width=390,height=815))
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                    page.set_viewport_size(dict(width=1420,height=900))
                    page.locator('#faultToggle').click()
                    assert page.locator('#remembered').is_hidden()
                page.locator('#seek').press('Home')
                aligned()
                assert page.evaluate("index===0")
                page.keyboard.press('ArrowRight')
                aligned()
                assert page.evaluate("index===Math.min(1,length()-1)")
        for width in (1400,995,390):
            page.set_viewport_size(dict(width=width,height=815))
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.set_viewport_size(dict(width=1400,height=900))
        if page.evaluate("length()>25"):
            start = page.evaluate('index')
            page.locator('#rate').click()
            page.locator('#play').click()
            page.wait_for_timeout(800)
            assert page.evaluate('n=>playing && index>n && shown===wanted && video.playbackRate===.5', start)
            page.locator('#play').click()
            aligned()
            page.locator('#seek').press('End')
            aligned()
            assert page.evaluate('index===length()-1')
        page.locator('nav a').first.click()
        assert page.locator('#switchShadow[aria-pressed=true]').is_visible()
        page.locator('a[href="follow.html"]').click()
        aligned()
        assert not errors,errors
        browser.close()
        print('Follow UI passed, case selections',n,'dropout comparisons',dropped)


if __name__=='__main__':
    verify(Path(sys.argv[1]))
