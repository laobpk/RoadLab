"""Exercise the live and self-contained merge labs without a controller or audio."""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright,expect
from drive_package import OUTPUT, BUILD
from server import URL

OUT=BUILD/'merge'

def run(browser,offline):
    page=browser.new_page(viewport=dict(width=1440,height=900))
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('requestfailed',lambda r:errors.append(r.url[:80]))
    page.on('console',lambda m:print('browser',m.text[:180]) if m.type=='error' else None)
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    page.set_default_timeout(18000)
    click,key=page.click,page.keyboard.press
    page.goto((OUTPUT.as_uri() if offline else URL+'/drive.html?v=17')+'#merge')
    def snap(name):
        if not offline:
            page.mouse.move(1,1)
            page.screenshot(path=OUT/(name+'.jpg'),quality=93)
    def save():
        with page.expect_download() as ref:
            click('[data-db-save]')
        return json.loads(ref.value.path().read_text(encoding='utf8'))
    def faster():
        page.locator('#rate').evaluate("r=>r.value='4'")
    try:
        page.wait_for_selector('#mergeLab[open]')
        page.wait_for_function("()=>document.querySelector('[data-ml-time]').textContent.length>0")
        snap('lab')
        assert '2025' in page.inner_text('[data-ml-model]')
        for w,h in [(390,844),(320,680),(700,520),(1024,720),(1440,900)]:
            page.set_viewport_size(dict(width=w,height=h))
            if w==390:snap('mobile')
            sizes=page.evaluate("""()=>[document.getElementById('mergeLab'),document.querySelector('header')].map(d=>d.scrollWidth-d.clientWidth)""")
            assert max(sizes)<=1,(w,sizes)
        click('[data-ml-start]')
        page.wait_for_selector('#mergeHud')
        page.wait_for_function("()=>document.querySelector('#time').textContent>='00:02'")
        snap('live')
        faster()
        page.wait_for_selector('#debrief[open]')
        snap('review')
        result=save()
        assert result['mode']=='predict' and len(result['runs'])==2
        assert 'manual' not in result
        run,baseline=result['runs']
        assert len(run['frames'])==141 and run['frames'][-1]['t']==14
        assert run['stats']['minGap']>baseline['stats']['minGap']>0 and not run['stats']['contact']
        for a,b in zip(run['frames'],baseline['frames']):
            assert abs((a['s']+a['x'])-(b['s']+b['x']))<1e-6
        print('Default run',run['stats'],baseline['stats'])
        click('[data-db-retry]')
        page.wait_for_selector('#mergeHud')
        page.wait_for_function("()=>document.querySelector('#time').textContent>='00:01'")
        key('f')
        expect(page.locator('#driver')).to_have_text('人工驾驶')
        key('n')
        page.wait_for_selector('#mergeHud',state='hidden')
        assert page.input_value('#rate')=='1'
        assert page.inner_text('#driver')=='智驾中'
        key('p')
        before=page.inner_text('#distance')
        key('n')
        click('[data-case=silent]')
        click('[data-pilot=human]')
        click('[data-wet="1"]')
        page.locator('#mergeLab input[type=range]').fill('50')
        click('[data-ml-start]')
        assert page.input_value('#sky')=='rain'
        key('s')
        page.wait_for_function("()=>document.querySelector('#time').textContent>='00:01'")
        key('f')
        faster()
        page.wait_for_selector('#debrief[open]')
        result=save()
        assert result['mode']=='mixed' and len(result['runs'])==3
        assert 0<len(result['manual']['samples'])<840
        assert result['config']['gap']==50 and result['config']['caseId']=='silent' and result['config']['wet']
        click('[data-db-exit]')
        click('[data-ml-close]')
        assert page.inner_text('#distance')==before
        assert page.input_value('#sky')=='sunset'
        assert page.is_visible('#veil')
        click('#resume')
        page.evaluate("()=>location.hash='loop'")
        page.wait_for_function("()=>location.hash==='#loop'")
        click('#trips')
        click('#mergeTrip')
        page.wait_for_selector('#mergeLab[open]')
        if not offline:
            click('[data-ml-learn]')
            click('[data-ml-blind]')
            page.wait_for_selector('#mergeReady')
            assert '人工盲测' in page.inner_text('#mergeHud')
            assert page.inner_text('#mergeHud output')==''
            faster()
            page.wait_for_selector('#debrief[open]')
            blind=save()
            assert blind['config']['blind'] and blind['mode']=='human'
            assert blind['manual']['hz']==60 and len(blind['manual']['samples'])==840
            assert len(blind['runs'])==3
            page.set_viewport_size(dict(width=320,height=720))
            assert page.evaluate("()=>document.querySelector('#debrief').scrollWidth<=document.querySelector('#debrief').clientWidth+1")
            page.set_viewport_size(dict(width=1360,height=820))
            click('[data-db-another]')
            page.wait_for_selector('#mergeReady')
            key('n')
            key('n')
            click('[data-wet="0"]')
            click('[data-case=decisive]')
            page.locator('#mergeLab input[type=range]').fill('44')
            click('[data-ml-start]')
            page.wait_for_function("()=>parseFloat(document.querySelector('#mergeHud span').textContent)>=2.1")
            page.keyboard.down('s')
            page.wait_for_function("()=>parseFloat(document.querySelector('#mergeHud span').textContent)>=2.9")
            page.keyboard.up('s')
            faster()
            page.wait_for_selector('#debrief[open]')
            expect(page.locator('[data-db-learn]')).to_contain_text('已计入人工样本')
            manual=save()['manual']
            assert max(row[manual['columns'].index('brakeInput')] for row in manual['samples'])==1
            snap('manual')
            click('[data-db-exit]')
            assert len(page.evaluate("JSON.parse(localStorage.getItem('roadlab.merge.leads.1'))"))==1
            click('[data-ml-forget]')
            assert page.evaluate("JSON.parse(localStorage.getItem('roadlab.merge.leads.1'))")==[]
        key('Escape')
        page.wait_for_selector('#mergeLab',state='hidden')
        assert not errors,errors
        print('OK', 'offline' if offline else 'live', 'setup, vehicle, HUD, replay, takeover, world resume')
    except Exception:
        print(errors,page.locator('#boot').inner_text())
        snap('error')
        raise
    finally:
        page.close()

if __name__=='__main__':
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        run(b,False)
        run(b,True)
        b.close()

