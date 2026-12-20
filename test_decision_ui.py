"""Exercise the live editor and deterministic replay. Start server.py first."""
from playwright.sync_api import sync_playwright
from server import URL,ROOT
from studio import preview
import json

with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport=dict(width=1440,height=1024))
    page.set_default_timeout(18000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(URL+'/studio.html#wait',wait_until='domcontentloaded')
    page.wait_for_selector('#nearby:visible')
    assert '快速接近' in page.inner_text('#reason')
    assert '27.5' in page.inner_text('#rear')
    page.locator('#events button').nth(1).click()
    page.wait_for_selector('#intent:text("向左超车")')
    page.locator('#time').evaluate('(e)=>{e.value=143;e.dispatchEvent(new Event("input"))}')
    page.wait_for_timeout(300)
    page.screenshot(path=ROOT/'build/planner.png',full_page=True)
    for mode in ['follow','cruise','plan']:
        page.click('[data-policy='+mode+']')
        page.wait_for_selector('#report:enabled')
        assert page.input_value('#time')=='143'
        assert page.is_visible('#radar')==(mode!='cruise')
        assert ('碰撞' in page.inner_text('#events'))==(mode=='cruise')
    page.select_option('#preset','7')
    page.wait_for_selector('#report:enabled')
    assert page.input_value('#egoLane')=='1'
    assert '施工绕行' in page.inner_text('#events')
    with page.expect_download() as download:page.click('#report')
    result=json.loads(download.value.path().read_bytes())
    assert result['policy']=='plan'
    assert result['frames']==preview(result)['frames']
    page.select_option('#preset','8')
    page.wait_for_selector('#events button:text("停车等待")')
    page.locator('#events button').last.click()
    page.wait_for_selector('#intent:text("停车等待")')
    assert page.inner_text('#km')=='0'
    page.set_input_files('#file',download.value.path())
    page.wait_for_selector('#events button:text("施工绕行")')
    page.keyboard.down('s')
    page.wait_for_selector('#auto:enabled')
    page.keyboard.up('s')
    page.click('#auto')
    page.wait_for_selector('#decision:visible')
    assert not errors,errors
    browser.close()
    print('Policy switch, timing, traffic, report replay, stop and manual takeover passed')
