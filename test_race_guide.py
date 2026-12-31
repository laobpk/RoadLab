"""Isolated tuning panel and simulated examples. No controller or motor."""
import threading

from playwright.sync_api import sync_playwright
from race_server import RaceServer


SHELL = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<link rel="stylesheet" href="/race/style.css">
<link rel="stylesheet" href="/race/lab.css">
<link rel="stylesheet" href="/race/suspension-preview.css">
<section id="setup"><div class="prefs"><section id="lab"></section></div></section>
<script type="module">
import {mountLab} from './race/lab.js';
import {normalizeTune} from './race/tuning.js';
import {normalizeSuspension} from './race/suspension.js';
const settings = [false, normalizeTune('stock'), false, false, normalizeSuspension('stock'), false, true];
window.changes = 0;
const render = mountLab(document.querySelector('#lab'), (...args) => {
  ++window.changes;
  settings.splice(0, args.length, ...args);
  render('stock', ...settings);
});
render('stock', ...settings);
</script></html>"""


def exercise(page):
    click = page.click

    def locate(target):
        before = page.evaluate('changes')
        click('#guide-locate')
        assert page.is_visible(target)
        assert page.locator(target).evaluate('e=>document.activeElement.contains(e)')
        assert page.evaluate('changes') == before

    assert not page.is_visible('#guide-body')
    page.press('#guide-toggle', 'Enter')
    assert page.is_visible('#guide-body')
    assert 'Sabine' in page.inner_text('#guide-steps')
    page.press('#trial-slider', 'Home')
    assert '190 m' in page.inner_text('#guide-figure output')
    page.press('#trial-slider', 'End')
    assert '驶出' in page.inner_text('.run-0 [data-result]')
    assert '车中心距右边线' in page.inner_text('.run-1 [data-result]')
    locate('#lab-toggle')
    assert not page.is_visible('#lab-body') and not page.evaluate('changes')
    click('#lab-toggle')
    locate('#dynamic-suspension')
    click('#dynamic-suspension')
    locate('#bar-trial')
    click('#guide-topics button:text("重刹抱死")')
    assert '前轮抱死' in page.inner_text('.run-0 [data-result]')
    assert '行驶中' in page.inner_text('.run-1 [data-result]')
    page.press('#trial-slider', 'End')
    assert '少滑了' in page.inner_text('#guide-figure p')
    locate('#dynamic-wheels')
    click('#dynamic-wheels')
    locate('#wheel-abs')
    assert page.get_attribute('#wheel-abs', 'aria-pressed') == 'true'
    click('#guide-topics button:text("冷胎打滑")')
    assert not page.is_visible('#guide-figure')
    locate('#dynamic-tyres')
    click('#dynamic-tyres')
    locate('#lab-pressureF')
    assert page.evaluate('changes') == 4

    page.fill('#lab-pressureF', '235')
    page.press('#lab-pressureF', 'Enter')
    click('[aria-controls=lab-pressureF-help]')
    assert '气压' in page.inner_text('#lab-pressureF-help')
    assert page.input_value('#lab-pressureF') == '235'
    click('[title="恢复前冷胎压的基准值"]')
    assert page.input_value('#lab-pressureF') == '230'
    for topic, selector in [('压路肩太颠', '#lab-fastBumpF'), ('弯里轮子外斜', '#lab-camberF'),
                            ('颠簸时跑偏', '#lab-toeGainF'), ('出弯提速慢', '#lab-boostBar'),
                            ('气温的影响', '#lab-tempC')]:
        click(f'#guide-topics button:text("{topic}")')
        locate(selector)
        assert page.locator('#guide-steps li').count() == 3
    count = page.locator('.lab-control').count()
    assert len(page.locator('.lab-help').all_text_contents()) == count
    assert all(len(text) > 15 for text in page.locator('.lab-help').all_text_contents())

    for width in [320, 390, 760, 1366]:
        page.set_viewport_size({'width': width, 'height': 844})
        for topic in ['重刹抱死', '弯里转不进']:
            click(f'#guide-topics button:text("{topic}")')
            assert page.locator('#guide-figure').evaluate('e=>e.scrollWidth<=e.clientWidth')
        for button in page.locator('.lab-groups button').all():
            button.click()
            assert page.locator('#setup').evaluate('e=>e.scrollWidth<=e.clientWidth')
            assert page.locator('.lab-line:visible').evaluate_all('rows=>rows.every(e=>e.scrollWidth<=e.clientWidth)')
    click('#guide-toggle')
    assert not page.is_visible('#guide-body')
    assert page.is_visible('#lab-body')


def run():
    with RaceServer(0) as server, sync_playwright() as pw:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            browser = pw.chromium.launch(channel='msedge', headless=True)
            page = browser.new_page(viewport={'width': 1366, 'height': 900})
            page.set_default_timeout(4500)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route(server.origin + '/', lambda route: route.fulfill(
                content_type='text/html; charset=utf-8', body=SHELL))
            page.goto(server.origin + '/')
            page.wait_for_selector('#guide-toggle')
            exercise(page)
            assert not errors, errors
            browser.close()
        finally:
            server.shutdown()
            thread.join()
    print('Tuning guide, non-mutating shortcuts, help, restore and responsive layout passed.')


if __name__ == '__main__':
    run()
