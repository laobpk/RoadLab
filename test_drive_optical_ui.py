"""Browser validation of cockpit view, clean view, lane lock, cover and fallback."""
import json
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL


def run():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        p=browser.new_page(viewport=dict(width=1440,height=864))
        p.set_default_timeout(18000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("""const realRAF=requestAnimationFrame.bind(window);
            window.requestAnimationFrame=f=>realRAF(t=>f(t*15))""")
        p.goto(URL+'/drive.html#mountain')
        p.wait_for_selector('#load',state='hidden')
        p.select_option('#sky','day')
        p.click('#cam')
        p.wait_for_selector('body.cabin',state='attached')
        p.click('#vision')
        p.check('#optical')
        p.wait_for_selector('#inference:text("YOLOX")')
        p.wait_for_selector('#laneState:text("视觉参与转向")')
        p.wait_for_timeout(850)
        p.screenshot(path=ROOT/'build/alpine-optical.png')
        p.keyboard.press('h')
        assert not p.is_visible('#turn')
        p.wait_for_timeout(2700)
        p.screenshot(path=ROOT/'build/alpine-cabin.png')
        p.keyboard.press('h')
        p.click('#settings');p.select_option('#lens','cover');p.click('#closeSettings')
        p.wait_for_selector('#laneState:text("未锁定")')
        p.wait_for_timeout(550)
        p.click('#settings')
        with p.expect_download() as dl:p.click('#save')
        data=json.loads(dl.value.path().read_bytes())
        assert any(t[-1] for t in data['ticks']) and not any(t[-1] for t in data['ticks'][-4:])
        assert any(f['lineScore']>.64 for f in data['vision'])
        assert not data['contacts'] and not errors,errors
        print('Cockpit, optical steering and real-time fallback passed.')
        browser.close()


if __name__=='__main__':
    run()

