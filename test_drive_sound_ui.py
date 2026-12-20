"""Exercise the garage using a silent test bench. No speakers, HID or server."""
from pathlib import Path
from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent / 'web'
ORIGIN = 'http://127.0.0.1:8181/'
PAGE = """<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="drive.css">
<link rel="stylesheet" href="drive_garage.css"><body>
<script type="module">
import {createGarage} from './drive_garage.js';
const car={};
window.starts=window.stops=window.wheels=0;
window.sample={running:false,recorded:true,rpm:1200,gas:0,valve:1,elapsed:1.2};
window.opts={};
const bench={
 async start(){
  starts++;
  if(window.fail)throw Error('deliberate failure');
  if(window.defer)await new Promise(resolve=>window.finish=resolve);
  sample.running=true;
 },
 stop(){stops++;sample.running=false},
 set(changes){
  Object.assign(opts,changes);
  if('gas' in changes)sample.gas=changes.gas;
 },
 read(){return sample}
};
window.garage=createGarage(()=>({expedition:'loop',log(){},car}),()=>{},()=>{},()=>wheels++,bench);
garage.open();
</script>"""


def serve(route):
    name = route.request.url.removeprefix(ORIGIN).split('#')[0]
    if not name:
        route.fulfill(body=PAGE, content_type='text/html')
    elif name.endswith(('.js', '.css')) and (WEB/name).is_file() and '/' not in name:
        mime = 'text/javascript' if name.endswith('.js') else 'text/css'
        route.fulfill(path=WEB/name, content_type=mime)
    else:
        route.abort()


def run(page):
    errors = []
    page.set_default_timeout(8000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/*', serve)
    page.goto(ORIGIN+'#soundcheck')
    page.wait_for_selector('[data-s-bench]')
    ev, wait, click = page.evaluate, page.wait_for_function, page.click
    assert ev('starts===0&&!sample.running')
    assert page.inner_text('[data-title]')=='冠军橙'
    assert page.is_disabled('[data-s-gas]')
    click('[data-s-start]')
    wait("document.querySelector('[data-s-rpm]').innerText==='1,200'")
    assert ev("starts===1&&opts.gas===0&&opts.exterior&&opts.valve==='auto'")
    assert page.inner_text('[data-s-source]')=='地库实录'
    click('[data-s-valve=open]')
    click('[data-s-field=cabin]')
    assert ev("opts.valve==='open'&&!opts.exterior")
    click('[data-s-valve=closed]')
    assert ev("opts.valve==='closed'")
    ev("Object.assign(sample,{valve:0,rpm:6200,recorded:false,gas:.75,elapsed:12.4})")
    page.wait_for_selector('[data-s-source]:text("动态模拟")')
    assert page.inner_text('[data-s-state]')=='关闭'
    assert page.inner_text('[data-s-level]')=='75%'
    for w,h in [(1480,920),(1171,740),(1100,680),(950,710),(781,785),(690,600),
                (640,800),(390,844),(360,740),(320,730),(844,390),(640,360),(600,360)]:
        page.set_viewport_size(dict(width=w,height=h))
        layout=ev("""()=>{
          const d=document.querySelector('#garageLab');
          return [d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight,
            ...['.ga-engine','.ga-sound','.ga-selectors','.ga-engine-buttons'].map(s=>{
              const el=d.querySelector(s);return el.scrollWidth-el.clientWidth
            })]
        }""")
        assert layout[0]<=1 and max(layout[2:])<=1,(w,h,layout)
        assert layout[1]<=1,(w,h,layout)
    page.set_viewport_size(dict(width=1240,height=840))
    page.keyboard.down('w')
    assert ev('opts.gas===1')
    page.keyboard.up('w')
    assert ev('opts.gas===0')
    page.hover('[data-s-gas]')
    page.mouse.down()
    assert ev('opts.gas===1')
    page.mouse.move(20,20)
    page.mouse.up()
    assert ev('opts.gas===0')
    page.keyboard.down('w')
    ev('window.dispatchEvent(new Event("blur"))')
    page.keyboard.up('w')
    assert ev('stops===1&&!sample.running&&opts.gas===0')
    click('[data-s-start]')
    click('[data-model="2027"]')
    assert not page.is_visible('[data-s-bench]') and not page.is_visible('[data-soundcheck]')
    assert ev('!sample.running')
    click('[data-model="2025"]')
    assert page.is_visible('.ga-dct')
    click('[data-soundcheck]')
    assert ev('sample.running')
    click('[data-soundcheck]')
    assert ev('!sample.running')
    assert page.is_visible('[data-lamp]')
    ev('window.fail=true')
    click('[data-soundcheck]')
    page.wait_for_selector('[data-s-source]:text("启动失败")')
    ev('window.fail=false;window.defer=true')
    click('[data-s-start]')
    page.keyboard.press('Escape')
    wait('!garage.modal()')
    ev('finish()')
    wait('!sample.running')
    assert ev("location.hash==='#loop'")
    ev('window.defer=false;garage.open()')
    click('[data-model="2025"]')
    click('[data-soundcheck]')
    assert ev('sample.running')
    click('[data-wheel]')
    assert ev('wheels===1&&!sample.running&&garage.modal()')
    assert page.is_visible('[data-s-bench]')
    assert not errors,errors
    print('PASS: preview, sound selection, simulated T300, input release, blur, close, layouts')


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        run(browser.new_page(viewport={'width':1480,'height':920}))
        browser.close()
