"""Exercise the shadow dialog with RoadTrip and an isolated, in-memory test origin."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
ORIGIN = "http://127.0.0.1:18801/"
SHELL = """
<!doctype html><meta charset=utf-8><html lang=zh-CN>
<link rel=stylesheet href=drive.css><link rel=stylesheet href=drive_shadow.css>
<body><button id=launch>影子对照</button>
<script type=module>
 import {makeNet} from './drive_net.js';
 import {RoadTrip,standard} from './drive_sim.js';
 import {createShadow} from './drive_shadow.js';
 import {selectChassis} from './drive_dynamics.js';
 window.changeCar=selectChassis;
 const net=makeNet();
 let trip;
 const shadow=createShadow(net,({solo,startS,speed})=>{
  shadow.reset();
  trip=new RoadTrip(net,23,'mountain');
  const p=net.express.at(startS,1.85);
  Object.assign(trip.car,p,{v:speed,roadS:startS,roadR:p.r,dir:1});
  trip.navigate(31);
  if(solo)trip.toggle(false);
  return trip;
 });
 document.querySelector('#launch').onclick=()=>shadow.open();
 window.step=(n,gas=.42)=>{
  let taught=0,ghost=false,first=trip.car.roadS;
  for(let i=0;i<n&&!shadow.modal();i++){
   const ctrl={gas:trip.auto?0:gas,brake:0};
   shadow.before(trip,ctrl,standard);
   if(Number.isFinite(ctrl.teacher))taught++;
   trip.tick(1/60,[],ctrl,standard);
   shadow.after(trip);
   ghost||=!!trip.ghost;
  }
  return {first,ghost,taught,done:shadow.modal(),last:trip.car.roadS};
 };
 window.seedLegacy=()=>{
  const rows=Array.from({length:64},(_,i)=>{
   const p=net.express.at(300+i*2,1.85);
   return [.2*i,p.x,p.z,10,0,0,.15,0,null,60/3.6,0,0,0];
  });
  localStorage.setItem('roadlab.drive.rows',JSON.stringify(rows));
 };
 window.interrupt=()=>{
  trip.contacts=1;trip.collision=true;
  const ctrl={teacher:5};
  shadow.before(trip,ctrl,standard);
  return shadow.modal()&&!trip.ghost&&!('teacher' in ctrl);
 };
</script></body></html>"""


def fixture(route):
    path = route.request.url.removeprefix(ORIGIN)
    if path == 'test':
        route.fulfill(content_type='text/html; charset=utf-8', body=SHELL)
    elif '/' not in path and path.endswith(('.js', '.css')):
        route.fulfill(path=ROOT / 'web' / path,
                      content_type='text/javascript' if path.endswith('.js') else 'text/css')
    else:
        route.abort()


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        page = browser.new_page(viewport={'width': 1366, 'height': 800})
        page.set_default_timeout(5000)
        page.route(ORIGIN + '**', fixture)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(ORIGIN + 'test')
        page.evaluate("localStorage.setItem('roadlab.drive.profile','preserve')")
        def el(name):
            return page.locator('[data-sh="' + name + '"]')
        def count():
            return page.locator('[data-sh=list] option').count()
        def panel():
            page.wait_for_function("typeof step==='function'")
            page.click('#launch')
        panel()
        assert el('play').is_disabled()
        el('record').click()
        page.evaluate('step(485)')
        assert '已达标' in el('live').inner_text()
        el('stop').click()
        assert el('play').is_enabled()
        page.reload()
        panel()
        assert not el('apply').is_checked()
        el('play').click()
        a = page.evaluate('step(3000)')
        assert a['done'] and a['taught'] == 0 and a['ghost'], a
        el('apply').check()
        el('play').click()
        b = page.evaluate('step(3000)')
        assert b['done'] and b['taught'] > 0 and b['ghost'], b
        assert '与基准相比' in el('summary').inner_text()
        assert not el('apply').is_checked()
        with page.expect_download() as info:
            el('export').click()
        data = json.loads(info.value.path().read_bytes())
        assert data['schema'] == 'roadlab.shadow.1' and not data['legacy']
        assert data['modelId'] == '2027'
        for width, height in [(1366, 800), (390, 844)]:
            page.set_viewport_size(dict(width=width, height=height))
            assert page.evaluate('shadowPanel.scrollWidth <= shadowPanel.clientWidth')
            (ROOT / 'build').mkdir(exist_ok=True)
            page.screenshot(path=ROOT / 'build' / f'shadow-ui-{width}.png')
        el('close').click()
        page.evaluate("changeCar('2025')")
        panel()
        assert el('apply').is_disabled() and el('summary').is_hidden()
        el('play').click()
        assert page.evaluate('step(3000)')['taught'] == 0
        el('close').click()
        page.evaluate("changeCar('2027')")
        panel()
        assert el('summary').is_hidden() and not el('apply').is_checked()
        el('record').click()
        page.evaluate('step(12)')
        el('stop').click()
        assert count() == 1 and el('play').is_enabled()
        el('apply').check()
        el('play').click()
        page.evaluate('step(12)')
        assert page.evaluate('interrupt()')
        assert count() == 1 and not el('apply').is_checked()
        el('record').click()
        page.evaluate('step(460)')
        assert page.evaluate('interrupt()')
        assert count() == 1 and el('play').is_enabled()
        page.evaluate('seedLegacy()')
        el('legacy').click()
        assert count() == 2
        assert el('apply').is_enabled() and not el('apply').is_checked()
        assert '车型未知' in el('list').locator('option:checked').inner_text()
        el('play').click()
        imported = page.evaluate('step(3000)')
        assert abs(imported['first'] - 300) < .05 and imported['done']
        el('delete').click()
        el('delete').click()
        assert count() == 1
        el('delete').click()
        el('delete').click()
        assert el('play').is_disabled()
        el('file').set_input_files(info.value.path())
        page.wait_for_selector('[data-sh=play]:enabled')
        data['rows'][3][1] += 50
        el('file').set_input_files(dict(name='invalid.json', mimeType='application/json',
                                        buffer=json.dumps(data).encode()))
        page.wait_for_function("document.querySelector('[data-sh=note]').innerText.includes('保留')")
        assert el('play').is_enabled() and count() == 1
        assert page.evaluate("localStorage.getItem('roadlab.drive.profile')") == 'preserve'
        assert page.evaluate("JSON.parse(localStorage.getItem('roadlab.drive.rows')).length") == 64
        # A newer save by a different tab must survive the next local edit.
        page.evaluate("localStorage.setItem('roadlab.shadow.ascent.1','[]')")
        el('legacy').click()
        assert '未保存' in el('storage').inner_text()
        assert page.evaluate("localStorage.getItem('roadlab.shadow.ascent.1')") == '[]'
        assert not errors, errors
        print('Record, reload, comparison, opt-in, legacy, import, export, isolation passed.', a, b)
        browser.close()


if __name__ == '__main__':
    run()
