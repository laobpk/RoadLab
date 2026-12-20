"""Verify the 2025 garage, HUD, audio controls and logs in temporary profiles.
Pass --drive for the running server. --hardware additionally reads the local
T300 in preview only, without saving a binding or sending wheel commands.
"""
import json
import sys
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT
from server import URL
from engine import ROOT

ART = ROOT / 'build/lk03'

def check(browser, address, offline=False, hardware=False):
    page = browser.new_page(viewport=dict(width=1480, height=920))
    page.set_default_timeout(16000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    def shot(name):
        if not offline:
            page.screenshot(path=ART/(name+'-2025.jpg'),quality=94)
    try:
        page.goto(address+'#champion')
        page.wait_for_selector('#garageLab[open] [data-model="2025"][aria-pressed=true]')
        assert page.inner_text('#garageLab [data-title]') == '冠军橙'
        assert '4.684' in page.inner_text('.ga-data')
        assert '运动升级包' in page.inner_text('[data-info]')
        if hardware:
            page.click('#garageLab [data-wheel]')
            page.wait_for_selector('[data-t-preset]:visible')
            assert 'T300RS' in page.inner_text('[data-t-device]')
            page.click('[data-t-preset]')
            page.wait_for_selector('[data-t-step="5"]')
            page.wait_for_timeout(650)
            print('Hardware preview',page.inner_text('[data-t-map]'),
                  [page.inner_text(sel) for sel in ('[data-angle]','[data-value=gas]','[data-value=brake]')])
            assert not page.evaluate("localStorage.getItem('roadlab.drive.wheel.winmm')")
            assert page.evaluate("localStorage.getItem('roadlab.03.model')") == '2025'
            shot('t300')
            assert not errors,errors
            return
        shot('garage')
        page.click('.ga-dct summary')
        page.wait_for_selector('[data-gears] div:nth-child(7) em')
        assert '2,020' in page.inner_text('[data-gears] div:nth-child(7) em')
        assert '1.043 × 4.647' in page.inner_text('[data-gears] div:nth-child(4)')
        assert '1.105 × 3.435' in page.inner_text('[data-gears] div:nth-child(5)')
        assert '2.905 × 4.647' in page.inner_text('[data-gears] div:nth-child(8)')
        shot('ratios')
        page.locator('.ga-dct input').fill('120')
        assert '2,424' in page.inner_text('[data-gears] div:nth-child(7) em')
        for width,height in ((390,844),(320,730),(1480,920)):
            page.set_viewport_size(dict(width=width,height=height))
            assert page.locator('#garageLab').evaluate('d=>d.scrollWidth<=d.clientWidth'),width
        page.click('.ga-dct summary')
        page.click('[data-model="2027"]')
        assert not page.is_visible('.ga-dct')
        page.click('[data-model="2025"]')
        page.click('#garageLab [data-apply]')
        page.wait_for_function("()=> +document.querySelector('#speed').textContent>10")
        assert page.inner_text('#gear').startswith('D')
        assert 'rpm' in page.inner_text('#rpm')
        assert page.is_visible('#ratio')
        shot('drive')
        page.click('#settings')
        assert page.input_value('#soundBalance')=='65'
        page.check('#sound')
        page.locator('#soundBalance').fill('72')
        assert page.inner_text('#balanceValue')=='72'
        page.uncheck('#sound')
        with page.expect_download() as d:
            page.click('#save')
        log = json.loads(d.value.path().read_text(encoding='utf8'))
        spec = log['vehicle']
        assert spec['id']=='2025' and spec['grossMassKg']==1980
        assert spec['finalDrives']==[4.647,4.647,3.435,4.647,4.647,3.435,3.435,3.435]
        assert spec['dctRatios']==[2.905,3.529,2.810,1.395,1.043,1.105,.851,.725]
        c = log['chassis']
        tick = dict(zip(c['columns'],c['ticks'][-1],strict=True))
        assert tick['modelId']=='2025' and tick['driveGear']>=1 and tick['rpm']>=820
        page.reload()
        page.wait_for_selector('#load',state='hidden')
        page.click('#garage')
        assert page.inner_text('#garageLab [data-title]')=='冠军橙'
        assert page.locator('[data-model="2025"]').get_attribute('aria-pressed')=='true'
        assert page.input_value('#soundBalance')=='72'
        assert not errors,errors
        print('PASS', 'offline' if offline else 'server',tick['driveGear'],round(tick['rpm']))
    finally:
        if errors: print(errors)
        page.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge',args=['--mute-audio'])
        if '--hardware' in sys.argv:
            check(browser,URL+'/drive.html',hardware=True)
        check(browser,URL+'/drive.html')
        check(browser,OUTPUT.as_uri(),offline=True)
        browser.close()
