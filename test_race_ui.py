"""Whole Racing app in Edge, including the HTTP authorization boundary. No motor calls."""
import http.client
import math
from pathlib import Path
import struct
import threading
from unittest.mock import patch

from playwright.sync_api import sync_playwright

from drive_wheel import _t300_pad
from race_gamepad import _pad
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
        # These requests must be rejected on headers alone. An unread POST
        # body can cause Windows to reset the socket before the 403 arrives.
        conn.request(method, path, headers=headers)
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


def gamepad_drive(page, output, snapshots, wheel):
    # Continue from a saved T300. Switch via the UI, never arm the motor.
    snapshot = {'status': 'ok', 'pads': [], 'message': 'XInput fixture'}

    def sample(mask=0, rt=0, lt=0, x=0):
        snapshot['pads'] = [_pad(0, struct.pack('<IHBBhhhh', 1, mask, lt, rt, x, 0, 0, 0))]

    def deferred_reports(route):
        # Keep the Menu press available until the game leaves the garage.
        if page.evaluate("document.body.dataset.screen === 'hud'"):
            route.fulfill(json={'status': 'waiting', 'pads': [], 'message': 'Waiting for first report'})
        else:
            route.continue_()

    with patch('race_gamepad.sample', return_value=snapshot) as poll:
        count = len(output.frames)
        sample(rt=255)
        page.click('#garage-setup')
        page.click('[data-pad=xinput]')
        page.wait_for_selector('#pad-state:text("松开")')
        assert page.is_disabled('#ffb-start')
        assert page.locator('#pad-meters output').all_text_contents() == ['0%', '100%', '0%']
        sample()
        page.wait_for_selector('#pad-state[data-ready=true]')
        page.click('nav [data-go=home]')
        page.wait_for_selector('#input span:text-is("手柄")')
        page.route('**/drive/gamepad', deferred_reports)
        sample(mask=0x10)
        page.wait_for_selector('#hud:visible')
        page.wait_for_selector('#pad-alert:text("正在确认手柄输入")')
        page.wait_for_timeout(240)  # beyond the in-lap 180 ms watchdog
        assert page.is_visible('#hud') and '18 m' in page.text_content('#progress')
        sample()
        page.unroute('**/drive/gamepad', deferred_reports)
        page.wait_for_selector('#validity:text("计时中")')
        sample(rt=255, x=-26000)
        page.wait_for_selector('#rack:text("左")')
        assert page.evaluate("document.querySelector('#gas').style.transform") == 'scaleX(1)'
        sample(lt=255, x=26000)
        page.wait_for_selector('#rack:text("右")')
        assert page.evaluate("document.querySelector('#brake').style.transform") == 'scaleX(1)'
        sample(mask=0x10)
        page.wait_for_selector('#paused:visible')
        assert '手柄已断开' not in page.text_content('#pause-note')
        sample()
        # Let the released Menu reach the input reader before the next press.
        seen = poll.call_count
        for _ in range(60):
            if poll.call_count >= seen + 3:
                break
            page.wait_for_timeout(20)
        assert poll.call_count >= seen + 3
        sample(mask=0x10)
        page.wait_for_selector('#hud:visible')
        sample()
        snapshot.update(status='empty', pads=[])
        page.wait_for_selector('#pause-note:text("手柄已断开")')
        assert len(output.frames) == count
        page.click('#exit')
        # A real loss during launch must time out without ever rolling.
        sample()
        snapshot['status'] = 'ok'
        page.wait_for_selector('#input span:text-is("手柄")')
        page.route('**/drive/gamepad', deferred_reports)
        sample(mask=0x10)
        page.wait_for_selector('#pad-alert:text("正在确认手柄输入")')
        page.wait_for_selector('#pause-note:text("未收到新的外设读数")')
        assert '18 m' in page.text_content('#progress')
        sample()
        page.unroute('**/drive/gamepad', deferred_reports)
        page.click('#exit')
        page.click('#garage-setup')
        page.click('[data-pad=""]')
        # The earlier FFB disconnect test left the T300 physically absent.
        page.wait_for_selector('#source:text("等待 T300")')
        assert page.is_disabled('#ffb-start')
        snapshots.update(status='ok', pads=[wheel])
        page.wait_for_selector('#ffb-start:enabled')
        assert len(output.frames) == count
        page.click('nav [data-go=home]')


