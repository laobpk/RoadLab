from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL
from surround import STORE
import json
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
    page=b.new_page(viewport=dict(width=1472,height=990))
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(8000)
    key=next(p.parent.name for p in sorted(STORE.glob('*/run.json'),reverse=True)
             if any(c['s']<0 for c in json.loads(p.read_bytes())['world']['cars']))
    page.goto(URL+'/bev.html#'+key)
    page.wait_for_selector('#plan b')
    page.screenshot(path=ROOT/'build/bev.png',full_page=True)
    page.click('#next')
    page.wait_for_selector('#stamp:text("3.0 /")')
    page.click('#play');page.wait_for_timeout(680);page.click('#play')
    assert float(page.input_value('#seek'))>15
    page.click('#events button:first-child')
    page.wait_for_selector('#stamp:text("0.0 /")')
    page.uncheck('#truth');page.uncheck('#boxes')
    page.click('#rig')
    assert 'LYNK OS N 2.0' in page.inner_text('#mounts')
    page.click('#close')
    with page.expect_download() as d:page.click('#export')
    assert len(json.loads(d.value.path().read_bytes())['samples'])==101
    assert not errors,errors
    print('Camera replay passed')
    b.close()
