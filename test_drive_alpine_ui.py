"""Check live route switching, manual override, dynamic navigation and an exported loop."""
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL
import json,sys


def run():
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='msedge', args=['--enable-unsafe-swiftshader'])
        p = b.new_page(viewport=dict(width=1440,height=864))
        p.set_default_timeout(18000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
        p.add_init_script("""const nextFrame=requestAnimationFrame.bind(window);
            window.requestAnimationFrame = cb=>nextFrame(t=>cb(t*30))""")
        def snap(name):
            p.screenshot(path=ROOT/('build/alpine-'+name+'.png'))
        def reach(selector,value):
            for _ in range(160):
                if float(p.inner_text(selector).split()[0])>=value:return
                p.wait_for_timeout(65)
            raise AssertionError((selector,p.inner_text(selector),value,errors))
        def choose(key):
            p.click('#trips')
            p.click('[data-journey="'+key+'"]')
            p.wait_for_selector('#journeys',state='hidden')
        def rate(v,quality='1'):
            p.click('#settings')
            p.select_option('#rate',v)
            p.select_option('#quality',quality)
            p.click('#closeSettings')
        p.goto(URL+'/drive.html#loop')
        p.wait_for_selector('#load',state='hidden')
        p.wait_for_selector('#topography')
        p.click('#trips');p.wait_for_selector('#routes button')
        assert p.evaluate('[...document.querySelectorAll("#routes img")].every(img=>img.naturalWidth>0)')
        snap('routes')
        p.check('#solo')
        p.click('[data-journey="mountain"]')
        p.wait_for_selector('#driver:text("人工驾驶")')
        p.keyboard.down('w')
        reach('#speed',19)
        p.keyboard.up('w')
        p.keyboard.press('f');p.wait_for_selector('#driver:text("智驾中")')
        p.click('#nav');p.wait_for_selector('#atlas [data-node="33"]')
        p.click('[data-node="33"]')
        assert p.inner_text('#chosen')=='望海大桥'
        snap('map');p.click('#go')
        p.wait_for_selector('#destination:text("望海大桥")')
        p.select_option('#sky','day')
        reach('#distance',.16)
        snap('mountain')
        p.click('#trips');p.uncheck('#solo')
        p.click('[data-journey="highway"]')
        p.wait_for_selector('#destination:text("白帆出口")')
        rate('4')
        reach('#distance',.46)
        snap('merge')
        reach('#speed',110)
        snap('highway')
        p.select_option('#sky','sunset')
        choose('bridge')
        reach('#distance',.34)
        snap('bridge')
        p.keyboard.press('c')
        p.wait_for_timeout(250)
        snap('driver')
        with p.expect_download() as info:
            p.click('#settings')
            p.click('#save')
        result=json.loads(info.value.path().read_bytes())
        assert result['expedition']=='bridge' and max(t[11] for t in result['ticks'])>35
        p.click('#closeSettings')
        p.set_viewport_size(dict(width=390,height=844))
        p.click('#trips');snap('mobile')
        assert p.evaluate('document.documentElement.scrollWidth<=390')
        p.click('[data-journey="reverse"]')
        p.wait_for_selector('#destination:text("北山观景台")')
        assert not errors,errors
        print('Manual, navigation, 6 covers, highway, bridge, export, narrow screen passed.',flush=True)
        if '--full' in sys.argv:
            p.set_viewport_size(dict(width=1000,height=660))
            rate('4','.72')
            choose('loop')
            p.wait_for_selector('#decision:text("已到达")', timeout=160000)
            p.click('#settings')
            with p.expect_download() as info:p.click('#save')
            data=json.loads(info.value.path().read_bytes())
            assert not data['contacts'] and not data['redCrossings'] and data['changes']==4
            assert 10600<data['meters']<10630
            assert all(t[7] for t in data['ticks']) and not errors, errors
            (ROOT/'build/drive-loop-ui.json').write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
            print('WebGL tour complete',data['meters'],data['changes'])
        b.close()


if __name__=='__main__':
    run()

