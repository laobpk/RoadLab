"""Validate the archived lk03 case and exercise its standalone, offline pressure viewer."""
from pathlib import Path
import json
import math
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent / 'build/aero'


def check():
    report = json.loads((OUT/'analysis.json').read_text(encoding='utf8'))
    assert report['stl']['triangles'] == 1926555 and report['wall']['faces'] == 98774
    assert report['matched'] == 'coefficient_0.dat'
    assert [f['step'] for f in report['frames']] == [100, 200, 300, 400, 500]
    assert all(.052 < r['CdA']-r['pressureCdA'] < .054 for r in report['frames'])
    assert math.isclose(report['frames'][-1]['pressureCdA'],.83251384,abs_tol=.000001)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport=dict(width=1472,height=920))
        page.set_default_timeout(10000)
        errors = []
        page.on('pageerror',lambda e:errors.append(str(e)[:140]))
        page.on('console',lambda m:errors.append(m.text[:140]) if m.type=='error' else None)
        page.route('http://**/*',lambda r:r.abort())
        page.route('https://**/*',lambda r:r.abort())
        page.goto((OUT/'LK03-flow.html').as_uri())
        page.wait_for_selector('#oops',state='hidden')
        assert page.inner_text('#cd')=='0.4025'
        assert page.inner_text('#aero')=='178.3 N'
        assert page.inner_text('#base')=='301.8 N'
        page.screenshot(path=OUT/'pressure.png',full_page=True)
        page.mouse.move(580,390)
        assert math.isfinite(float(page.inner_text('#probe').split()[-1]))
        page.click('[data-v=back]')
        page.click('#flat')
        page.click('#wire')
        page.click('#wire')
        page.locator('#range').press('Home')
        assert page.inner_text('#cd')=='0.4016'
        page.click('[data-v=belly]')
        page.click('#reset')
        page.select_option('#density','1.225')
        assert page.inner_text('#aero')=='218.4 N'
        page.locator('#kmh').press('Home')
        assert page.inner_text('#aero')==page.inner_text('#base')=='0.0 N'
        page.set_viewport_size(dict(width=390,height=844))
        page.evaluate('window.scrollTo(0,0)')
        page.screenshot(path=OUT/'small.png')
        assert page.evaluate('document.documentElement.scrollWidth')==390
        assert not errors,errors
        browser.close()
        print('Five pressure integrals, offline 3D, cursor probe, snapshots, drag comparisons, mobile width passed.')


if __name__=='__main__':
    check()
