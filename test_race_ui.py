"""Whole Racing app in Edge, including the HTTP authorization boundary. No motor calls."""
import http.client
from pathlib import Path
import struct
import threading
from unittest.mock import patch

from playwright.sync_api import sync_playwright

from drive_wheel import _t300_pad
from race_server import RaceServer


class Recorder:
    """Deliberately has no reference to the native bridge or any hardware."""
    enabled = True

    def __init__(self):
        self.frames = []

    def command(self, data):
        self.frames.append(data)
        return {'active': data['op'] != 'stop', 'session': 'test-session'}

    def close(self):
        pass


def boundary(server, output):
    conn = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=2)

    def request(path, method='GET', **headers):
        conn.request(method, path, body='{}' if method == 'POST' else None, headers=headers)
        response = conn.getresponse()
        response.read()
        return response.status

    assert request('/drive/wheel') == 403
    assert request('/drive/ffb', 'POST') == 403
    assert request('/drive.html') == request('/race/../../drive_wheel.py') == 404
    assert request('/', Host='example.com') == 403
    assert request('/drive/ffb', 'POST', **{
        'Origin': 'https://example.com', 'Content-Type': 'application/json',
        'X-RoadLab-Wheel': server.key, 'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-Mode': 'same-origin', 'Sec-Fetch-Dest': 'empty'}) == 403
    assert not output.frames
    conn.close()