def suspension_trial(page):
    # Exercise both PB families through real restarts and telemetry export.
    page.click('#garage-setup')
    page.check('[name=chassis][value=stock]')
    page.click('#lab-toggle')
    page.click('[data-group="悬架"]')
    assert page.is_hidden('#suspension-preview')
    assert page.is_hidden('[data-group="随动定位"]')
    page.click('#dynamic-suspension')
    assert page.text_content('[data-axle=F] [data-camber]') == '−0.85°'
    assert page.text_content('[data-axle=R] [data-toe]') == '+0.070°'
    assert page.text_content('[data-axle=F] [data-bar]') == '+560'
    page.click('[data-shift="-4"]')
    assert float(page.input_value('#lab-barF')) == 7.2
    assert float(page.input_value('#lab-barR')) == 12.4
    assert page.text_content('[data-axle=F] [data-bar]') == '+360'
    page.click('[data-group="随动定位"]')
    page.fill('#lab-camberGainF', '-1.25')
    page.press('#lab-camberGainF', 'Enter')
    page.press('[data-travel]', 'Home')
    assert page.text_content('[data-axle=F] [data-camber]') == '+1.75°'
    page.click('[data-group="减振器"]')
    assert page.text_content('.sp-legend [data-axle=F] b') == '+454 N'
    page.fill('#lab-fastBumpF', '90')
    page.press('#lab-fastBumpF', 'Enter')
    assert page.text_content('.sp-legend [data-axle=F] b') == '+538 N'
    page.check('[name=chassis][value=track]')
    assert float(page.input_value('#lab-fastBumpF')) == 72
    page.check('[name=chassis][value=stock]')
    page.reload()
    page.wait_for_selector('#start:enabled')
    page.wait_for_selector('#input span:text("T300 RS GT")')
    assert '动态胎 · 动态悬架' in page.text_content('#garage-label')
    page.click('#start')
    page.wait_for_selector('#paused:visible, #validity:text("计时中"):visible')
    if page.is_visible('#paused'):
        assert '画面中断' in page.text_content('#pause-note'), page.text_content('#pause-note')
        page.click('#resume')
    for dynamic in (True, False):
        page.wait_for_selector('#validity:text("计时中")')
        page.keyboard.press('t')
        page.wait_for_selector('.ra-engineering:visible')
        assert '动态悬架' in page.text_content('.ra-note')
        for label in ('动态外倾角', '动态束角', '减振器速度', '减振器力', '防倾杆力'):
            page.select_option('.ra-engineering select', label=label)
            assert '四轮共用纵轴' in page.text_content('.ra-engineering span')
            values = page.locator('[data-val]').all_text_contents()
            assert len(values) == 4 and all(math.isfinite(float(v)) for v in values)
        with page.expect_download() as download:
            page.click('.ra-export')
        assert ('-lab4-' if dynamic else '-lab3-') in download.value.suggested_filename
        lines = Path(download.value.path()).read_text().splitlines()
        row = dict(zip(lines[0].split(','), lines[-1].split(','), strict=True))
        assert row['set_suspension'] == '1' and int(row['set_dynamicTyres']) == int(dynamic)
        assert ('fl_tread_c' in row) == dynamic
        assert row['set_barF'] == '7.2' and row['set_fastBumpF'] == '90'
        assert row['set_camberGainF'] == '-1.25'
        assert float(row['fl_bar_n']) == -float(row['fr_bar_n'])
        assert float(row['fl_damper_m_s']) * float(row['fl_damper_n']) >= 0
        page.click('nav [data-go=setup]')
        page.click('#dynamic-tyres')
        if not dynamic:
            page.set_viewport_size({'width': 390, 'height': 844})
            for group in ('悬架', '随动定位', '减振器'):
                page.click('[data-group="' + group + '"]')
                assert page.locator('#setup').evaluate('e=>e.scrollWidth<=e.clientWidth')
            page.click('#lab-reset')
            page.click('#dynamic-suspension')
            assert page.is_hidden('#suspension-preview')
            assert page.is_visible('#lab-springF')
            page.click('#lab-toggle')
        page.click('nav [data-go=home]')
        page.click('#restart' if dynamic else '#exit')


