"""Exercise the two-lane evidence lab in an isolated Chrome context."""
import re

from playwright.sync_api import expect, sync_playwright

from drive_package import BUILD, OUTPUT
from server import URL


def check(browser, offline):
    page=browser.new_page(offline=offline,viewport=dict(width=1440,height=940))
    page.set_default_timeout(20000)
    errors=[]
    page.on('pageerror',lambda exc: errors.append(str(exc)))
    page.add_init_script("""Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
        localStorage.setItem('roadlab.03.model','2027')""")
    page.route('**/drive/wheel',lambda route: route.fulfill(json={'status':'unsupported','pads':[]}))
    panel=page.locator('#aheadLab')
    seek=panel.locator('#ahSeek')
    rows=panel.locator('#ahStats tr')
    rear=panel.locator('#ahRear')
    truth=panel.locator('#ahTruth')
    reason=panel.locator('#ahReason')
    click=page.click

    def select(kind):
        button=panel.locator(f'#ahKind button[data-kind="{kind}"]')
        button.click()
        expect(button).to_have_attribute('aria-pressed','true')

    def stamp(row,column):
        val=rows.nth(row).locator('td').nth(column).inner_text()
        return None if val=='—' else float(val.removesuffix(' s'))

    def capture(name):
        if offline:
            out=BUILD/'ahead'
            out.mkdir(exist_ok=True,parents=True)
            page.mouse.move(1,1)
            page.screenshot(path=out/(name+'.png'))

    try:
        page.goto((OUTPUT.as_uri() if offline else URL+'/drive.html')+'#ahead')
        page.wait_for_selector('#aheadLab[open]')
        assert '2025' in page.inner_text('#ahFoot')
        assert page.evaluate("localStorage.getItem('roadlab.03.model')")=='2027'
        expect(panel.locator('#ahKind button[data-kind="queue"]')).to_have_attribute('aria-pressed','true')
        expect(rear).to_be_checked()
        expect(truth).not_to_be_checked()
        expect(rows).to_have_count(4)
        initial=rows.all_inner_texts()
        assert all(initial) and len(set(initial))==4
        assert '共 0 次接触' in page.inner_text('#ahFoot')
        # Visible traffic in both lanes prompted earlier coasting. Without a
        # continuous forward view the simulator held its lane. A closing car
        # from behind delayed, but did not preclude, the pass.
        assert stamp(1,2)<2<stamp(2,2)
        assert stamp(1,5) is None and stamp(2,5) is None
        assert stamp(0,5)<stamp(3,5)
        assert page.is_disabled('#ahChange') and page.is_disabled('#ahBack')
        capture('ahead')
        page.select_option('#ahMotion','far')
        assert '恒定' in page.inner_text('#ahProfile')
        assert stamp(1,2)<1.5 and stamp(2,2) is None
        assert all(stamp(i,3) is None and stamp(i,5) is None for i in range(4))
        page.select_option('#ahMotion','brief')
        page.select_option('#ahGap','55')
        assert stamp(1,3)<3 and stamp(1,5) is None
        page.select_option('#ahGap','98')
        page.select_option('#ahMotion','sustained')
        assert rows.all_inner_texts()==initial
        click('#ahLift')
        assert abs(int(seek.input_value())/60-stamp(1,2))<.006
        click('#ahEarly')
        expect(seek).to_have_value('60')
        click('#ahNear')
        expect(seek).to_have_value('120')

        # Same instant after the disturbance begins, before the fast car clears.
        seek.fill('240')
        reasons={}
        for kind in ('open','queue','rear','masked'):
            select(kind)
            expect(seek).to_have_value('240')
            reasons[kind]=reason.inner_text().strip()
            assert reasons[kind] and rows.all_inner_texts()==initial
        assert len(set(reasons.values()))==4,reasons

        # Truth reveals unobserved cars in the graphic only.
        track=panel.locator('#ahTrack')
        readout=panel.locator('.ah-read')
        observed=readout.inner_text()
        masked=track.screenshot()
        truth.check()
        expect(seek).to_have_value('240')
        assert track.screenshot()!=masked
        assert readout.inner_text()==observed
        assert rows.all_inner_texts()==initial
        capture('masked')
        truth.uncheck()

        rows.nth(0).locator('button').click()
        assert reason.inner_text().strip()==reasons['open']
        rear.uncheck()
        assert reason.inner_text().strip()!=reasons['open']
        assert all(stamp(i,5) is None for i in range(4))
        assert page.is_disabled('#ahChange')
        rear.check()
        assert rows.all_inner_texts()==initial
        click('#ahChange')
        assert abs(int(seek.input_value())/60-stamp(0,5))<.006
        click('#ahBack')
        assert int(seek.input_value())/60>stamp(0,5)

        page.select_option('#ahWet','wet')
        assert rows.all_inner_texts()!=initial
        for gap in ('75','55'):
            page.select_option('#ahGap',gap)
            expect(rows).to_have_count(4)
            assert rows.all_inner_texts()!=initial
            assert '共 0 次接触' in page.inner_text('#ahFoot')
        page.select_option('#ahWet','dry')
        page.select_option('#ahGap','98')
        assert rows.all_inner_texts()==initial
        click('#ahStart')
        expect(seek).to_have_value('0')
        click('#ahPlay')
        expect(seek).to_have_value(re.compile(r'[1-9]\d+'))
        click('#ahPlay')
        seek.fill('240')
        seek.press('ArrowRight')
        expect(seek).to_have_value('241')

        select('queue')
        for w,h in [(1280,720),(390,844),(340,720)]:
            page.set_viewport_size(dict(width=w,height=h))
            assert panel.evaluate('d=>d.scrollWidth<=d.clientWidth+1'),w
            if w==390:
                panel.evaluate('d=>d.scrollTop=0')
                capture('phone')
        page.set_viewport_size(dict(width=1440,height=940))
        click('#ahPace')
        page.wait_for_selector('#paceLab[open]')
        expect(panel).to_be_hidden()
        click('#pcAhead')
        page.wait_for_selector('#aheadLab[open]')
        expect(page.locator('#paceLab')).to_be_hidden()
        click('#ahClose')
        page.wait_for_url(lambda target:not target.endswith('#ahead'))
        click('#trips')
        click('#aheadTrip')
        expect(panel).to_be_visible()
        expect(page.locator('#journeys')).to_be_hidden()
        page.keyboard.press('Escape')
        expect(panel).to_be_hidden()
        assert not errors,errors
        print('Ahead UI passed','offline' if offline else 'localhost')
    finally:
        page.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio','--enable-unsafe-swiftshader'])
        check(browser,True)
        check(browser,False)
        browser.close()
