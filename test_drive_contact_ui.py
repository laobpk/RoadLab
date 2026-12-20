"""Exercise collision snapshots in a browser with no network or hardware."""
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
ORIGIN = "http://127.0.0.1:18799/"
SHELL = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="drive.css">
<body>
<button id="contactReview">接触复盘</button>
<span id="contacts">接触 0</span>
<script type="module">
import {makeNet,shift} from './drive_net.js';
import {RoadTrip} from './drive_sim.js';
import {selectChassis,applyChassis} from './drive_dynamics.js';
import {createContact} from './drive_contact.js';
const t=new RoadTrip(makeNet(),23,'city'),panel=createContact();
window.initialCar={id:t.car.modelId,width:t.car.width};
t.toggle(false);
function impact(s,r,angle,type,i){
 const c=t.car;
 c.v=8;
 const o={id:'npc-'+i,type,width:type==='car'?1.86:.54,length:type==='car'?4.50:.55,v:5.9,
  ...shift(c,s,r),yaw:c.yaw+angle};
 t.tick(1/60,[o]);
 if(!t.collision)throw Error('No contact with '+o.id);
 panel.record(t);
 o.x+=50;t.tick(1/60,[o]);
 document.getElementById('contacts').textContent='接触 '+t.contacts;
}
window.testOverlap=()=>{
 selectChassis('2025');applyChassis(t.car);
 impact(-4.2,0,0,'car',12);
 selectChassis('2027');applyChassis(t.car);
 impact(1.9,.98,0,'ped',35);
 impact(4.01,-2.30,-.84,'car',29);
};
window.testClear=panel.reset;
</script></body></html>"""


def serve(route):
    name = route.request.url.removeprefix(ORIGIN)
    if name == 'test':
        route.fulfill(body=SHELL, content_type='text/html')
    elif name.endswith(('.js', '.css')) and '/' not in name:
        route.fulfill(path=WEB / name, content_type='text/css' if name.endswith('.css') else 'text/javascript')
    else:
        route.abort()


def run():
    (ROOT/'build').mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        p = browser.new_page(viewport={'width':1366,'height':768})
        p.set_default_timeout(5500)
        errors = []
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.route('**/*',serve)
        p.goto(ORIGIN+'test')
        assert p.evaluate('initialCar')=={'id':'2027','width':1.901}
        p.evaluate("localStorage.setItem('roadlab.03.model','2025')")
        p.reload()
        assert p.evaluate('initialCar')=={'id':'2025','width':1.843}
        p.click('#contactReview')
        assert '还没有' in p.inner_text('#contactPanel .ct-empty')
        p.keyboard.press('Escape')
        p.evaluate('testOverlap()')
        assert p.evaluate("localStorage.getItem('roadlab.03.model')")=='2025'
        p.locator('#contacts').focus()
        p.keyboard.press('Enter')
        assert p.inner_text('#contactPanel h3')=='左前接触'
        assert 'npc-29' in p.inner_text('#contactPanel')
        assert '1.86 m' in p.inner_text('#contactPanel')
        assert '1.901 m' in p.inner_text('#contactPanel')
        assert '2027' in p.inner_text('#contactPanel .ct-key')
        assert '28.' in p.inner_text('#contactPanel dl')
        assert p.locator('#contactPanel select option').count()==3
        assert p.locator('#contactPanel canvas').evaluate('c=>c.getContext("2d").getImageData(0,0,c.width,c.height).data.some(n=>n!==0)')
        p.screenshot(path=ROOT/'build/drive-contact-ui.png')
        p.select_option('#contactPanel select','1')
        assert '行人' in p.inner_text('#contactPanel [data-id]')
        p.select_option('#contactPanel select','2')
        assert '后方接触' == p.inner_text('#contactPanel h3')
        assert '2025' in p.inner_text('#contactPanel .ct-key')
        assert '1.843 m' in p.inner_text('#contactPanel')
        assert '后 4.25 m' in p.inner_text('#contactPanel dl')
        p.click('#contactPanel [data-close]')
        p.click('#contactReview')
        assert 'npc-29' in p.inner_text('#contactPanel')
        p.set_viewport_size({'width':390,'height':844})
        p.screenshot(path=ROOT/'build/drive-contact-phone.png')
        assert p.locator('#contactPanel').evaluate('e=>e.scrollWidth<=e.clientWidth')
        p.keyboard.press('Escape')
        p.evaluate('testClear()')
        p.click('#contactReview')
        assert p.is_visible('#contactPanel .ct-empty') and not errors,errors
        print('Contact history, footprint plot, keyboard, mobile and reset checks passed.')
        browser.close()


if __name__ == '__main__':
    run()

