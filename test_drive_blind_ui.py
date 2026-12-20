"""Exercise the real driver view, automatic comparison, manual replay and persistence."""
from playwright.sync_api import sync_playwright
from drive_package import BUILD,OUTPUT
from server import URL
import json

OUT=BUILD/'blind'
def check(browser,offline):
    p=browser.new_page(viewport=dict(width=1440,height=900))
    p.set_default_timeout(19000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(e.stack))
    p.on('console',lambda m:errors.append(m.text[:240]) if m.type=='error' else None)
    p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    p.goto((OUTPUT.as_uri() if offline else URL+'/drive.html?v=191')+'#blind')
    click,key=p.click,p.keyboard.press
    def bz(k):
        return '[data-bz-'+k+']'
    def lab():
        p.wait_for_selector('#blindLab[open]')
        p.wait_for_function("()=>document.querySelector('[data-bz-kmh]').textContent.length>0")
    def fast():
        p.locator('#rate').evaluate("r=>r.value='4'")
    def snap(name):
        if not offline:
            p.mouse.move(1,1)
            p.screenshot(path=OUT/(name+'.jpg'),quality=94)
    def save():
        with p.expect_download() as ev:
            click(bz('save'))
        return json.loads(ev.value.path().read_text(encoding='utf8'))
    try:
        lab()
        snap('home191')
        assert '2025' in p.inner_text(bz('info'))
        data=save()
        assert data['runs'][0]['stats']['passed'] and data['runs'][1]['stats']['contacts']==1
        click(bz('ready'))
        assert p.inner_text(bz('gas'))==p.inner_text(bz('brake'))=='0%'
        assert '备刹' in p.inner_text(bz('status'))
        click('.bz-math summary')
        assert '0.45' in p.inner_text(bz('math'))
        click('.bz-math summary')
        for w,h in [(320,700),(390,844),(770,760),(910,710),(1280,720),(1440,900)]:
            p.set_viewport_size(dict(width=w,height=h))
            assert p.locator('#blindLab').evaluate("d=>d.scrollWidth<=d.clientWidth+1"),w
            if w==390:snap('phone')
        click(bz('seen'));key('c');snap('eye')
        assert '前视' in p.inner_text(bz('camera'))
        key('c');click(bz('track'));snap('above')
        key('c')
        click('[data-run="1"]');click(bz('end'))
        assert '接触' in p.inner_text(bz('explain'))
        click('[data-kind="empty"]')
        assert '备刹' in p.inner_text(bz('explain')) and p.is_disabled(bz('seen'))
        assert '多用' not in p.inner_text(bz('explain'))
        click(bz('clear'));snap('empty191')
        assert float(p.inner_text(bz('kmh'))) < 4.0
        p.select_option(bz('sight'),'open');snap('clear191')
        assert p.is_disabled(bz('ready')) and p.is_disabled(bz('clear'))
        assert p.inner_text(bz('kmh'))=='50.0'
        assert save()['runs'][0]['stats']['firstBrake'] is None
        p.select_option(bz('sight'),'van')
        click('[data-kind="ped"]');p.select_option(bz('delay'),'4')
        assert '等待' in p.inner_text(bz('explain'))
        assert any(f['v']<.01 and f['room']>1.3 for f in save()['runs'][0]['frames'])
        snap('waiting191')
        click('[data-kind="bike"]');p.select_option(bz('speed'),'60')
        p.select_option(bz('delay'),'0.55');click(bz('wet'))
        snap('bike')
        click(bz('play'));p.wait_for_function("()=>+document.querySelector('[data-bz-time]').value>198")
        click(bz('play'));assert '播放' in p.inner_text(bz('play'))
        click('[data-kind="ped"]');p.select_option(bz('speed'),'50');p.select_option(bz('delay'),'0');click(bz('wet'))
        click(bz('auto'))
        p.wait_for_selector('#blindHud');assert p.is_hidden('#mapBtn') and p.is_hidden('#mergeHud')
        p.wait_for_function("()=>document.querySelector('#time').textContent>='00:02'")
        snap('drive')
        fast();lab()
        run=save()['runs'][0]
        assert run['frames']==data['runs'][0]['frames'],(run['stats'],data['runs'][0]['stats'])
        click('[data-run="1"]');click(bz('auto'));fast();lab()
        assert save()['runs'][1]['frames']==data['runs'][1]['frames']
        click(bz('human'));p.wait_for_selector('#mergeReady')
        assert '50 km/h' in p.inner_text('#mergeReady')
        p.wait_for_selector('#mergeReady',state='hidden')
        p.keyboard.down('s')
        p.wait_for_function("()=>+document.querySelector('#speed').textContent<=3")
        p.keyboard.up('s');fast();lab()
        p.wait_for_selector(bz('load'))
        hist=save()['runs'][2]
        assert not hist['stats']['contacts'] and hist['stats']['manual']
        assert hist['stats']['passed'] is None and hist['stats']['firstBrake']<1.4
        assert hist['stats']['pedals']['firstLift'] is None
        assert hist['stats']['pedals']['firstBrake']==hist['stats']['firstBrake']
        assert '已停等' in p.inner_text('[data-run="2"]')
        assert p.is_disabled(bz('ready')) and '无法判断' in p.inner_text(bz('explain'))
        assert any(f['brake']>.95 for f in hist['frames'])
        snap('manual')
        p.goto((OUTPUT.as_uri() if offline else URL+'/drive.html?v=191')+'#blind')
        p.reload()
        lab();click(bz('load'));assert save()['runs'][2]==hist
        click(bz('quiz'));p.wait_for_selector('#mergeReady')
        assert '人工盲测' in p.inner_text('#blindHud')
        for i in range(3):
            key('c')
            assert any(s in p.inner_text('#cam') for s in ('前视','座舱'))
        key('Escape');p.wait_for_selector('#blindHud',state='hidden')
        key('x');lab();click(bz('delete'));click(bz('delete'))
        p.wait_for_selector(bz('load'),state='hidden')
        # A real press, release, idle interval and brake must be distinct
        # from having started the run with neither pedal depressed.
        click('[data-kind="empty"]');click(bz('human'))
        p.wait_for_selector('#mergeReady')
        p.wait_for_selector('#mergeReady',state='hidden')
        p.keyboard.down('w')
        p.wait_for_function("()=>document.querySelector('#blindHud output').textContent.includes('给油中')")
        p.keyboard.up('w')
        p.wait_for_function("()=>document.querySelector('#blindHud output').textContent.includes('两踏板松开')")
        p.keyboard.down('s')
        p.wait_for_function("()=>+document.querySelector('#speed').textContent<=3")
        p.keyboard.up('s');fast();lab()
        p.wait_for_selector(bz('load'))
        measured=save()['runs'][2]
        trace=measured['stats']['pedals']
        assert 0<trace['firstLift']<trace['firstBrake'] and trace['brakeGap']>0
        assert '间隔' in p.inner_text(bz('explain'))
        click(bz('ready'))
        assert p.inner_text(bz('gas'))==p.inner_text(bz('brake'))=='0%'
        snap('pedals191')
        click(bz('close'));click('#trips');click('#blindTrip');lab()
        click(bz('close'));key('l');click('[data-pf-blind]');lab()
        key('Escape');p.wait_for_selector('#blindLab',state='hidden')
        assert not errors,errors
        print('PASS','offline' if offline else 'online',run['stats'],hist['stats'])
    except Exception:
        print(errors[:3],p.locator('body').inner_text()[-520:])
        snap('error')
        raise
    finally:p.close()

if __name__=='__main__':
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        check(b,False);check(b,True);b.close()

