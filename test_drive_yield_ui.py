"""Exercise lift-off, follow-through and the second fast car on localhost and offline."""
import json
from playwright.sync_api import sync_playwright
from drive_package import BUILD, OUTPUT
from server import URL

OUT = BUILD / 'yield'
DESKTOP = dict(width=1440, height=1200)


def check_replay(page, result, pair):
    comparison = result['comparison']
    assert result['success'] and not result['contacts'] and result['version'] == '1.17'
    assert comparison['completed'] and comparison['firstContact'] is None and comparison['version'] == '1.16'
    for key, run in [('baseline', comparison), ('current', result)]:
        row = page.locator(f'[data-ot-run="{key}"]')
        stats = run['yieldStats']
        assert stats['clearedAt'] < stats['leftAt'] < stats['crossedAt']
        assert stats['entryGap'] > 20
        assert row.locator('small').inner_text() == run['version']
        assert row.locator('[data-ot-min-speed]').inner_text() == f"{stats['minSpeed']*3.6:.1f} km/h"
        assert row.locator('[data-ot-coast]').inner_text() == f"{stats['coastTime']:.2f} s"
        assert row.locator('[data-ot-delay]').inner_text() == f"{stats['leftAt']-stats['clearedAt']:.2f} s"
        assert row.locator('[data-ot-entry-gap]').inner_text() == f"{stats['entryGap']:.1f} m"
        peak = stats['peakBrake']
        assert row.locator('[data-ot-yield-peak]').inner_text() == ('0%' if peak < 1e-6 else f'{peak*100:.1f}%')
        assert row.locator('svg rect[fill="#ba9dff"]').count() == int(pair)
    current = result['yieldStats']
    old = comparison['yieldStats']
    assert current['leftAt']-current['clearedAt'] < old['leftAt']-old['clearedAt']
    assert current['peakBrake'] < old['peakBrake']
    if not pair and result['config']['front'] == 124:
        assert current['peakBrake'] < 1e-6 and current['coastTime'] > 4
    frames = comparison['frames']
    assert all((f['second'] is not None) == pair for f in frames)
    stamp = page.locator('[data-ot-compare] output')
    assert stamp.inner_text() == f"{current['leftAt']:.2f} s"
    right = next(e['t'] for e in result['events'] if e['phase'] == 'right')
    for key, at in [('clear', current['clearedAt']), ('cross', current['crossedAt']),
                    ('right', right), ('left', current['leftAt'])]:
        jump = page.locator(f'[data-ot-jump="{key}"]')
        jump.click()
        assert jump.get_attribute('aria-current') == 'time'
        assert stamp.inner_text() == f'{at:.2f} s'
        frame = frames[int(page.input_value('[data-ot-compare] input'))]
        assert frame['t'] == at
        # Every lane diagram uses one common scale and common traffic positions.
        locations = page.locator('[data-ot-run] svg').evaluate_all("""svgs => svgs.map(svg =>
            Object.fromEntries(Array.from(svg.querySelectorAll('g'), g =>
                [g.querySelector('rect').getAttribute('fill'), g.transform.baseVal.getItem(0).matrix.e])))""")
        for color in ['#56b2ff', '#ffd568'] + (['#ba9dff'] if pair else []):
            assert locations[0][color] == locations[1][color]
        if key == 'clear':
            tail = '#ba9dff' if pair else '#56b2ff'
            assert locations[1][tail] > locations[1]['#ff8a42']
            if pair:
                assert locations[1]['#56b2ff'] > locations[1][tail]
        for name in ['baseline', 'current']:
            phase = page.locator(f'[data-ot-run="{name}"] [data-ot-phase]')
            assert phase.inner_text() == frame[name]['label']
    slider = page.locator('[data-ot-compare] input')
    slider.press('End')
    assert stamp.inner_text() == f"{frames[-1]['t']:.2f} s"
    slider.press('Home')
    assert stamp.inner_text() == f"{frames[0]['t']:.2f} s"
    page.click('[data-ot-jump="left"]')


def run(browser, offline):
    page = browser.new_page(viewport=DESKTOP)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('console', lambda msg: errors.append(msg.text[:400]) if msg.type == 'error' else None)
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    base = OUTPUT.as_uri() if offline else URL + '/drive.html'
    panel = page.locator('#passLab')
    try:
        page.goto(base+'?v=117&reaction=follow&front=124#passing')
        panel.wait_for()
        assert page.input_value('[data-ot-reaction]') == 'follow'
        assert page.is_visible('[data-ot-follow]') and not page.is_visible('[data-ot-options]')
        assert not page.is_visible('[data-ot-second]') and not page.is_checked('[data-ot-pair]')
        assert page.input_value('[data-ot-front]') == '124'
        page.check('[data-ot-pair]')
        assert page.is_visible('[data-ot-second]') and '54 米' in page.inner_text('[data-ot-hint]')
        page.uncheck('[data-ot-pair]')
        for front, pair, name in [(124, False, 'review'), (82, False, 'near'), (82, True, 'pair')]:
            if pair:
                page.check('[data-ot-pair]')
            elif front == 82:
                page.click('[data-distance="82"]')
            assert page.get_attribute(f'[data-distance="{front}"]', 'aria-pressed') == 'true'
            assert page.inner_text('[data-ot-range]') == f'{front} m'
            page.click('[data-ot-start]')
            page.wait_for_selector('#passHud:visible')
            page.locator('#rate').evaluate("r=>r.value='4'")
            page.wait_for_selector('[data-ot-compare]:visible', timeout=60000)
            if not offline:
                page.mouse.move(0, 0)
                panel.screenshot(path=OUT/f'{name}.jpg', quality=96)
            with page.expect_download() as dl:
                page.click('[data-ot-save]')
            result = json.loads(dl.value.path().read_bytes())
            config = result['config']
            assert config['reaction'] == 'follow' and config['front'] == front and config['pair'] == pair
            assert config['model'] == '2025' and not config['wet']
            check_replay(page, result, pair)
            print('offline' if offline else 'localhost', name, result['yieldStats'], flush=True)
            if pair:
                for w, h in [(1280, 720), (390, 844), (340, 720)]:
                    page.set_viewport_size(dict(width=w, height=h))
                    assert panel.evaluate('p=>p.scrollWidth===p.clientWidth'), w
                    if not offline:
                        page.screenshot(path=OUT/f'width-{w}.jpg', quality=93)
        assert not errors, errors
    finally:
        page.close()


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        run(chrome, False)
        run(chrome, True)
        chrome.close()
