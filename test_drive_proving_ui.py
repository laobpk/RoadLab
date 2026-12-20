"""Local 3D handling and overtaking trials. No OS device, no playback."""
import json
from playwright.sync_api import sync_playwright
from drive_package import BUILD,OUTPUT
from server import URL
OUT=BUILD/'proving'

def check(browser,offline):
    p=browser.new_page(viewport=dict(width=1440,height=900))
    p.set_default_timeout(20000)
    errors=[]
    p.on('pageerror',lambda x:errors.append(str(x)))
    p.on('console',lambda x:errors.append(x.text[:600]) if x.type=='error' else None)
    p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    p.goto((OUTPUT.as_uri() if offline else URL+'/drive.html?v=18')+'#grip')
    click,key=p.click,p.keyboard.press
    def snap(name):
        if not offline:
            p.mouse.move(2,1)
            p.screenshot(path=OUT/(name+'.jpg'),quality=93)
    def save(name):
        with p.expect_download() as event:
            click(name)
        return json.loads(event.value.path().read_text(encoding='utf8'))
    try:
        p.wait_for_selector('#proving[open]')
        p.wait_for_function("()=>document.querySelector('[data-pf-kmh]').textContent.length>0")
        snap('grip')
        print('table',p.inner_text('.pf-table'))
        std=save('[data-pf-save]')
        assert std['runs'][0]['stats']['peakSlip'] < std['runs'][1]['stats']['peakSlip']
        for w,h in [(320,720),(390,850),(768,960),(875,640),(1024,740),(1440,900)]:
            p.set_viewport_size(dict(width=w,height=h))
            if w==390:snap('narrow')
            diff=p.evaluate("()=>[document.querySelector('#proving'),document.querySelector('header')].map(d=>d.scrollWidth-d.clientWidth)")
            assert max(diff)<=1,(w,diff)
        click('[data-car="1"]')
        p.locator('[data-pf-time]').fill('207')
        snap('spin')
        key('c')
        snap('aerial')
        click('[data-pf-play]')
        p.wait_for_function("()=>+document.querySelector('[data-pf-time]').value>220")
        click('[data-pf-play]')
        p.select_option('[data-pf-wet]','0')
        p.select_option('[data-pf-speed]','60')
        click('[data-pf-reset]')
        click('[data-car="0"]')
        key('c')
        click('[data-pf-drive]')
        p.wait_for_selector('[data-pf-ready]',state='hidden')
        p.keyboard.down('d')
        p.wait_for_function("()=>+document.querySelector('[data-pf-time]').value>=37")
        p.keyboard.up('d')
        p.keyboard.down('a')
        p.wait_for_function("()=>+document.querySelector('[data-pf-time]').value>=115")
        p.keyboard.up('a')
        snap('drive')
        p.wait_for_selector('[data-pf-save]:enabled')
        data=save('[data-pf-save]')
        a,b=data['runs']
        assert data['player'] and len(a['frames'])==421 and a['speed']==60
        assert all(x['input']==y['input'] for x,y in zip(a['frames'],b['frames']))
        assert any(f['input']['steer']<0 for f in a['frames'])
        assert any(f['input']['steer']>0 for f in a['frames'])
        click('[data-pf-pass]')
        snap('passing')
        click('[data-ot-start]')
        p.wait_for_selector('#passHud')
        p.wait_for_function("()=>document.querySelector('#time').innerText>='00:01'")
        snap('wait')
        p.locator('#rate').evaluate("r=>r.value='4'")
        p.wait_for_function("()=>document.querySelector('#time').innerText>='00:10'")
        snap('pass')
        p.wait_for_selector('[data-ot-verdict]')
        snap('passed')
        report=save('[data-ot-save]')
        assert report['success'] and not report['contacts'],report['events']
        print(report['events'])
        assert report['events'][0]['phase']=='waiting'
        click('[data-ot-fast]')
        click('[data-ot-start]')
        p.wait_for_selector('#passHud')
        p.locator('#rate').evaluate("r=>r.value='4'")
        p.wait_for_selector('[data-ot-verdict]')
        open_lane=save('[data-ot-save]')
        assert open_lane['success'] and open_lane['at']<report['at']
        click('[data-ot-start]')
        p.wait_for_selector('#passHud')
        key('f')
        p.wait_for_function("()=>document.querySelector('#driver').textContent.includes('人工')")
        key('n')
        p.wait_for_selector('#passHud',state='hidden')
        assert p.input_value('#rate')=='1'
        key('o')
        p.wait_for_selector('#passLab')
        key('Escape')
        key('l')
        p.wait_for_selector('#proving')
        key('Escape')
        p.wait_for_selector('#proving',state='hidden')
        assert not errors,errors
        print('OK','offline' if offline else 'localhost',open_lane['at'],report['at'])
    except Exception:
        print('browser errors',errors)
        snap('error')
        raise
    finally:
        p.close()

if __name__=='__main__':
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        check(b,False)
        check(b,True)
        b.close()

