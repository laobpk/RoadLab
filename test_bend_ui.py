from playwright.sync_api import sync_playwright
from server import URL,ROOT
import json
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
    w=b.new_page(viewport=dict(width=1440,height=940))
    w.set_default_timeout(12000)
    errors=[]
    w.on('pageerror',lambda e:errors.append(str(e)))
    w.goto(URL+'/#bend')
    w.wait_for_selector('#vRoad:visible')
    w.wait_for_timeout(300)
    assert '未压线' in w.inner_text('#vSummary')
    w.screenshot(path=ROOT/'build/curve.png')
    w.click('#vChase')
    w.wait_for_timeout(350)
    w.screenshot(path=ROOT/'build/chase.png')
    w.click('#vRaw')
    w.click('#vOverlay')
    w.click('#next')
    assert '7.62' in w.inner_text('#clock')
    w.click('#vNew')
    w.select_option('#vShape','-15')
    w.select_option('#vProfile','fast')
    w.check('#vDash')
    w.click('#vStart')
    w.wait_for_selector('#vBusy:visible')
    w.wait_for_selector('#vBusy',state='hidden',timeout=60000)
    w.wait_for_selector('#vRoad:visible')
    with w.expect_download() as dl:w.click('#export')
    data=json.loads(dl.value.path().read_bytes())
    assert data['cfg']['bend']==-15 and data['cfg']['dashed'] and data['profile']=='fast'
    assert not errors,errors
    print(data['score'])
    b.close()
