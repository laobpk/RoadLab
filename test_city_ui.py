"""Temporary local service and isolated storage for live batch UI tests."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,threading,tempfile,server,city_runs
from unittest.mock import patch

def run():
    with tempfile.TemporaryDirectory() as tmp,patch.object(server,'ROOT',Path(tmp)),patch.object(city_runs,'STORE',Path(tmp)/'build/city'),server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler) as srv:
        url='http://127.0.0.1:'+str(srv.server_port)
        server.URL=url
        threading.Thread(target=srv.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                b=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
                p=b.new_page(viewport=dict(width=1440,height=900))
                p.set_default_timeout(12000)
                errors=[]
                p.on('pageerror',lambda e:errors.append(str(e)))
                p.goto(url+'/city.html')
                p.wait_for_selector('#empty')
                def start(n):
                    p.click('#open');p.fill('#start','1000');p.fill('#amount',str(n));p.click('#submit')
                start(12);p.wait_for_selector('#velocity:not(:empty)')
                assert len(p.locator('#summary button').all())==5
                p.click('[data-tag=all]')
                for kind,name in zip(city_runs.TYPES,['行人横穿','电动车过街','路口红灯','路侧开门','急切入','匝道汇入','施工改道']):
                    p.select_option('#kind',kind)
                    p.wait_for_function("name=>document.querySelector('#title').innerText.includes(name)",arg=name)
                p.click('#b');p.click('[data-view=driver]');p.click('[data-view=top]');p.click('[data-view=chase]')
                p.click('#rerun');p.wait_for_selector('#rerun:text("摘要一致")')
                p.click('#events button:enabled')
                n=p.input_value('#time');p.click('#play');p.wait_for_timeout(600);p.click('#play')
                assert p.input_value('#time')!=n
                for name in ['csv','save']:
                    with p.expect_download() as item:p.click('#'+name)
                    raw=item.value.path().read_bytes()
                    if name=='csv':assert len(raw.splitlines())==85
                    else:assert json.loads(raw)['cfg']['kind']=='work'
                p.set_viewport_size(dict(width=390,height=844))
                assert p.evaluate('document.documentElement.scrollWidth<=390')
                p.set_viewport_size(dict(width=1440,height=900))
                start(260);p.wait_for_selector('#progress');p.click('#pause');p.wait_for_selector('#resume')
                p.click('#resume');p.wait_for_selector('#progress');p.wait_for_selector('#progress',state='hidden',timeout=60000)
                p.wait_for_selector('#summary b:text("1,820")')
                assert p.is_hidden('#alert'),p.inner_text('#alert')
                assert not errors,errors
                b.close()
                print('UI: seven scenarios, replay, export, mobile layout, pause/resume passed')
        finally:srv.shutdown()

if __name__=='__main__':run()
