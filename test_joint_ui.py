from playwright.sync_api import sync_playwright
from server import URL,ROOT
import json
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
    w=b.new_page(viewport={'width':1440,'height':940})
    w.set_default_timeout(12000)
    errors=[]
    w.on('pageerror',lambda e:errors.append(str(e)))
    w.goto(URL+'/#joint')
    w.wait_for_selector('#vEvents button')
    w.wait_for_timeout(300)
    w.screenshot(path=ROOT/'build/joint.png')
    w.locator('#seek').evaluate('(el)=>{el.value=4.78;el.dispatchEvent(new Event("input"))}')
    assert '橙车' in w.inner_text('#reason')
    w.locator('#vEvents button').first.click()
    assert '蓝车' in w.inner_text('#reason')
    w.click('#vChase')
    w.wait_for_timeout(200)
    w.screenshot(path=ROOT/'build/joint-chase.png')
    w.click('#vRaw')
    w.click('#vOverlay')
    w.click('#vNew')
    w.select_option('#vEvent','follow')
    w.select_option('#vProfile','flip')
    w.click('#vStart')
    w.wait_for_selector('#vBusy:visible')
    w.wait_for_selector('#vBusy',state='hidden',timeout=60000)
    with w.expect_download() as download:w.click('#export')
    d=json.loads(download.value.path().read_bytes())
    assert d['cfg']['event']=='follow' and d['profile']=='flip'
    print(d['score'])
    w.click('nav button:first-child')
    w.wait_for_selector('#scene:visible')
    assert not errors,errors
    b.close()
