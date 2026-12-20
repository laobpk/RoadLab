"""Drive the same road starts through the UI and verify exported contact evidence."""
import json
import sys
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL

def run():
    model='2025' if '--model=2025' in sys.argv else '2027'
    width,height,center=(1.843,1.460,-.086) if model=='2025' else (1.901,1.456,0)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge', args=['--enable-unsafe-swiftshader'])
        p=browser.new_page(viewport={'width':1440,'height':900})
        p.set_default_timeout(24000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
        if model=='2025':
            p.add_init_script("localStorage.setItem('roadlab.03.model','2025')")
        p.route('**/drive/wheel', lambda r: r.abort())
        p.goto(URL+'/drive.html#city')
        p.wait_for_selector('#load',state='hidden')
        def select(route):
            p.click('#trips');p.check('#solo')
            p.click('[data-journey="'+route+'"]')
        def export_trip():
            p.click('#settings')
            with p.expect_download() as d:
                p.click('#save')
            record=json.loads(d.value.path().read_text(encoding='utf8'))
            p.click('#closeSettings')
            return record

        # Straight-ahead manual acceleration catches the slower car in the same lane.
        select('city')
        p.keyboard.down('w')
        p.wait_for_selector('#contacts[data-impact]')
        p.keyboard.up('w')
        p.click('#contacts')
        assert p.inner_text('#contactPanel h3')=='前方接触'
        label=p.inner_text('#contactPanel [data-id]')
        assert '车辆' in label
        assert model in p.inner_text('#contactPanel .ct-key')
        image='drive-contact-live-2025.png' if model=='2025' else 'drive-contact-live.png'
        p.screenshot(path=ROOT/'build'/image)
        p.click('#contactPanel [data-close]')
        p.click('#settings')
        p.click('#contactReview')
        p.wait_for_selector('#contactPanel[open]')
        assert label==p.inner_text('#contactPanel [data-id]')
        p.keyboard.press('Escape')
        p.select_option('#rate','4')
        p.click('#closeSettings')
        trip=export_trip()
        impacts=[r['contact'] for r in trip['events'] if 'contact' in r]
        assert impacts[0]['id'] in label and impacts[0]['ego']['width']==width and impacts[0]['other']['width']==1.86
        assert impacts[0]['ego']['height']==height and impacts[0]['other']['height']==1.49
        assert impacts[0]['ego']['modelId']==model and impacts[0]['ego']['centerForward']==center
        assert impacts[0]['ego']['v']>impacts[0]['other']['v'] and impacts[0]['overlapM']>0
        print('City evidence',label,impacts[0]['time'],impacts[0]['overlapM'])
        for route,seconds in [('mountain',25),('bridge',9),('reverse',18)]:
            select(route)
            p.keyboard.press('r')
            p.keyboard.down('Space')
            p.wait_for_function("n=>Number(document.getElementById('time').textContent.split(':')[1])>=n",arg=seconds)
            p.keyboard.up('Space')
            assert p.inner_text('#contacts')=='接触 0'
            p.click('#contacts')
            p.wait_for_selector('#contactPanel .ct-empty')
            p.keyboard.press('Escape')
            record=export_trip()
            assert record['contacts']==0 and any(e['label']=='回到车道' for e in record['events'])
            print(route,seconds,'s, contacts',record['contacts'])
        assert not errors,errors
        browser.close()

if __name__=='__main__':
    run()

