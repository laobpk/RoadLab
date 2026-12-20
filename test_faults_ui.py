"""Exercise the paired replay, offline package and optional live job on a local RoadLab server."""
import json,sys
from playwright.sync_api import sync_playwright
from server import URL, ROOT
from faults import STORE,DEFAULT
from fault_export import export

def run():
    key=next(p.parent.name for p in sorted(STORE.glob('*/run.json'),reverse=True)
             if json.loads(p.read_bytes())['cfg']==DEFAULT)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':1440,'height':900})
        page.set_default_timeout(8000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        for loc in (export(key).as_uri(),URL+'/faults.html#'+key):
            page.goto(loc)
            page.wait_for_selector('#replay[data-frame]')
            page.screenshot(path=ROOT/'build/faults.png',full_page=True)
            n=int(page.input_value('#seek'))
            page.click('#next')
            page.wait_for_selector(f'#replay[data-frame="{n+1}"]')
            page.click('#play')
            page.wait_for_timeout(640)
            page.click('#play')
            assert int(page.input_value('#seek'))>n+1
            page.click('#marks button:first-child')
            page.wait_for_selector('#replay[data-frame="1"]')
            page.click('#chartMode')
            assert page.inner_text('#unit')=='km/h'
            page.uncheck('#truth')
            page.uncheck('#boxes')
            with page.expect_download() as item:page.click('#download')
            assert json.loads(item.value.path().read_bytes())['cfg']==DEFAULT
            page.set_viewport_size(dict(width=390,height=844))
            assert page.evaluate('document.documentElement.scrollWidth<=390')
            page.set_viewport_size(dict(width=1440,height=900))
        page.click('#config')
        page.fill('#start','5')
        page.click('#submit')
        assert page.inner_text('#warning')
        page.fill('#start','3')
        page.fill('#end','5')
        page.select_option('#case','pass')
        page.select_option('#camera','all')
        if '--run' in sys.argv:
            page.click('#submit')
            page.wait_for_selector('#job')
            page.wait_for_selector('#job',state='hidden',timeout=220000)
            page.wait_for_selector('#eyebrow:text("全部通道断流")')
            print(page.url,page.inner_text('#headline'))
        else:page.click('#close')
        assert not errors,errors
        browser.close()
        print('Offline + web playback, export, mobile layout and fault form passed')

if __name__=='__main__':run()
