"""Start through real browser navigation, pasted links, file:// and source mode."""
from pathlib import Path
from urllib.request import urlopen, Request
from urllib.error import HTTPError
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT, WEB
from server import URL, launch_path


def verify_http():
    assert launch_path(['--drive','--champion'])=='/drive.html#champion'
    assert launch_path(['--drive','--merge'])=='/drive.html#merge'
    for mode in ('--drive','--alpine','--dynamics'):
        assert launch_path([mode])=='/drive.html#loop'
    assert launch_path(['--city'])=='/city.html' and launch_path([])=='/'
    assert b'createAudio' in urlopen(URL+'/drive_audio.js',timeout=4).read()
    def status(path,headers,method="GET"):
        try:
            with urlopen(Request(URL+path, headers=headers, method=method),timeout=4) as r:
                return r.status
        except HTTPError as e:
            return e.code
    click={"Sec-Fetch-Site":"cross-site","Sec-Fetch-Mode":"navigate","Sec-Fetch-Dest":"document"}
    assert status("/drive.html",click)==200
    assert status("/drive.html",click,"HEAD")==200
    assert status("/drive.html",{**click,"Sec-Fetch-Dest":"iframe"})==403
    assert status("/drive.html",{**click,"Sec-Fetch-Mode":"cors"})==403
    assert status("/drive.html",{**click,"Host":"other.invalid"})==403
    assert status("/drive.js",click)==403
    assert status("/rig.json",click)==403
    assert status("/drive/wheel",{**click,"Content-Type":"application/json"},"POST")==403
    print('Entry navigation allowed, cross-site API and iframe access denied.')


def run(browser):
    page=browser.new_page(viewport=dict(width=1344,height=800))
    page.set_default_timeout(11000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('requestfailed',lambda r:errors.append((r.url[:100],r.failure)))
    page.on('console',lambda m:errors.append(m.text[:200]) if m.type=='error' else None)
    page.route('http://localhost:18799/link-test',lambda r:r.fulfill(
        content_type="text/html",body='<a href="'+URL+'/drive.html#loop">open</a>'))
    page.goto('http://localhost:18799/link-test')
    with page.expect_response(URL+'/drive.html*') as nav:
        page.click('a')
    print("Clicked",nav.value.status,nav.value.request.all_headers().get('sec-fetch-site'))
    assert nav.value.status==200
    def loaded(title,lab=False):
        try:
            page.wait_for_selector('#load',state='hidden')
            if lab:
                page.wait_for_selector('#chassisLab[open] [data-setup]')
                page.click('#chassisLab [data-back]')
            page.wait_for_function("()=>Number(document.getElementById('speed').textContent)>1")
            assert not errors, errors
            print(title, page.inner_text('#speed'), 'km/h', page.inner_text('#routeName'))
        except Exception:
            print('Boot failure',page.locator('#load').text_content(),errors)
            raise
    loaded('Clicked')
    page.goto(URL+'/drive.html?start=1#chassis')
    loaded('Pasted',True)
    page.goto(OUTPUT.as_uri()+'#loop')
    loaded('Offline')
    page.click('#trips')
    page.wait_for_function("()=>[...document.querySelectorAll('#routes img')].every(i=>i.naturalWidth>0)")
    page.click('#backTrip')
    page.click('#chassis')
    page.click('[data-test="weave"]')
    page.wait_for_selector('#chassisLab [data-setup]')
    page.click('#chassisLab [data-back]')
    page.click('#vision')
    page.wait_for_selector('#inference:text("离线")')
    assert not errors, errors
    page.route(URL+'/drive.html?source',lambda r:r.fulfill(path=str(WEB/'drive.html'),content_type='text/html'))
    page.goto(URL+'/drive.html?source#loop')
    loaded('Source')
    assert page.locator('script[data-modules]').count()==1
    page.route(URL+'/drive_sim.js',lambda r:r.abort())
    page.reload()
    page.wait_for_selector('#bootDetail',state='visible')
    assert page.is_visible('#bootHelp')
    print('Missing module reported:',page.inner_text('#bootDetail')[:130])
    page.close()


if __name__=='__main__':
    verify_http()
    with sync_playwright() as pw:
        for channel in ['chrome','msedge']:
            b=pw.chromium.launch(channel=channel,args=['--enable-unsafe-swiftshader'])
            print(channel,b.version)
            run(b)
            b.close()
