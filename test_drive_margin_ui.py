"""Drive the same car with limited evidence, then exercise the local RGB pipeline."""
import json
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT, BUILD
from server import URL

OUT = BUILD / 'margin'
OUT.mkdir(exist_ok=True, parents=True)


def run(browser, offline):
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:350]) if m.type == 'error' else None)
    page.on('request', lambda r: errors.append(r.url) if '/drive/infer' in r.url else None)
    page.add_init_script("""Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
        localStorage.setItem('roadlab.03.model','2027')""")
    url = OUTPUT.as_uri() if offline else URL + '/drive.html'
    click, text = page.click, page.inner_text
    page.set_default_timeout(35000)

    def capture(name):
        if not offline:
            page.mouse.move(1, 1)
            page.screenshot(path=OUT/(name+'.jpg'), quality=94)

    def export():
        click('#settings')
        with page.expect_download() as dl:
            click('#save')
        d = json.loads(dl.value.path().read_bytes())
        click('#closeSettings')
        assert d['vehicle']['id'] == '2025' and d['vehicle']['serviceDescription'] == '93Y'
        assert d['contacts'] == 0 and d['redCrossings'] == 0
        assert all(row[d['columns'].index('styleContext')] == 'trial' for row in d['ticks'])
        brake = d['chassis']['columns'].index('braking')
        return [dict(row[d['columns'].index('conditions')], brake=forces[brake])
                for row,forces in zip(d['ticks'],d['chassis']['ticks'])]

    try:
        page.goto(url+'?v=120#margin')
        page.wait_for_selector('#marginLab:visible')
        capture('comparison')
        print(text('#mgResults'), flush=True)
        assert page.locator('#mgResults strong').all_inner_texts() == ['120','103']
        click('[data-basis=label]')
        assert '107' in text('#mgResults')
        click('[data-basis=reference]')
        assert '相同' in text('#mgDelta')
        click('#mgUnfamiliar')
        assert '0.35' in text('#mgWhy')
        click('#mgUnfamiliar')
        page.select_option('#mgSky', 'rain')
        click('[data-basis=label]')
        assert '相同' in text('#mgDelta')
        page.select_option('#mgSky', 'day')
        click('[data-basis=unknown]')
        for w in (1280, 390, 340, 1440):
            page.set_viewport_size({'width':w, 'height':900})
            capture('width-'+str(w))
            assert page.locator('#marginLab').evaluate('e=>e.scrollWidth<=e.clientWidth+1'), w
        click('#mgRunB')
        page.wait_for_selector('#marginHud:visible')
        page.wait_for_selector('#pedals[data-mode="lift"]')
        page.locator('#rate').evaluate("e=>e.value='4'")
        page.wait_for_selector('#speed:text-is("103")')
        capture('dry')
        frames = export()
        assert frames[-1]['margin']['basis'] == 'unknown' and frames[-1]['margin']['eye'] is None
        assert frames[-1]['headway'] > 1.9
        assert max(f['brake'] for f in frames) < 1e-6 and any(f['coastRequested'] for f in frames)
        click('#marginHud')
        click('#mgRunA')
        page.wait_for_selector('#marginBasis:text("干地参考")')
        page.wait_for_selector('#speed:text-is("120")')
        click('#marginHud')
        click('#mgRain')
        page.wait_for_selector('#marginCam:visible')
        for sky in ('damp','rain','storm','water','rain','damp'):
            page.wait_for_function('v=>document.querySelector("#sky").value===v', arg=sky)
            page.wait_for_timeout(990)
            print(sky, text('#marginHud').replace('\n',' '), text('#speed'), flush=True)
            capture(sky)
        frames = export()
        assert any(f['margin']['eye']['valid'] for f in frames)
        assert max(f['brake'] for f in frames if f['name'] in ('damp','rain')) < 1e-6
        assert .01 < max(f['brake'] for f in frames if f['name']=='storm') < .06
        assert any(f['margin']['eye']['water']>.55 and f['hold'] for f in frames if f['name']=='water')
        assert max(f['margin']['eye']['severity'] for f in frames if f['name']=='water')>.65
        assert all(f['cruise'] <= f['margin']['pace']+1e-6 for f in frames)
        page.select_option('#sky','night')
        page.wait_for_selector('#marginCues:text("画质不足")')
        click('#trips')
        click('[data-journey=loop]')
        page.wait_for_selector('#marginHud',state='hidden')
        assert page.locator('#density').is_enabled()
        assert page.evaluate("localStorage.getItem('roadlab.03.model')") == '2027'
        click('#trips')
        click('#marginTrip')
        page.wait_for_selector('#marginLab:visible')
        assert not errors, errors
        print('offline' if offline else 'localhost', len(frames), 'rain samples OK', flush=True)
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
