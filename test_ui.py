"""Start the loopback server before running. Requires Playwright and Edge."""
import json
from playwright.sync_api import sync_playwright
from engine import ROOT,PROFILES,simulate,report
from server import URL
from to_recorder import convert

with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
    w=browser.new_page(viewport=dict(width=1440,height=900))
    errors=[]
    w.on('pageerror',lambda e:errors.append(str(e)))
    w.set_default_timeout(7000)
    w.goto(URL)
    w.wait_for_selector('#metrics b')
    def wait(expr):
        for _ in range(100):
            if w.evaluate(expr): return
            w.wait_for_timeout(60)
        raise AssertionError((expr,errors,w.inner_text('#notice')))
    def seek(t):
        w.locator('#seek').evaluate('(el,v)=>{el.value=v;el.dispatchEvent(new Event("input"))}',t)
    def shot(name):
        w.wait_for_timeout(180)
        w.screenshot(path=ROOT/'build'/(name+'.png'))
    shot('home')
    seek(4.5)
    shot('preview')
    w.click('#next')
    assert w.inner_text('#clock').startswith('4.52')
    w.keyboard.press('c')
    w.keyboard.press('c')
    assert w.locator('#views .active').first.inner_text()=='俯视'
    w.keyboard.down('s')
    wait("document.querySelector('#badge').textContent==='手动驾驶'")
    w.wait_for_timeout(350)
    w.keyboard.up('s')
    w.click('#auto')
    wait("document.querySelector('#badge').textContent==='算法驾驶'")
    w.keyboard.press('Space')
    with w.expect_download() as dl: w.click('#export')
    run=json.loads(dl.value.path().read_bytes())
    assert run['rep']==report(simulate(run['cfg']))
    assert len(run['cfg']['keys'])>=3
    assert run['intents'][1]['timestampNs']==20000000
    sample=ROOT/'build/simulated.local.jsonl'
    sample.write_text(''.join(json.dumps(r)+'\n' for r in convert(run['cfg'],run['frames'])))
    w.click('nav button:nth-child(2)')
    wait("document.querySelector('video').readyState>=2")
    w.select_option('#record','night')
    seek(12)
    wait("Math.abs(document.querySelector('video').currentTime-72)<.1 && !document.querySelector('video').seeking")
    w.set_input_files('#import',str(sample))
    wait("document.querySelector('#record').value==='local'")
    seek(2.5)
    assert w.locator('.metric b').first.inner_text()=='1'
    w.set_input_files('#import',str(PROFILES['flip']))
    wait("document.querySelectorAll('.metric b')[3].textContent==='58'")
    w.click('#worst')
    assert float(w.input_value('#seek'))>0
    seek(3)
    w.click('#inject')
    w.wait_for_selector('#scene:visible')
    assert w.input_value('#profile')=='custom'
    w.click('nav button:nth-child(3)')
    w.wait_for_selector('#table button')
    w.locator('#table button').nth(10).click()
    wait("document.querySelector('#clock').textContent.includes('6.70 s')")
    seek(6.7)
    assert '碰撞' in w.inner_text('#notice')
    w.locator('#table button').nth(11).click()
    assert 'MetaDrive' in w.inner_text('#model')
    assert w.inner_text('#clock').startswith('6.70')
    seek(6.7)
    w.keyboard.press('c')
    shot('compare')
    w.click('nav button:first-child')
    w.select_option('#scenario','brake')
    w.select_option('#profile','gap')
    wait("document.querySelector('#clock').textContent.includes('6.70 s')")
    w.set_viewport_size(dict(width=1280,height=720))
    shot('small')
    assert not errors,errors
    print('Interactive UI, branching, export, video, import, time injection, comparison passed')
    browser.close()

