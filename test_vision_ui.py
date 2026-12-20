"""End-to-end tests against the local RoadLab desktop service."""
from playwright.sync_api import sync_playwright
from server import URL,ROOT
import json, time

with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
    w=b.new_page(viewport=dict(width=1440,height=900))
    w.set_default_timeout(12000)
    errors=[]
    w.on('pageerror',lambda e:errors.append(str(e)))
    def wait(expr,timeout=12):
        start=time.monotonic()
        while time.monotonic()-start<timeout:
            if w.evaluate(expr):return
            w.wait_for_timeout(90)
        raise AssertionError((expr,errors,w.inner_text('#vMessage')))
    def seek(t):
        w.locator('#seek').evaluate('(el,v)=>{el.value=v;el.dispatchEvent(new Event("input"))}',t)
    w.goto(URL+'/#vision')
    w.wait_for_selector('#vSummary b')
    w.wait_for_timeout(400)
    w.screenshot(path=ROOT/'build/vision.png')
    w.click('#vRaw')
    w.click('#vChase')
    assert w.is_visible('#scene')
    w.click('#vOverlay')
    assert not w.is_visible('#scene')
    seek(.19)
    assert '等待' in w.inner_text('#vTime')
    seek(.2)
    assert '0.00' in w.inner_text('#vTime')
    with w.expect_download() as dl: w.click('#vLog')
    rows=[json.loads(s) for s in dl.value.path().read_bytes().splitlines()]
    assert rows[0]['source']=='roadlab.rgb.yolop' and rows[0]['vehicleBoxes']
    with w.expect_download() as dl: w.click('#export')
    data=json.loads(dl.value.path().read_bytes())
    assert data['type']=='vision' and len(rows)==len(data['samples'])
    prev=w.input_value('#vHistory')
    w.click('#vNew')
    w.select_option('#vProfile','flip')
    w.select_option('#vScene','brake')
    w.click('#vStart')
    w.wait_for_selector('#vBusy:visible')
    wait("!document.querySelector('#vHistory').disabled",60)
    assert prev!=w.input_value('#vHistory'),w.inner_text('#vMessage')
    assert 'Z Flip5' in w.inner_text('#vDesc')
    w.click('#vNew')
    w.click('#vStart')
    w.wait_for_selector('#vBusy:visible')
    w.click('#vCancel')
    wait("!document.querySelector('#vHistory').disabled",30)
    assert '停止' in w.inner_text('#vMessage')
    w.click('nav button:first-child')
    w.wait_for_selector('#scene:visible')
    w.click('#vTab')
    w.wait_for_selector('#vSummary b')
    assert not errors,errors
    b.close()
print('Vision UI, completed frames, downloads, new run and cancellation passed')
