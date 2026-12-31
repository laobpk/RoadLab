"""Racing input selection with synthetic HID, browser Gamepad and XInput samples."""
import json
import struct
import threading
from unittest.mock import patch

from playwright.sync_api import sync_playwright

from drive_wheel import _t300_pad
from race_server import RaceServer
from test_race_t300 import SHELL


def gamepad(name):
    return dict(id=name, mapping='standard', connected=True, axes=[0] * 4,
                buttons=[dict(value=0) for _ in range(17)])


def run():
    report = struct.pack('<B4H2xH51x', 7, 32768, 1023, 1023, 1023, 0)
    wheel = dict(status='ok', pads=[_t300_pad(0, report)], message='HID fixture')
    pad = dict(lx=0, lt=0, rt=0, mask=0)
    online = True

    def read_pad(index, buffer):
        # Mock only XInputGetState. Use the real player slot, packet decoder,
        # browser request and racing server's same-origin endpoint.
        if not online or index != 1:
            return 1167
        buffer.raw = struct.pack('<IHBBhhhh', 1, pad['mask'], pad['lt'], pad['rt'], pad['lx'], 0, 0, 0)
        return 0

    with patch('drive_wheel.sample', return_value=wheel), \
            patch('race_gamepad._get_state', return_value=read_pad), \
            RaceServer(0) as server, sync_playwright() as pw:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            browser = pw.chromium.launch(channel='msedge', headless=True)
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            page.set_default_timeout(5500)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            shell = SHELL.replace('<body>', '<meta name="roadlab-gamepad" content="xinput"><body>')
            page.route(server.origin + '/', lambda route: route.fulfill(
                content_type='text/html; charset=utf-8', body=shell % server.key))
            page.add_init_script('window.pad=' + json.dumps(gamepad('Browser pad')) + """;
                Object.defineProperty(navigator, 'getGamepads', {value: () => [null, pad]});
                window.state = () => { controls.read(); return controls.wheelState() };
            """)
            page.goto(server.origin + '/')
            wait, ev = page.wait_for_function, page.evaluate
            wait('window.controls')
            assert ev('state().armed && state().mode === "pad"')
            ev('controls.openT300()')
            page.click('[data-t-preset]')
            page.click('[data-save]')
            wait('state().t300Steering')
            binding = 'localStorage["roadlab.drive.wheel.winmm"]'
            original = ev(binding)
            assert original

            # Start with RT pressed. The preview works before neutral, but
            # steering, pedals and action edges cannot reach the car yet.
            ev("pad.buttons[7].value=1; pad.buttons[9].value=1; controls.selectPad('browser')")
            state = ev('state()')
            assert state['quickPad'] == 'browser' and state['waitingNeutral']
            assert state['padPreview']['gas'] == 1 and not state['t300Steering']
            assert ev('controls.read().throttle') == 0
            assert ev('pad.buttons[7].value=0; state().armed')
            assert not ev('controls.read().actions')
            for index, action in [(9, 'pause'), (3, 'camera')]:
                ev('i=>{pad.buttons[i].value=0; controls.read()}', index)
                assert ev('i=>{pad.buttons[i].value=1; return controls.read().actions}', index) == [action]
                assert not ev('controls.read().actions')
            car = ev('pad.axes[0]=.7; pad.buttons[7].value=1; step()')
            assert car['steer'] > 0 and car['throttle'] == 1 and car['brake'] == 0
            page.reload()
            wait('window.controls && state().armed')
            assert ev('state().quickPad') == 'browser'

            # Browser RT stays pressed while polling XInput. No mixing.
            pad['lx'] = -23000
            ev("pad.buttons[7].value=1; controls.selectPad('xinput')")
            wait('state().waitingNeutral')
            assert ev('controls.read().steer') == 0
            pad['lx'] = 0
            wait('state().armed')
            assert ev('controls.read().throttle') == 0
            pad.update(lt=255, rt=128, lx=-32768)
            wait('controls.read().brake === 1')
            assert .45 < ev('controls.read().throttle') < .5
            assert ev('controls.read().steer') == -1
            assert not ev('state().t300Steering')
            pad['mask'] = 0x8010
            wait("controls.read().actions.includes('pause')")
            assert not ev('controls.read().actions')
            online = False
            wait('!state().connected')
            assert ev('controls.read().brake + controls.read().throttle') == 0
            online = True
            wait('state().waitingNeutral')
            assert ev('controls.read().brake') == 0
            pad.update(lt=0, rt=0, lx=0, mask=0)
            wait('state().armed')
            page.reload()
            wait('window.controls && state().armed')
            assert ev('state().quickPad') == 'xinput'

            # Cancelling a calibration must resume the pad reader, even if
            # the user tried another source. Saving restores the wheel.
            ev('controls.openWheel()')
            page.click('[data-source=browser]')
            assert not ev('state().armed')
            page.click('dialog[open] [data-close]')
            wait('state().armed')
            assert ev('state().quickPad') == 'xinput'
            ev("controls.selectPad('')")
            wait('state().t300Steering')
            assert ev(binding) == original
            ev("controls.selectPad('xinput')")
            wait('state().armed')
            ev('controls.openT300()')
            page.click('[data-t-last]')
            page.click('[data-save]')
            wait('state().t300Steering')
            assert not ev('state().quickPad')
            assert ev(binding) == original
            assert not errors, errors
            browser.close()
        finally:
            server.shutdown()
            thread.join()
    print('Racing browser and XInput pads, neutral, disconnect, shortcuts and T300 restore passed.')


if __name__ == '__main__':
    run()
