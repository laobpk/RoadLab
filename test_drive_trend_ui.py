"""Run the live and packaged passing demo, including its synchronized comparison."""
import json
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT, BUILD
from server import URL

OUT = BUILD / 'trend'


def run(browser, offline=False):
    page = browser.new_page(viewport=dict(width=1440, height=960))
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('console', lambda msg: errors.append(msg.text[:400]) if msg.type == 'error' else None)
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    base = OUTPUT.as_uri() if offline else URL + '/drive.html'
    page.goto(base+'?v=116&reaction=far#passing')
    panel = page.locator('#passLab')
    panel.wait_for()
    field = page.locator('[data-ot-reaction]')
    assert field.input_value() == 'far'
    assert not page.is_visible('[data-ot-options]')
    assert page.inner_text('[data-ot-limit]') == '45'
    if not offline:
        page.screenshot(path=OUT/'setup.jpg', quality=95)
    page.click('[data-ot-start]')
    page.wait_for_selector('[data-ot-trend]:visible')
    if not offline:
        page.screenshot(path=OUT/'running.jpg', quality=93)
    page.locator('#rate').evaluate("r=>r.value='4'")
    page.wait_for_selector('[data-ot-compare]:visible', timeout=60000)
    with page.expect_download() as dl:
        page.click('[data-ot-save]')
    data = json.loads(dl.value.path().read_bytes())
    assert data['success'] and not data['contacts'] and data['config']['reaction'] == 'far'
    comp = data['comparison']
    assert not comp['firstContact'] and comp['completed'] and data['returnBrake'] == 0
    assert data['at'] < 15 and comp['at'] > 30 and comp['returnBrake'] > .45
    assert page.inner_text('[data-ot-run="current"] [data-ot-peak]') == '0%'
    assert '回右时刻' in page.inner_text('[data-ot-compare]')
    assert max(f['throttle'] for f in data['frames'] if f['t'] < 1.8) > .9
    event = data['events'][2]
    assert event['phase'] == 'left'
    assert f"{event['t']:.2f} s" in page.inner_text('[data-ot-reading]')
    if not offline:
        (OUT/'far.json').write_text(json.dumps(data, ensure_ascii=False), encoding='utf8')
        page.screenshot(path=OUT/'full.jpg', quality=95)
        panel.screenshot(path=OUT/'review.jpg', quality=96)
    page.click('[data-ot-compare] button:first-child')
    assert '0.02 s' in page.inner_text('[data-ot-compare]')
    page.locator('[data-ot-compare] input').press('End')
    assert f"{data['at']:.2f} s" in page.inner_text('[data-ot-compare] output')
    page.locator('[data-ot-scrub]').press('Home')
    assert '0.10 s' in page.inner_text('[data-ot-reading]')
    page.locator('[data-ot-scrub]').press('End')
    assert '0.10 s' not in page.inner_text('[data-ot-reading]')
    for width, height in [(1280, 720), (390, 844), (340, 720)]:
        page.set_viewport_size(dict(width=width, height=height))
        assert panel.evaluate("p=>p.scrollWidth===p.clientWidth")
        if not offline:
            page.screenshot(path=OUT/f'width-{width}.jpg', quality=94)
    page.set_viewport_size(dict(width=1440, height=960))
    field.select_option('classic')
    assert page.is_visible('[data-ot-options]')
    field.select_option('yield')
    assert page.inner_text('[data-ot-limit]') == '30'
    page.click('[data-ot-start]')
    page.wait_for_selector('[data-ot-trend]:visible')
    page.locator('#rate').evaluate("r=>r.value='4'")
    page.wait_for_selector('[data-ot-compare]:visible', timeout=45000)
    assert '回右制动峰值' in page.inner_text('[data-ot-compare]')
    assert '取消' not in page.inner_text('[data-ot-decision]')
    # The follow-first baseline backs out here after the first steering input.
    page.goto(base+'?v=116&reaction=far&space=112&accel=0.9&wet=1#passing')
    panel.wait_for()
    assert page.input_value('[data-ot-space]') == '112'
    assert page.input_value('[data-ot-accel]') == '0.9' and page.is_checked('[data-ot-wet]')
    page.click('[data-ot-start]')
    page.wait_for_selector('[data-ot-trend]:visible')
    page.locator('#rate').evaluate("r=>r.value='4'")
    page.wait_for_selector('[data-ot-compare]:visible', timeout=60000)
    assert '开始左移' in page.inner_text('[data-ot-decision]')
    assert '36.73 s' in page.inner_text('[data-ot-compare]')
    if not offline:
        panel.screenshot(path=OUT/'cost.jpg', quality=96)
    assert not errors, errors
    print('offline' if offline else 'localhost', data['config']['model'], comp['firstContact'], data['at'])
    page.close()


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        run(b)
        run(b, True)
        b.close()
