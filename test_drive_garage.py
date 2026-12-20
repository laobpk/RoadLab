"""Verify packaged and offline car & CFD viewers without accessing physical devices."""
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT
from server import URL
from engine import ROOT

def run(p, url, suffix):
    p.set_default_timeout(15000)
    failures=[]
    p.on("console",lambda m:failures.append(m.text[:250]) if m.type=="error" else None)
    p.on("pageerror",lambda e:failures.append(str(e)))
    p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    p.goto(url+'#garage')
    def shot(key):
        p.screenshot(path=ROOT/f'build/lk03/{key}{suffix}.jpg',quality=93)
    try:
        p.wait_for_selector('#garageLab[open]')
        shot('garage')
        p.click('[data-paint="1"]')
        p.click('#garageLab [data-lamp]')
        shot('gold')
        p.click('[data-camera="0"]')
        p.click('#garageLab [data-view="2"]')
        p.wait_for_selector('#garageLab .ga-scale:visible')
        assert '178.3' in p.inner_text('.ga-data')
        shot('cp')
        p.click('#garageLab [data-view="1"]')
        p.wait_for_selector('text=原始风洞模型')
        shot('mesh')
        p.click('#garageLab [data-view="0"]')
        p.click('#garageLab [data-apply]')
        p.wait_for_function("()=>+document.getElementById('speed').textContent>3")
        shot('road')
        p.click('#garage')
        assert p.inner_text('.ga-copy strong')=='赛道黄'
        for w,h in [(1100,680),(950,710),(781,785),(390,844),(320,730)]:
            p.set_viewport_size(dict(width=w,height=h))
            assert p.evaluate("document.querySelector('header').scrollWidth<=innerWidth"),w
            assert p.locator('#garageLab').evaluate('d=>d.scrollWidth<=d.clientWidth'),w
            if w==390:shot('mobile')
        assert not failures,failures
        print('PASS: paint, brake, pressure, mesh, drive, touch layouts',suffix)
    finally:
        if failures:print(failures)
        p.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome')
        for url,key in [(URL+'/drive.html',''),(OUTPUT.as_uri(),'-offline')]:
            run(b.new_page(viewport={'width':1480,'height':910}),url,key)
        b.close()

