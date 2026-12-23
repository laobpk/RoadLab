"""Offline UI regression for the interactive Nordschleife charts."""
from pathlib import Path

from playwright.sync_api import sync_playwright


WEB = Path(__file__).resolve().parent / 'web'
ORIGIN = 'http://127.0.0.1:18816/'
SHELL = """
<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<link rel="stylesheet" href="race/analysis.css">
<body style="margin:0;background:#101318">
<section id="analysis" style="height:100vh"></section>
<script type="module">
 import {Hotlap} from './race/timing.js';
 import {LENGTH} from './race/track.js';
 import {showAnalysis} from './race/analysis.js';
 const root=document.querySelector('#analysis'),h=new Hotlap({length:LENGTH});
 const render=()=>showAnalysis(root,h);
 render();
 window.drive=()=>{
  const row=(s,speed)=>{
   const wave=Math.sin(s/290);
   return {s,speed:speed+wave*8,gear:4,rpm:3300+800*wave,
    steer:Math.sin(s/110)*.3,throttle:Math.max(0,wave),brake:Math.max(0,-wave)};
  };
  for(const speed of [33,32]){
   h.reset(row(0,speed));
   for(let i=1;i<=LENGTH/16;i++)h.tick(16/speed,row(i*16,speed));
  }
  h.tick(.5,row(LENGTH+15,30),'碰撞护栏');
  render();
 };
</script></body></html>
"""


def fixture(route):
    name = route.request.url.removeprefix(ORIGIN)
    if name == 'analysis':
        route.fulfill(content_type='text/html; charset=utf-8', body=SHELL)
    elif name.endswith(('.css', '.js')):
        mime = 'text/css' if name.endswith('.css') else 'text/javascript'
        route.fulfill(path=WEB / name, content_type=mime)
    else:
        route.abort()


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        page = browser.new_page(viewport={'width': 1366, 'height': 730})
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route(ORIGIN + '**', fixture)
        page.goto(ORIGIN + 'analysis')
        el = page.locator
        assert el('.ra-export').is_disabled()
        assert el('.ra-channel').count() == 2
        assert int(el('[data-val="0"]').inner_text()) > 500
        assert el('.ra-select option').count() > 30
        el('.ra-select').select_option(label='Karussell')
        pos = el('.ra-position').inner_text()
        assert pos.startswith('12.')
        el('.ra-zoom').click()
        assert float(el('.ra-range').get_attribute('max')) < 13000
        el('.ra-range').press('ArrowRight')
        assert el('.ra-position').inner_text() != pos
        page.evaluate('drive()')
        assert el('.ra-channel').count() == 4
        assert el('[data-ref]').count() == 4
        assert el('[data-tab="2"]').get_attribute('aria-pressed') == 'true'
        start = el('.ra-marker').get_attribute('transform')
        el('.ra-range').hover()
        assert el('.ra-marker').get_attribute('transform') != start
        assert '+' in el('.ra-delta').inner_text()
        with page.expect_download() as dl:
            el('.ra-export').click()
        rows = dl.value.path().read_text(encoding='utf-8').splitlines()
        assert len(rows) > 6000 and rows[0].startswith('time_s,distance_m,')
        assert float(rows[-1].split(',')[1]) == 20832
        el('[data-tab="1"]').click()
        assert '碰撞护栏' in el('.ra-state').inner_text()
        assert el('.ra-position').inner_text() == '0.015 km'
        el('[data-tab="3"]').click()
        assert el('[data-ref]').count() == 0
        el('.ra-map').click()
        assert el('.ra-position').inner_text() != '0.000 km'
        page.set_viewport_size({'width': 375, 'height': 760})
        for tab in range(4):
            el(f'[data-tab="{tab}"]').click()
            assert el('#analysis').evaluate('e=>e.scrollWidth<=e.clientWidth')
        assert not errors, errors
        browser.close()
    print('Telemetry: elevation, map, zoom, PB overlay, CSV, mobile layout passed.')


if __name__ == '__main__':
    run()
