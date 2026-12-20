"""Run the complete eight-stop tour through the UI at an accelerated frame clock."""
import json
from playwright.sync_api import sync_playwright
from server import URL
from engine import ROOT


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport=dict(width=990, height=640))
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        # Faster renderer clock, unchanged 60 Hz physics. No access to internal trip state.
        page.add_init_script("""const nextFrame = requestAnimationFrame.bind(window);
            window.requestAnimationFrame = cb => nextFrame(t => cb(t * 40))""")
        page.goto(URL + '/drive.html')
        page.wait_for_selector('#load', state='hidden')
        page.click('#settings')
        page.select_option('#quality', '.72')
        page.select_option('#rate', '4')
        page.click('#closeSettings')
        page.click('#nav')
        page.click('#tour')
        page.wait_for_selector('#routeName:text("巡游 8/8")', timeout=180000)
        page.wait_for_selector('#direction:text("已到达")', timeout=60000)
        page.click('#settings')
        with page.expect_download() as download:
            page.click('#save')
        data = json.loads(download.value.path().read_bytes())
        assert not errors, errors
        assert data['tour']['index'] == 7
        assert [int(e['label'].split()[-1]) for e in data['events']
                if e['label'].startswith('规划路线')] == data['tour']['stops']
        assert sum(e['label']=='到达目的地' for e in data['events']) == 8
        assert not data['contacts'] and not data['redCrossings']
        assert all(t[7] for t in data['ticks'])
        (ROOT / 'build/drive-tour-ui.json').write_text(json.dumps(
            data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print({k:data[k] for k in ['meters','turns','changes','contacts','redCrossings','tour']})
        browser.close()


if __name__ == '__main__':
    run()

