"""Exercise browser calibration with synthetic pads. No physical device or server needed."""
from pathlib import Path
from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent / 'web'


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        page = browser.new_page(viewport=dict(width=1440, height=900))
        page.set_default_timeout(7000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))

        def route(r):
            name = r.request.url.rsplit('/', 1)[-1]
            if name == '':
                r.fulfill(content_type='text/html', body="""<!doctype html><meta charset="utf-8">
                <script type="module">import {createInput} from './drive_input.js';
                window.io=createInput();</script>""")
            elif name.endswith(('.js', '.css')) and (WEB / name).is_file():
                r.fulfill(path=WEB/name, content_type='application/javascript' if name.endswith('.js') else 'text/css')
            else:
                r.abort()
        page.route('**/*', route)
        page.add_init_script("""window.devices=[];Object.defineProperty(navigator,'getGamepads',{value:()=>devices});
        window.spawn=(id,mapping,axes)=>({id,mapping,axes,connected:true,
                         buttons:Array.from({length:10},()=>({value:0}))});""")
        page.goto('http://127.0.0.1:8181/')
        ev = page.evaluate
        assert not ev('io.read().connected')
        ev("devices=[spawn('virtual','standard',[0,0])];io.read()")
        pad = ev('devices[0].axes[0]=.65;devices[0].buttons[7].value=.75;io.read()')
        assert .4 < pad['steer'] < .65 and .68 < pad['gas'] < .8 and not pad['brake']
        ev("devices=[null,spawn('T300 RS GT','','')];devices[1].axes=[.2,1,0,0,-1];io.openWheel()")
        assert page.input_value('[data-preset]') == 't300'
        assert page.input_value('[data-tune=rotation]')=='1080'
        assert not page.input_value('[data-bind=steer]')  # device name must never imply axis numbers
        page.click('[data-wizard]')
        capture = lambda: page.click('[data-capture]')
        capture()
        capture()  # no movement should not be accepted
        assert page.inner_text('[data-number]') == '2 / 6'
        for axes in [[.2,1,0,.98,-1],[.2,1,0,-.92,-1],[.2,-1,0,0,-1],[.2,1,0,0,1],[.2,1,0,0,-1]]:
            ev('axes=>devices[1].axes=axes',axes)
            capture()
        assert page.is_hidden('[data-guide]')
        assert page.input_value('[data-bind=steer]').endswith('"a",3]')
        def tune(key, value):
            page.eval_on_selector('[data-tune='+key+']','(e,n)=>{e.value=n;e.dispatchEvent(new Event("input"))}',value)
        tune('rotation', 1080)
        tune('curve', 2)
        page.click('details:has([data-actions]) summary')
        page.select_option('[data-action=camera]',index=4)
        ev('devices[1].buttons[3].value=1;devices[1].axes[1]=-1')
        assert ev('io.read().gas') == 0
        page.click('[data-save]')
        page.wait_for_selector('dialog[open]',state='hidden')
        assert ev('io.read().gas') == 0  # wait for released pedals
        ev('devices[1].axes[1]=1;io.read()')
        assert not ev('io.read().actions')
        ev('devices[1].buttons[3].value=0;io.read()')
        pad=ev('devices[1].buttons[3].value=1;devices[1].axes=[.2,-1,0,-.46,0];io.read()')
        half=(.5-.012)/(1-.012)
        assert abs(pad['steer']-half**2)<1e-7 and pad['gas']==1 and .44 < pad['brake'] < .5
        assert pad['actions']==['camera'] and not ev('io.read().actions')
        # Older saved T300 mappings had a 900° reference even when the
        # hardware was set to 1080°. Keep that response until recalibration.
        ev("""let c=JSON.parse(localStorage['roadlab.drive.wheel']);
              delete c.range;localStorage['roadlab.drive.wheel']=JSON.stringify(c)""")
        page.reload()
        ev("devices=[spawn('T300 RS GT','',[.2,1,0,0,-1])];io.read()")
        legacy=ev('devices[0].axes[3]=-.46;io.read()')
        assert abs(legacy['steer']-(half*1.2)**2)<1e-7
        page.reload()
        ev("devices=[spawn('T300 RS GT','',[.2,1,0,0,-1])];io.read();io.openWheel()")
        assert page.input_value('[data-tune=rotation]')=='1080'
        page.click('[data-wizard]')
        for axes in [[.2,0,0,0,-1],[.2,0,0,-1,-1],[.2,0,0,1,-1],[.2,-1,0,0,-1],[.2,1,0,0,-1],[.2,0,0,0,-1]]:
            ev('axes=>devices[0].axes=axes',axes)
            capture()
        assert page.input_value('[data-bind=gas]')==page.input_value('[data-bind=brake]')
        page.set_viewport_size(dict(width=390,height=844))
        assert ev("(()=>{let e=document.querySelector('dialog[open] .ri-body');return e.scrollWidth<=e.clientWidth})()")
        page.click('[data-save]')
        page.wait_for_selector('dialog[open]',state='hidden')
        ev('io.read()')
        assert ev('devices[0].axes[1]=1;io.read()')['brake']==1
        assert ev('devices[0].axes[1]=-1;io.read()')['gas']==1
        assert not ev('devices=[];io.read().connected')
        assert not errors, errors
        browser.close()
        print('Standard pad, nonstandard wheel, split/combined pedals, shortcuts, rearming and persistence passed')


if __name__=='__main__':
    run()
