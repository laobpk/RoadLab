"""Live and offline S7 rain course, weather overrides, bench preference and export."""
import json
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT, BUILD
from server import URL

OUT = BUILD / 'rain'
OUT.mkdir(exist_ok=True, parents=True)


def run(browser, offline):
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(30000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:350]) if m.type == 'error' else None)
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    url = OUTPUT.as_uri() if offline else URL + '/drive.html'
    click, text = page.click, page.inner_text

    def sky(name):
        page.wait_for_function("value=>document.querySelector('#sky').value===value", arg=name)

    def capture(name):
        if not offline:
            page.mouse.move(1, 1)
            page.screenshot(path=OUT/(name+'.jpg'), quality=93)

    try:
        page.goto(url+'?v=118#squall')
        page.wait_for_selector('#rainHud:visible')
        sky('damp')
        capture('damp')
        page.locator('#rate').evaluate("e=>e.value='4'")
        sky('rain')
        sky('storm')
        page.wait_for_selector('#decision:text("前方路面积水")')
        capture('approach')
        sky('water')
        page.wait_for_selector('#speed:text-is("80")')
        capture('water')
        sky('rain')
        sky('damp')
        page.wait_for_selector('#speed:text-is("120")')
        click('#settings')
        assert page.input_value('#density') == '0'
        with page.expect_download() as dl:
            click('#save')
        d = json.loads(dl.value.path().read_bytes())
        assert d['contacts'] == d['redCrossings'] == 0 and d['vehicle']['id'] == '2025'
        i = d['columns'].index('conditions')
        frames = [row[i] for row in d['ticks']]
        names = [w['name'] for j, w in enumerate(frames) if not j or w['name'] != frames[j-1]['name']]
        assert names == ['damp', 'rain', 'storm', 'water', 'rain', 'damp'], names
        assert all(w['film'] == (0 if w['name'] == 'water' else 35) for w in frames)
        assert any(w['preview'] and w['name'] == 'storm' and w['ahead'] > 100 for w in frames)
        assert all(row[d['columns'].index('styleContext')] == 'trial' for row in d['ticks'])
        click('#closeSettings')
        page.select_option('#sky', 'water')
        page.wait_for_selector('#rainName:text("路面积水")')
        click('#auto')
        page.wait_for_selector('#rainPace:text("人工驾驶")')
        page.select_option('#sky', 'day')
        page.wait_for_selector('#rainHud', state='hidden')
        click('#trips')
        click('[data-journey="highway"]')
        assert page.input_value('#density') == '1'
        page.select_option('#sky', 'damp')
        page.wait_for_selector('#rainNext:text("35%")')
        click('#chassis')
        click('#chassisLab [data-test="stop100"]')
        click('#chassisLab [data-film="30"]')
        click('#chassisLab [data-back]')
        page.wait_for_selector('#rainNext:text("30%")')
        click('#trips')
        click('#squallTrip')
        page.wait_for_selector('#rainStrip:visible')
        sky('damp')
        for w in (1280, 390, 340):
            page.set_viewport_size({'width': w, 'height': 844})
            assert page.locator('#rainHud').evaluate('e=>e.getBoundingClientRect().left>=0 && e.scrollWidth<=e.clientWidth+1')
            capture('width-'+str(w))
        assert not errors, errors
        print('offline' if offline else 'localhost', names, 'ok', len(frames))
    finally:
        if errors:
            print(errors[:3])
        page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        run(browser, False)
        run(browser, True)
        browser.close()