def wheel_trial(page):
    page.set_viewport_size({'width': 1366, 'height': 768})
    page.click('#garage-setup')
    page.click('#lab-toggle')
    assert page.is_hidden('#wheel-abs')
    page.click('#dynamic-suspension')
    page.click('#dynamic-wheels')
    page.reload()
    page.wait_for_selector('#input span:text("T300 RS GT")')
    assert 'ABS ON' in page.text_content('#garage-label')
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.locator('#garage').evaluate('e=>e.scrollWidth<=e.clientWidth')
    assert page.locator('#garage-setup').bounding_box()['y'] >= page.locator('#paints').evaluate(
        'e=>e.getBoundingClientRect().bottom')
    page.set_viewport_size({'width': 1366, 'height': 768})
    for enabled in (True, False):
        page.click('#start' if enabled else '#restart')
        page.wait_for_selector('#validity:text("计时中")')
        assert page.text_content('#abs-state') == ('ABS ON' if enabled else 'ABS OFF')
        page.keyboard.down('s')
        state = 'active' if enabled else 'lock'
        page.wait_for_selector(f'#abs-live[data-state={state}] span[data-state={state}]')
        page.wait_for_selector('#kmh:text-is("0")')
        page.keyboard.up('s')
        page.keyboard.press('t')
        page.wait_for_selector('.ra-engineering:visible')
        for label in ('纵向滑移率', '制动转矩', 'ABS 减压', '轮周速度'):
            page.select_option('.ra-engineering select', label=label)
            assert page.locator('[data-val]').count() == 4
        assert page.locator('.ra-chart path[stroke-dasharray="2 3"]').count() == 4
        with page.expect_download() as download:
            page.click('.ra-export')
        lines = Path(download.value.path()).read_text().splitlines()
        rows = [dict(zip(lines[0].split(','), line.split(','), strict=True)) for line in lines[1:]]
        assert rows[-1]['set_abs'] == str(int(enabled))
        assert rows[-1]['set_wheels'] == rows[-1]['set_suspension'] == rows[-1]['set_dynamicTyres'] == '1'
        assert any(float(r['fl_abs_release_pct']) > 0 for r in rows) == enabled
        if not enabled:
            assert any(float(r['speed_km_h']) > 15 and float(r['fl_wheel_km_h']) == 0 for r in rows)
        page.click('nav [data-go=setup]')
        page.click('#wheel-abs')
        if not enabled:
            page.click('#lab-toggle')
        page.click('nav [data-go=home]')
    page.click('#exit')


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

            def ready():
                page.wait_for_selector('#start:enabled, #loading span:text("加载失败")')
                assert page.is_enabled('#start'), (page.text_content('#loading span'), errors)

            page.goto(server.origin + '/')
            ready()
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
            # Inspect reset synchronously after the app's key handler. A
            # moving start can already have advanced by the next UI query.
            page.evaluate("""window.addEventListener('keydown', () => {
              window.resetDial = [document.querySelector('#lateral-g').textContent,
                                  document.querySelector('#g-vector').getAttribute('x2')];
            }, {once:true})""")
            page.keyboard.press('r')
            page.wait_for_selector('#clock:text("0:00.000")')
            assert page.text_content('#kit-name') == '赛道套件'
            assert page.text_content('#esc.off') == 'ESP OFF'
            assert page.evaluate('window.resetDial') == ['0.00', '0']
            page.evaluate("window.dispatchEvent(new Event('blur'))")
            page.wait_for_selector('#paused')
            page.evaluate("window.dispatchEvent(new Event('focus'))")
            page.click('#exit')
            assert page.text_content('#garage-label') == '赛道套件 · ESP OFF'
            page.reload()
            ready()
            assert page.text_content('#garage-label') == '赛道套件 · ESP OFF'
            page.click('nav [data-go=setup]')
            assert page.is_checked('[name=chassis][value=track]')
            assert page.get_attribute('#esp', 'aria-pressed') == 'false'
            page.click('#esp')
            page.select_option('#camera-mode', 'chase')
            page.select_option('#quality', '.55')
            # Warm the newly reloaded WebGL scene with FFB disarmed. Shader
            # compilation in software can exceed the 110 ms safety window.
            page.click('nav [data-go=home]')
            page.click('#start')
            page.wait_for_selector('#validity:text("计时中")')
            page.keyboard.press('Escape')
            page.click('#exit')
            assert not output.frames
            page.click('#garage-setup')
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
            assert output.frames[1] == {'op': 'frame', 'session': 'test-session', 'seq': 1, 'nm': 0}, (
                output.frames, page.text_content('#notice'))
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
            # A tuning change applies on restart and must not arm FFB.
            page.click('#garage-setup')
            page.click('#lab-toggle')
            assert page.get_attribute('#dynamic-tyres', 'aria-pressed') == 'true'
            # Pick the original engineering mode first. Its charts, PB keys
            # and CSV columns must remain available after a page reload.
            page.click('#dynamic-tyres')
            assert 'Hz' in page.text_content('#lab-front')
            page.fill('#lab-springF', '51.2')
            page.press('#lab-springF', 'Enter')
            page.check('[name=chassis][value=stock]')
            assert float(page.input_value('#lab-springF')) == 34.5
            page.check('[name=chassis][value=track]')
            assert float(page.input_value('#lab-springF')) == 51.2
            page.click('[data-group="车轮定位"]')
            page.fill('#lab-camberF', '-2.1')
            page.press('#lab-camberF', 'Enter')
            page.click('[data-group="环境"]')
            page.fill('#lab-tempC', '0')
            page.press('#lab-tempC', 'Enter')
            assert '1.194' in page.text_content('#lab-rho')
            page.reload()
            ready()
            assert page.text_content('#garage-label') == '赛道调校 · ESP ON'
            page.click('#start')
            page.keyboard.down('w')
            page.wait_for_selector('#validity:text("计时中")')
            assert page.is_visible('#engine-live') and float(page.text_content('#boost')) > 0
            assert page.is_hidden('#tyre-display')
            page.keyboard.up('w')
            page.keyboard.press('t')
            page.wait_for_selector('.ra-engineering:visible')
            for label in ['过弯响应', 'ESP 干预', '轮胎侧偏角', '车轮转角', '垂向轮荷', '悬架行程', '进气与动力']:
                page.select_option('.ra-engineering select', label=label)
                assert page.locator('.ra-channel').count() == 4
                assert all(math.isfinite(float(v)) for v in page.locator('[data-val]').all_text_contents())
            assert abs(float(page.text_content('[data-val="2"]')) - 1.194) <= .002
            with page.expect_download() as download:
                page.click('.ra-export')
            assert 'track-esp-on-lab1-' in download.value.suggested_filename
            lines = Path(download.value.path()).read_text().splitlines()
            sample = dict(zip(lines[0].split(','), lines[-1].split(','), strict=True))
            assert sample['set_camberF'] == '-2.1' and sample['set_springF'] == '51.2'
            assert float(sample['fl_load_n']) > 0 and float(sample['boost_bar']) > 0
            assert 'fl_tread_c' not in sample
            page.click('nav [data-go=setup]')
            page.click('#dynamic-tyres')
            assert '重新发车' in page.text_content('#setup-info')
            page.click('nav [data-go=home]')
            assert '动态胎' in page.text_content('#restart')
            page.click('#restart')
            page.wait_for_selector('#tyre-display:visible')
            assert page.locator('#tyre-display [data-band="cold"]').count() == 4
            assert page.text_content('#tyre-display [data-wheel="FL"] .tyre-pressure') == '230'
            page.keyboard.down('w')
            page.wait_for_selector('#validity:text("计时中")')
            page.keyboard.up('w')
            page.keyboard.press('t')
            page.wait_for_selector('.ra-engineering:visible')
            for label in ['胎面温度', '胎体温度', '热态胎压', '轮胎磨损', '有效侧偏角', '抓地倍率']:
                page.select_option('.ra-engineering select', label=label)
                values = page.locator('[data-val]').all_text_contents()
                assert len(values) == 4 and all(math.isfinite(float(v)) for v in values)
            with page.expect_download() as download:
                page.click('.ra-export')
            assert 'track-esp-on-lab2-' in download.value.suggested_filename
            lines = Path(download.value.path()).read_text().splitlines()
            hot = dict(zip(lines[0].split(','), lines[-1].split(','), strict=True))
            assert hot['set_dynamicTyres'] == '1'
            assert float(hot['fl_tread_c']) > 0 and float(hot['rr_core_c']) > 0
            assert float(hot['fl_pressure_kpa']) > 230 and float(hot['fl_wear_pct']) > 0
            page.click('nav [data-go=setup]')
            page.click('#lab-reset')
            assert '重新发车' in page.text_content('#setup-info')
            page.click('#lab-toggle')
            page.click('nav [data-go=home]')
            page.click('#resume')
            assert page.is_visible('#engine-live') and page.is_visible('#tyre-display')
            page.keyboard.press('r')
            page.wait_for_selector('#engine-live', state='hidden')
            assert page.is_hidden('#tyre-display')
            assert page.text_content('#kit-name') == '赛道套件'
            page.keyboard.press('Escape')
            page.click('#exit')
            assert sum(f['op'] == 'arm' for f in output.frames) == 1
            gamepad_drive(page, output, snapshots, pad)
            suspension_trial(page)
            wheel_trial(page)
            assert sum(f['op'] == 'arm' for f in output.frames) == 1
            page.set_viewport_size({'width': 390, 'height': 844})
            page.wait_for_timeout(380)
            assert page.evaluate('document.body.scrollWidth<=innerWidth')
            assert page.is_visible('#start')
            page.click('#garage-setup')
            assert page.is_visible('#esp') and page.is_visible('[name=chassis][value=stock]')
            page.click('#lab-toggle')
            page.click('[data-group="进排气"]')
            assert page.locator('#setup').evaluate('e=>e.scrollWidth<=e.clientWidth')
            assert not errors, errors
            browser.close()
        finally:
            server.shutdown()
            thread.join()
    print('Racing UI, setup, tyres, suspension, ABS, lap, CSV, gamepad, pause, T300, simulated FFB and loopback passed.')


if __name__ == '__main__':
    run()
