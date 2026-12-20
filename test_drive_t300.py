"""Exercise the T300 wizard with synthetic HID reports and browser pads only."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
BUILD = ROOT / 'build'
ORIGIN = 'http://127.0.0.1:8181/'
FILE = (WEB / 'drive.html').as_uri()
SHELL = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="drive.css">
<body><script type="module">import {createInput} from './drive_input.js';
window.io=createInput();</script></body></html>"""
MOCK = """
window.devices=[];
Object.defineProperty(navigator,'getGamepads',{value:()=>devices});
window.pad=(id,axes,mapping='')=>({id,axes,mapping,connected:true,
 buttons:Array.from({length:13},()=>({value:0,pressed:false}))});
window.hid=pad('Thrustmaster T300RS · HID X Y Rz Slider',[.23,1,1,1]);
window.online=true;
window.polls=0;
window.invalidRequest=false;
window.fetch=async (url,options)=>{
 if(url!=='/drive/wheel'||options.method!=='POST'||options.mode!=='same-origin'||options.body!=='{}'){
  invalidRequest=true;throw Error('Unexpected controller request');
 }
 polls++;
 if(polls<=2)return new Response(JSON.stringify({status:'waiting',message:'等待首帧',pads:[]}));
 return new Response(JSON.stringify(online
  ?{status:'ok',message:'已连接 T300RS',pads:[hid]}
  :{status:'empty',message:'设备已断开',pads:[]}),{headers:{'Content-Type':'application/json'}});
};
"""


def serve(route):
    name = route.request.url.removeprefix(ORIGIN)
    if route.request.url==FILE:
        # Keep the file: origin and supply all module responses from fixtures.
        html=SHELL.replace('<meta charset','<base href="'+ORIGIN+'"><meta charset')
        route.fulfill(content_type='text/html',body=html)
    elif not name:
        route.fulfill(content_type='text/html', body=SHELL)
    elif '/' not in name and name.endswith(('.css', '.js')) and (WEB / name).is_file():
        mime = 'text/css' if name.endswith('.css') else 'text/javascript'
        route.fulfill(content_type=mime, path=WEB / name,headers={'Access-Control-Allow-Origin':'*'})
    else:
        route.abort()


