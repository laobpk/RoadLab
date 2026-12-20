"""Verify the two street starts, approach instruments and exports in isolated profiles."""
import json
from playwright.sync_api import sync_playwright
from drive_package import BUILD, OUTPUT
from server import URL

OUT = BUILD / 'sight'
OUT.mkdir(exist_ok=True, parents=True)


def run(browser, offline):
    page = browser.new_page(viewport=dict(width=1440, height=900))
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    page.set_default_timeout(22000)
    page.goto((OUTPUT.as_uri() if offline else URL+'/drive.html?v=111')+'#sight')
    wait, click, txt = page.wait_for_selector, page.click, page.inner_text
    wait('#load', state='hidden')
    assert page.input_value('#sightKind') == 'truck'
    click('#settings')
    page.select_option('#rate', '4')
    click('#closeSettings')
    wait('#sightHud strong:text("提前减速")')
    assert txt('#pass-lift').endswith(' m')
    assert txt('#pass-detected') == '—'
    wait('#sightHud strong:text("缓行探视")')
    if not offline:
        page.mouse.move(1,1)
        page.screenshot(path=OUT/'day.jpg', quality=93)
    wait('#pass-through:text("km/h")')
    assert float(txt('#pass-through').split()[0]) < 15
    assert txt('#contacts') == '接触 0'
    page.select_option('#sky', 'wetnight')
    page.select_option('#sightKind', 'ped')
    click('#sightRepeat')
    wait('#sightHud strong:text("礼让行人")')
    assert txt('#pass-detected').endswith(' m')
    if not offline:
        page.mouse.move(1,1)
        page.screenshot(path=OUT/'rain.jpg', quality=93)
    wait('#pass-through:text("km/h")')
    click('#settings')
    with page.expect_download() as dl:
        click('#save')
    data = json.loads(dl.value.path().read_bytes())
    assert data['sightKind'] == 'ped' and data['expedition'] == 'sight'
    assert data['contacts'] == 0 and data['approach']['mode'] == 'auto'
    # The walker starts at the same simulation time. With the new
    # lower rain-night approach speed the pedestrian becomes visible much
    # farther from the stripe, sometimes before service braking is needed.
    a = data['approach']
    assert a['lift'] > 60 and 20 < a['detected'] < a['lift']
    assert 10 < a['brake'] < a['lift'] and 0 < a['through'] < 10
    assert data['redCrossings'] == 0
    i = data['columns'].index('crosswalk')
    frames = [row[i] for row in data['ticks'] if row[i]]
    assert any(f['lift'] and f['occluded'] and f['subject'] is None for f in frames)
    assert any(f['subject'] == 'ped' for f in frames)
    assert all(f['night'] and f['wet'] for f in frames)
    click('#closeSettings')
    click('#trips')
    click('#turnTrip')
    wait('#direction:text("左转")')
    assert txt('#road') == '滨海连接线'
    assert page.is_hidden('#sightChoices') and page.is_hidden('#sightResult')
    wait('#topography:visible')
    assert txt('#contacts') == '接触 0'
    click('#trips')
    click('#sightTrip')
    wait('#sightChoices')
    page.set_viewport_size(dict(width=390, height=844))
    wait('#sightHud:visible')
    page.keyboard.press('f')
    wait('#sightHud strong:text("建议")')
    assert page.evaluate('document.documentElement.scrollWidth<=390')
    assert page.locator('#dash').bounding_box()['y']+page.locator('#dash').bounding_box()['height'] < page.locator('#commands').bounding_box()['y']
    if not offline:
        page.screenshot(path=OUT/'small.jpg', quality=92)
    assert not errors, errors
    page.close()
    print('OK', 'standalone' if offline else 'server', data['approach'])


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        run(browser, False)
        run(browser, True)
        browser.close()
