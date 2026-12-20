"""Live test of navigation, manual takeover, virtual standard controller, fitting and local inference."""
import json
from playwright.sync_api import sync_playwright
from server import URL
from engine import ROOT

def run():
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        p=b.new_page(viewport={'width':1440,'height':900})
        p.set_default_timeout(14000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("""window.mock={id:'RoadLab Test',mapping:'standard',connected:true,axes:[0,0],
         buttons:Array.from({length:10},()=>({value:0}))};
         Object.defineProperty(navigator,'getGamepads',{value:()=>[window.mock]})""")
        p.goto(URL+'/drive.html')
        p.wait_for_selector('#load',state='hidden')
        for _ in range(60):
            if int(p.inner_text('#speed'))>8:break
            p.wait_for_timeout(100)
        assert int(p.inner_text('#speed'))>8
        p.click('#vision');p.wait_for_selector('#inference:text("YOLOX")')
        p.check('#assist')
        p.screenshot(path=ROOT/'build/drive-ui.png')
        p.keyboard.press('m');p.wait_for_selector('#map')
        before=p.inner_text('#time')
        p.click('[data-node="5"]')
        assert p.inner_text('#chosen')=='白帆湾'
        p.wait_for_timeout(520)
        assert p.inner_text('#time')==before
        p.screenshot(path=ROOT/'build/drive-map.png')
        p.click('#go')
        p.wait_for_selector('#destination:text("白帆湾")')
        p.click('#vision')
        p.click('#wheel');p.wait_for_selector('dialog[open] [data-devices]')
        p.evaluate('mock.axes[0]=0.65;mock.buttons[7].value=.75')
        p.wait_for_timeout(300)
        assert float(p.inner_text('[data-value=steer]').strip('%'))>40
        p.screenshot(path=ROOT/'build/drive-wheel-test.png')
        p.evaluate('mock.axes[0]=0;mock.buttons[7].value=0')
        p.click('[data-save]')
        p.wait_for_selector('dialog[open]',state='hidden')
        p.wait_for_timeout(250)
        p.evaluate("mock.buttons[7].value=.72")
        p.wait_for_selector('#driver:text("人工")')
        p.wait_for_timeout(2500)
        p.evaluate('mock.buttons[7].value=0')
        p.click('#style')
        assert p.is_enabled('[data-apply]'),p.inner_text('[data-metrics]')
        p.click('[data-trial]')
        p.wait_for_selector('[data-comparison] tbody tr:nth-child(2)')
        assert p.locator('[data-comparison] tbody tr').count()==2
        assert '超时' not in p.inner_text('[data-comparison]')
        assert len(set(p.locator('[data-comparison] td:nth-child(3)').all_inner_texts()))==2
        p.screenshot(path=ROOT/'build/drive-compare-test.png')
        p.click('[data-apply]')
        p.screenshot(path=ROOT/'build/drive-style-test.png')
        with p.expect_download() as download:p.click('[data-export]')
        data=json.loads(download.value.path().read_bytes())
        assert len(data['rows'])>=6
        p.click('dialog[open] [data-close]')
        p.keyboard.press('f');p.wait_for_selector('#driver:text("智驾")')
        p.keyboard.down('s');p.wait_for_selector('#driver:text("人工")');p.keyboard.up('s')
        p.keyboard.press('r');p.keyboard.press('f')
        p.wait_for_selector('#driver:text("智驾")')
        for mode in ['day','rain','night','wetnight','sunset']:
            p.select_option('#sky',mode);p.keyboard.press('c')
            p.wait_for_timeout(150)
        p.keyboard.press('p');p.wait_for_selector('#veil')
        p.click('#resume')
        p.click('#settings')
        with p.expect_download() as session:p.click('#save')
        trip=json.loads(session.value.path().read_bytes())
        assert trip['vision'] and trip['ticks'] and trip['route'][-1]==5
        p.select_option('#density','0')
        p.select_option('#rate','4')
        p.check('#sound')
        p.click('#closeSettings')
        p.wait_for_selector('#driver:text("智驾")')
        p.click('#nav');p.click('#tour')
        p.wait_for_selector('#routeName:text("巡游 1/8")')
        p.click('#nav');p.click('[data-node="8"]');p.click('#go')
        p.wait_for_selector('#routeName:text("前往 云溪公园")')
        p.set_viewport_size(dict(width=390,height=844))
        p.wait_for_timeout(250)
        assert p.evaluate('document.documentElement.scrollWidth<=390')
        assert not errors,errors
        print('Drive UI, wheel mock, profile, route export, manual controls, camera and weather passed')
        b.close()
if __name__=='__main__':run()