def run():
    BUILD.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True, args=['--mute-audio'])
        page = browser.new_page(viewport={'width': 1440, 'height': 900}, service_workers='block')
        page.set_default_timeout(5500)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', serve)
        page.add_init_script(MOCK)
        page.goto(ORIGIN)
        ev = page.evaluate
        wait = page.wait_for_function
        save = page.locator('[data-save]')
        panel = page.locator('[data-t300]')

        def stage(step, returning=False):
            flag = str(returning).lower()
            page.wait_for_selector(f'[data-t300][data-t-step="{step}"][data-t-return="{flag}"]')

        def held(step):
            # Wait longer than a stable endpoint capture, then verify no advance.
            page.wait_for_timeout(430)
            assert panel.get_attribute('data-t-step') == str(step)
            assert panel.get_attribute('data-t-return') == 'false'
            assert save.is_disabled()

        def report(axes):
            ev('a=>hid.axes=a', axes)

        def display(key, value):
            selector = '[data-angle]' if key == 'angle' else '[data-value='+key+']'
            wait('([s,v])=>document.querySelector(s).value===v', arg=[selector, value])

        def stopped():
            page.wait_for_timeout(60)  # allow the dialog's close event to complete
            count = ev('polls')
            page.wait_for_timeout(220)
            assert ev('polls===%d && !invalidRequest' % count)

        def stored(key, axes):
            cfg = ev('key=>JSON.parse(localStorage.getItem("roadlab.drive."+key))', key)
            assert cfg['mode'] == 't300' and cfg['rotation'] == 1080
            assert [json.loads(cfg[k]['src'])[2] for k in ('steer','gas','brake')] == axes
            return cfg

        # Opt-in, centre drift, a transient spike and two controls moving together.
        stopped()
        assert ev('polls') == 0
        ev('io.openT300()')
        page.wait_for_selector('[data-t-preset]')
        stage(0)
        page.wait_for_timeout(750)
        assert panel.get_attribute('data-t-step') == '0'
        assert ev('polls>0&&!localStorage["roadlab.drive.wheel.winmm"]')
        rest = [0, 1, 1, 1]
        report(rest)
        stage(1)
        report([-1,1,-1,1])
        held(1)
        report([-1,1,1,1])
        page.wait_for_timeout(100)
        report(rest)
        held(1)
        report([-1,1,1,1])
        stage(1, True)
        display('angle', '-540°')
        report(rest)
        stage(2)
        report([-1,1,1,1])  # repeating left cannot capture right
        held(2)
        display('angle', '-540°')
        report([.25,1,1,1])
        display('angle', '+135°')
        page.screenshot(path=BUILD/'drive-t300-guide.png')
        report([1,1,1,1])
        stage(2, True)
        display('angle', '+540°')
        report(rest)
        stage(3)
        report([0,1,-1,1])
        stage(3, True)
        display('gas', '100%')
        display('brake', '0%')
        assert ev('io.read().gas') == 0
        report(rest)
        stage(4)
        report([0,-1,1,1])
        stage(4, True)
        display('gas', '0%')
        display('brake', '100%')
        report(rest)
        stage(5)
        page.wait_for_selector('[data-save]:enabled')
        page.screenshot(path=BUILD/'drive-t300-review.png')
        report([0,1,-1,1])
        display('gas', '100%')
        assert save.is_disabled() and not ev('localStorage["roadlab.drive.wheel.winmm"]')
        report(rest)
        save.click()
        wait('!io.modal()')
        cfg = stored('wheel.winmm', [0,2,1])
        assert all((cfg[k]['lo'],cfg[k]['hi']) == (1,-1) for k in ('gas','brake'))

        # Do not read while neutral after closing. A pedal held on the very
        # first sample, or on reconnect, must not activate the car.
        report([0,1,-1,1])
        page.wait_for_timeout(120)
        assert ev('io.read().gas') == 0
        report(rest)
        page.wait_for_timeout(120)
        ev('io.read()')
        report([.5,1,-1,1])
        wait('io.read().gas===1')
        assert .45 < ev('io.read().steer') < .52
        assert ev('io.read().handwheelDeg') == 270
        ev('online=false')
        wait('!io.read().connected')
        ev('online=true')
        wait('io.read().connected')
        assert ev('io.read().gas') == 0
        assert not ev('invalidRequest')

        # A saved Windows binding survives reload. The startup steering offset
        # and a held pedal must each keep the restored binding disarmed.
        page.reload()
        wait('io.read().connected && io.wheelState().waitingNeutral')
        assert ev('io.wheelState().source') == 'windows'
        report([0,1,-1,1])
        page.wait_for_timeout(100)
        assert ev('io.read().gas===0&&io.wheelState().waitingNeutral')
        report(rest)
        wait('io.read().connected&&io.wheelState().armed')
        report([.5,1,-1,1])
        wait('io.read().gas===1&&io.read().handwheelDeg===270')

        # A known HID order can bypass capture, but never verification/save.
        ev('localStorage.clear()')
        page.reload()
        stopped()
        assert ev('polls') == 0
        ev('hid.axes=[0,-1,1,1];io.openT300()')
        page.click('[data-t-preset]')
        stage(5)
        display('brake', '100%')
        assert save.is_disabled()
        report(rest)
        page.wait_for_selector('[data-save]:enabled')
        page.click('[data-close]')
        wait('!io.modal()')
        stopped()
        assert not ev('localStorage["roadlab.drive.wheel.winmm"]')
        offset_rest = [-.0336,1,1,1]
        report(offset_rest)
        ev('io.openT300()')
        page.click('[data-t-preset]')
        stage(5)
        report([-.0336,1,-1,1])
        display('gas', '100%')
        display('brake', '0%')
        assert save.is_disabled()
        report(offset_rest)
        save.click()
        wait('!io.modal()')
        cfg = stored('wheel.winmm', [0,2,1])
        assert cfg['steer']['lo'] == -1 and cfg['steer']['hi'] == 1
        assert abs(cfg['steer']['mid']+.0336) < 1e-6
        assert all((cfg[k]['lo'],cfg[k]['hi']) == (1,-1) for k in ('gas','brake'))
        # Old builds saved the binding but no input source.
        ev('localStorage.removeItem("roadlab.drive.wheel.source")')
        page.reload()
        wait('io.read().connected&&io.wheelState().waitingNeutral')
        report(offset_rest)
        wait('io.read().handwheelDeg===0')
        ev('io.openT300()')
        page.click('[data-t-last]')
        stage(5)
        assert '上次标定' in page.inner_text('[data-t-map]')
        report(offset_rest)
        display('angle','0°')
        page.wait_for_selector('[data-save]:enabled')
        page.click('[data-close]')
        wait('!io.modal()')
        wait('io.read().connected&&io.wheelState().armed')

        # Browser controllers can report inverted axes in any order. A second
        # standard pad must not influence the named T300's measurements.
        # Reopen in the same task, before the first close event is delivered.
        # The previous trial source and animation loop must be discarded.
        ev("""devices=[pad('Gamepad',[.8,0],'standard'),pad('T300 RS GT',[1,0,-1,0])];
            io.openT300();
            document.querySelector('[data-source=browser]').click();
            document.querySelector('dialog[open]').close();
            io.openT300()""")
        page.wait_for_selector('[data-source=windows][aria-pressed=true]')
        page.click('[data-source=browser]')
        stage(1)
        stopped()
        assert page.is_hidden('[data-t-preset]')
        for i,axes in enumerate(([1,1,-1,0],[1,-1,-1,0],[1,0,1,0],[-1,0,-1,0]),1):
            ev('a=>{devices[0].axes[0]*=-1;devices[1].axes=a}', axes)
            stage(i,True)
            ev('devices[1].axes=[1,0,-1,0]')
            stage(i+1)
        page.set_viewport_size({'width':390,'height':844})
        page.wait_for_selector('[data-save]:enabled')
        assert page.locator('dialog[open] .ri-body').evaluate('el=>el.scrollWidth<=el.clientWidth')
        save.click()
        wait('!io.modal()')
        cfg = stored('wheel', [1,2,0])
        assert cfg['steer']['lo']==1 and cfg['steer']['hi']==-1
        ev('io.read()')
        assert ev('devices[1].axes=[1,-1,1,0];io.read()')['steer']==1
        page.wait_for_timeout(65)  # Allow queued dialog close events to finish before sampling again.
        assert ev('io.read().gas')==1 and ev('io.read().brake')==0
        assert ev('devices[1].axes=[-1,1,-1,0];io.read()')['steer']==-1
        assert ev('io.read().gas')==0 and ev('io.read().brake')==1
        stopped()
        page.reload()
        ev("devices=[pad('T300 RS GT',[1,0,-1,0])];io.read()")
        wait("io.wheelState().source==='browser'&&io.read().connected&&io.wheelState().armed")
        ev("io.openT300()")
        page.click('[data-t-last]')
        stage(5)
        assert page.is_hidden('[data-t-preset]')
        page.click('[data-close]')
        wait('!io.modal()')
        stopped()
        assert ev('polls')==0
        page.goto(FILE)
        assert ev('location.protocol')=='file:'
        ev("devices=[pad('T300 RS GT',[0,1,1,1])];io.openT300()")
        stage(1)
        assert page.is_disabled('[data-source=windows]') and page.is_hidden('[data-t-preset]')
        assert ev('polls')==0
        assert not errors, errors
        browser.close()
        print('Synthetic HID, 1080° calibration, pedal isolation, rearming and reordered browser axes passed')


if __name__=='__main__':
    run()