def run():
    report = struct.pack('<B4H2xH51x', 7, 32768, 1023, 1023, 1023, 0)
    pad = _t300_pad(0, report)
    snapshots = {'pads': [pad], 'status': 'ok', 'message': 'fixture'}
    output = Recorder()
    with patch('drive_wheel.sample', return_value=snapshots), RaceServer(0) as server, sync_playwright() as pw:
        assert not server.bridge.enabled
        server.bridge = output
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            boundary(server, output)
            browser = pw.chromium.launch(channel='msedge', headless=True, args=['--enable-unsafe-swiftshader'])
            page = browser.new_page(viewport={'width': 1120, 'height': 690})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.set_default_timeout(12000)
            page.goto(server.origin + '/')
            page.wait_for_selector('#start:enabled')
            assert not output.frames
            assert page.text_content('#garage-label') == '原厂底盘 · ESP ON'
            page.click('#garage-setup')
            assert page.is_checked('[name=chassis][value=stock]')
            assert page.get_attribute('#esp', 'aria-pressed') == 'true'
            page.click('nav [data-go=home]')
            page.click('#paints button[value="0"]')
            page.click('#ghost')
            assert page.get_attribute('#ghost', 'aria-pressed') == 'false'
            page.click('#start')
            page.keyboard.down('w')
            # A cold software renderer can trip the frame watchdog on the first
            # track draw. Resume once via the UI, never bypass the watchdog.
            page.wait_for_selector('#paused:visible, #validity:text("计时中"):visible')
            if page.is_visible('#paused'):
                assert '画面中断' in page.text_content('#pause-note')
                assert not output.frames
                page.keyboard.up('w')
                page.click('#resume')
                page.keyboard.down('w')
            page.wait_for_selector('#validity:text("计时中")')
            assert page.is_visible('#g-meter')
            assert float(page.get_attribute('#g-vector', 'y2')) > 0
            page.keyboard.up('w')
            assert page.text_content('#rack') == '0.00°'
            assert page.text_content('#esc') == 'ESP ON'
            assert not page.is_visible('#esc.active, #front-limit.active')
            page.keyboard.down('a')
            page.wait_for_selector('#rack:text("左")')
            page.wait_for_selector('#g-vector[x2]:not([x2^="-"]):not([x2="0"])', state='attached')
            assert float(page.get_attribute('#g-vector', 'x2')) > 0
            assert float(page.text_content('#lateral-g')) > 0
            page.wait_for_selector('#g-trail circle:last-child[cx]:not([cx^="-"]):not([cx="0"])')
            page.keyboard.up('a')
            page.keyboard.down('s')
            page.wait_for_selector('#g-vector[y2^="-"]', state='attached')
            assert float(page.text_content('#longitudinal-g')) > 0
            page.keyboard.up('s')
            page.keyboard.press('c')
            page.wait_for_timeout(280)
            assert page.is_visible('#rack') and page.is_visible('#esc') and page.is_visible('#g-meter')
            page.keyboard.press('t')
            page.wait_for_selector('#analysis .ra-channel')
            assert page.locator('#analysis .ra-channel').count() == 4
            with page.expect_download() as download:
                page.click('.ra-export')
            assert 'stock-esp-on' in download.value.suggested_filename
            assert Path(download.value.path()).read_text().startswith('time_s,distance_m')
            page.click('nav [data-go=home]')
            assert page.is_visible('#paused')
            paused_time = page.text_content('#clock')
            page.click('#paused [data-go=setup]')
            page.check('[name=chassis][value=track]')
            page.click('#esp')
            assert page.get_attribute('#esp', 'aria-pressed') == 'false'
            assert '重新发车' in page.text_content('#setup-info')
            page.click('nav [data-go=analysis]')
            assert '原厂底盘 · ESP ON' in page.text_content('.ra-note')
            page.click('nav [data-go=home]')
            assert '赛道套件 · ESP OFF' in page.text_content('#restart')
            assert paused_time == page.text_content('#clock')
            page.click('#resume')
            assert page.text_content('#kit-name') == '原厂底盘'
            assert not page.is_visible('#esc.off')
            page.keyboard.press('r')
            page.wait_for_selector('#clock:text("0:00.000")')
            assert page.text_content('#kit-name') == '赛道套件'
            assert page.text_content('#esc.off') == 'ESP OFF'
            assert page.text_content('#lateral-g') == '0.00'
            assert float(page.get_attribute('#g-vector', 'x2')) == 0
            page.evaluate("window.dispatchEvent(new Event('blur'))")
            page.wait_for_selector('#paused')
            page.evaluate("window.dispatchEvent(new Event('focus'))")
            page.click('#exit')
            assert page.text_content('#garage-label') == '赛道套件 · ESP OFF'
            page.reload()
            page.wait_for_selector('#start:enabled')
            assert page.text_content('#garage-label') == '赛道套件 · ESP OFF'
            page.click('nav [data-go=setup]')
            assert page.is_checked('[name=chassis][value=track]')
            assert page.get_attribute('#esp', 'aria-pressed') == 'false'
            page.click('#esp')
            page.select_option('#camera-mode', 'chase')
            page.select_option('#quality', '.55')
            page.click('#wheel')
            page.click('[data-t-preset]')
            page.click('[data-save]')
            page.wait_for_selector('#ffb-start:enabled')
            assert not output.frames
            # Scripted clicks must never arm a wheel.
            page.evaluate("document.querySelector('#ffb-start').click()")
            page.wait_for_timeout(120)
            assert not output.frames
            page.click('#ffb-start')
            page.wait_for_selector('#kill:visible')
            assert page.text_content('#kit-name') == '赛道套件'
            assert page.text_content('#esc') == 'ESP ON'
            page.wait_for_timeout(330)
            page.keyboard.press('F8')
            page.wait_for_selector('#kill', state='hidden')
            page.wait_for_timeout(200)
            assert output.frames[0] == {'op': 'arm'}, output.frames
            assert output.frames[1] == {'op': 'frame', 'session': 'test-session', 'seq': 1, 'nm': 0}, output.frames
            assert output.frames[-1] == {'op': 'stop'}, output.frames
            assert len(output.frames) > 3, output.frames
            page.keyboard.press('Escape')
            page.click('#resume')
            page.wait_for_timeout(230)
            assert page.is_hidden('#kill')
            assert sum(f['op'] == 'arm' for f in output.frames) == 1
            snapshots.update(pads=[], status='empty')
            page.wait_for_selector('#paused')
            assert '断开' in page.text_content('#pause-note')
            page.click('#exit')
            page.set_viewport_size({'width': 390, 'height': 844})
            page.wait_for_timeout(380)
            assert page.evaluate('document.body.scrollWidth<=innerWidth')
            assert page.is_visible('#start')
            page.click('#garage-setup')
            assert page.is_visible('#esp') and page.is_visible('[name=chassis][value=stock]')
            assert page.locator('#setup').evaluate('e=>e.scrollWidth<=e.clientWidth')
            assert not errors, errors
            browser.close()
        finally:
            server.shutdown()
            thread.join()
    print('Racing UI, setup and ESP, lap, CSV, pause, T300, simulated FFB and loopback checks passed.')


if __name__ == '__main__':
    run()
