"""Headless T300 RS GT regression. Synthetic HID snapshots, no hardware or motor."""
import json
import struct
import threading
from unittest.mock import patch

from playwright.sync_api import sync_playwright

from drive_wheel import _t300_pad
from race_server import RaceServer


# Keep calibration independent of WebGL. Load the actual dependency graph,
# stylesheet and wheel endpoint from the dedicated racing server.
SHELL = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="roadlab-wheel" content="%s">
<body><script type="module">
 import {createControls} from './race/controls.js';
 import {createCar,stepCar} from './race/driving.js';
 import {sample} from './race/track.js';
 const car = createCar();
 const controls = window.controls = createControls();
 window.step = () => {
   stepCar(car, 1/60, controls.read(), sample);
   return {steer: car.steer, throttle: car.throttle, brake: car.brake};
 };
</script></body></html>"""


def run():
    rest = [32768, 1023, 1023, 1023]
    axes = rest[:]
    online = True
    copies = 1

    def synthetic():
        report = struct.pack('<B4H2xH51x', 7, *axes, 0)
        return dict(status='ok' if online else 'empty',
                    pads=[_t300_pad(i, report) for i in range(copies)] if online else [],
                    message='HID fixture')

    with patch('drive_wheel.sample', side_effect=synthetic) as hid, \
            RaceServer(port=0, ffb=False) as server, sync_playwright() as pw:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            browser = pw.chromium.launch(channel='msedge', headless=True)
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            page.set_default_timeout(5500)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route(server.origin + '/', lambda route: route.fulfill(
                content_type='text/html; charset=utf-8', body=SHELL % server.key))
            page.goto(server.origin + '/')
            wait, ev = page.wait_for_function, page.evaluate
            wait('window.controls')
            assert not ev('controls.wheelState().enabled')
            hid.assert_not_called()
            ev('controls.openT300()')
            page.locator('[data-t-preset]').click()
            page.locator('[data-save]').click()
            wait('!controls.modal()')
            armed = '() => {controls.read(); return controls.wheelState().armed}'
            wait(armed)
            state = ev('controls.wheelState()')
            assert state['source'] == 'windows' and state['mode'] == 't300' and state['t300Steering']
            page.keyboard.down('ArrowLeft')
            assert not ev('controls.wheelState().t300Steering')
            page.keyboard.up('ArrowLeft')
            assert ev('controls.wheelState().t300Steering')
            # The 1080° preset rejects very small HID jitter, but a physical
            # five-degree correction should now reach the simulated rack.
            axes[0] = 32800
            wait('controls.read().handwheelDeg > .4')
            assert ev('controls.read().steer') == 0
            for pos, sign in [(33071, 1), (32464, -1)]:
                axes[0] = pos
                wait(f'controls.read().handwheelDeg * {sign} > 4.9')
                assert .001 < ev('controls.read().steer') * sign < .002
                assert ev('step().steer') * sign > 0
            axes[:] = [49152, 1023, 0, 1023]
            wait('controls.read().throttle === 1 && controls.read().steer > .45')
            assert not ev('controls.read().digital')
            car = ev('step()')
            assert car['steer'] > 0 and car['throttle'] == 1 and car['brake'] == 0
            axes[:] = [16383, 0, 1023, 1023]
            wait('controls.read().brake === 1 && controls.read().steer < -.45')
            car = ev('step(); step()')
            assert car['steer'] < 0 and car['throttle'] == 0 and car['brake'] == 1

            # A disconnected wheel and a restored binding with a pedal held
            # must both send zeros until a fresh neutral sample is observed.
            online = False
            wait('() => {controls.read(); return !controls.wheelState().connected}')
            assert ev('controls.read().brake') == 0
            assert not ev('controls.wheelState().t300Steering')
            online = True
            neutral = '() => {controls.read(); return controls.wheelState().waitingNeutral}'
            wait(neutral)
            assert ev('controls.read().brake') == 0
            assert not ev('controls.wheelState().t300Steering')
            axes[:] = rest
            wait(armed)
            axes[2] = 0
            page.reload()
            wait('window.controls')
            wait(neutral)
            assert ev('controls.read().throttle') == 0
            axes[:] = rest
            wait(armed)
            assert ev('controls.wheelState().t300Steering')
            copies = 2
            wait('() => {controls.read(); return controls.wheelState().armed && !controls.wheelState().t300Steering}')
            copies = 1
            wait('() => {controls.read(); return controls.wheelState().t300Steering}')

            # These are accepted for read-only driving. None of them should
            # count as a correctly bound steering axis for torque feedback.
            key = 'roadlab.drive.wheel.winmm'
            cfg = ev('k=>JSON.parse(localStorage.getItem(k))', key)
            assert cfg['steer']['dz'] == .012
            custom = {**cfg, 'steer': {**cfg['steer'], 'dz': .02}}
            ev('([k,v])=>localStorage.setItem(k, JSON.stringify(v))', [key, custom])
            page.reload()
            wait('window.controls')
            wait(armed)
            axes[0] = 33071
            wait('controls.read().handwheelDeg > 4.9')
            assert ev('controls.read().steer') == 0
            axes[:] = rest
            clutch = json.loads(cfg['steer']['src'])
            clutch[2] = 3
            for override, position in [
                (dict(src=''), rest),
                (dict(lo=1, hi=-1), rest),
                (dict(src=json.dumps(clutch, ensure_ascii=False, separators=(',', ':'))),
                 [32768, 1023, 1023, 512]),
                (dict(mid=.15), [37683, 1023, 1023, 1023]),
            ]:
                axes[:] = position
                changed = {**cfg, 'steer': {**cfg['steer'], **override}}
                ev('([k,v])=>localStorage.setItem(k, JSON.stringify(v))', [key, changed])
                page.reload()
                wait('window.controls')
                wait(armed)
                assert not ev('controls.wheelState().t300Steering'), override

            axes[:] = rest
            ev("""cfg=>{
                localStorage.setItem('roadlab.drive.wheel', JSON.stringify(cfg));
                localStorage.setItem('roadlab.drive.wheel.source', JSON.stringify('browser'));
            }""", cfg)
            page.add_init_script('Object.defineProperty(navigator,"getGamepads",{value:()=>'
                                 + json.dumps(synthetic()['pads']) + '})')
            page.reload()
            wait('window.controls')
            wait(armed)
            assert not ev('controls.wheelState().t300Steering')
            assert not errors, errors
            browser.close()
        finally:
            server.shutdown()
            thread.join()
    print('Racing T300 preset, steering, pedals, disconnect, re-arm and reload passed.')


if __name__ == '__main__':
    run()
