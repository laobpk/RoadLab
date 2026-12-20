"""Offline WinMM, T300 HID and polling tests. Never read real controllers."""
import ctypes as ct
import json
import struct
from pathlib import Path
from unittest.mock import patch

import drive_wheel as wheel


class FakeWinmm:
    unplugged = False
    fail = 0

    def joyGetNumDevs(self):
        return 16

    def joyGetPosEx(self, i, pointer):
        if i != 4 or self.unplugged:
            return 167
        p = ct.cast(pointer, ct.POINTER(wheel._JoyInfoEx)).contents
        assert p.dwSize == 52 and p.dwFlags == 0xbf
        p.dwXpos, p.dwYpos, p.dwRpos, p.dwVpos = 500, 100, 5100, 70000
        p.dwButtons = (1 << 31) | 1
        return self.fail

    def joyGetDevCapsW(self, i, pointer, size):
        assert i == 4 and size == 728
        c = ct.cast(pointer, ct.POINTER(wheel._JoyCapsW)).contents
        for j, char in enumerate('测试 T300'):
            c.szPname[j] = ord(char)
        c.wCaps, c.wNumButtons = 0x02 | 0x08, 40  # R, V but not Z, U
        c.wXmin, c.wXmax, c.wYmin, c.wYmax = 0, 1000, 100, 900
        c.wRmin, c.wRmax, c.wVmin, c.wVmax = 100, 10100, 0, 65535
        return 0


def test_winmm():
    api = FakeWinmm()
    with patch.object(wheel, '_driver', return_value=api) as driver, \
            patch.object(wheel, '_t300_paths', return_value=[]):
        with patch.object(wheel.sys, 'platform', 'linux'):
            assert wheel.sample()['status'] == 'unsupported'
            driver.assert_not_called()
        with patch.object(wheel.sys, 'platform', 'win32'):
            fields = json.loads(json.dumps(wheel.sample(), allow_nan=False))
            assert fields['status'] == 'ok' and len(fields['pads']) == 1
            pad = fields['pads'][0]
            assert pad['index'] == 4 and pad['mapping'] == '' and '测试 T300' in pad['id']
            assert pad['axes'] == [0, -1, 0, 1]
            assert len(pad['buttons']) == 32
            assert [i for i, b in enumerate(pad['buttons']) if b['pressed']] == [0, 31]
            api.unplugged = True
            assert wheel.sample()['status'] == 'empty' and not wheel.sample()['pads']
            api.unplugged, api.fail = False, 11
            assert wheel.sample()['status'] == 'error'
            driver.side_effect = OSError('missing')
            assert wheel.sample()['status'] == 'error'


def test_t300():
    """A first WinMM snapshot may be all midpoints even with released pedals."""
    class FakeT300(FakeWinmm):
        def joyGetDevCapsW(self, i, pointer, size):
            caps = ct.cast(pointer, ct.POINTER(wheel._JoyCapsW)).contents
            caps.wMid, caps.wPid = 0x044f, 0xb66e
            return 0

    def frame(x, brake=1023, gas=1023, clutch=1023, buttons=0):
        return struct.pack('<B4H2xH51x', 7, x, brake, gas, clutch, buttons)

    resting = frame(32555)
    assert wheel._t300_pad(0, frame(0, 0, 0, 0))['axes'] == [-1] * 4
    assert wheel._t300_pad(0, frame(65535))['axes'] == [1] * 4
    assert wheel._t300_pad(0, frame(100, 1024)) is None
    assert wheel._t300_pad(0, bytes(64)) is None
    assert wheel._t300_pad(0, resting[:-1]) is None
    assert ct.sizeof(wheel._Overlapped) == (32 if ct.sizeof(ct.c_void_p) == 8 else 20)

    with patch.object(wheel.sys, 'platform', 'win32'), \
            patch.object(wheel, '_driver', return_value=FakeT300()) as driver, \
            patch.object(wheel, '_t300_paths', return_value=['B66E']) as paths, \
            patch.object(wheel, '_readers', {}), patch.object(wheel, '_expiry', None), \
            patch.object(wheel, '_hid_api') as api, patch.object(wheel.threading, 'Timer'), \
            patch.object(wheel.time, 'monotonic', return_value=10.) as now, \
            patch.object(wheel._T300Reader, 'read') as read:
        kernel = api.return_value[2]
        kernel.CreateFileW.return_value = 25
        read.side_effect = [None, resting, None, frame(17), frame(65535, gas=0, buttons=0xf001), None]
        result = wheel.sample()
        assert result['status'] == 'waiting' and not result['pads']
        kernel.CreateFileW.assert_called_once_with('B66E', 0x80000000, 3, None, 3, 0x40000000, None)
        result = wheel.sample()
        assert result['status'] == 'ok' and len(result['pads']) == 1
        pad = result['pads'][0]
        assert pad['index'] == 4 and pad['id'] == 'Thrustmaster T300RS · HID X Y Rz Slider'
        assert pad['axisNames'] == ['X', 'Y', 'Rz', 'Slider']
        assert pad['rawAxes'] == [32555, 1023, 1023, 1023] and pad['axes'][1:] == [1] * 3
        pad = wheel.sample()['pads'][0]
        assert pad['axes'] == [1, 1, -1, 1]
        assert len(pad['buttons']) == 13
        assert [i for i, b in enumerate(pad['buttons']) if b['pressed']] == [0, 12]
        read.side_effect = None
        read.return_value = None
        for t in (10.14, 10.28, 10.35):  # a T300 is quiet between 250 ms heartbeats
            now.return_value = t
            assert wheel.sample()['pads'][0]['axes'][2] == -1
        now.return_value = 10.42
        assert not wheel.sample()['pads']  # stale throttle
        now.return_value = 10.70
        assert not wheel.sample()['pads']  # stale queue after navigation
        kernel.CloseHandle.assert_called_once_with(25)
        driver.side_effect = OSError('no WinMM')
        read.side_effect = [resting, None]
        assert wheel.sample()['pads'][0]['rawAxes'][0] == 32555
        paths.return_value = []
        assert not wheel.sample()['pads'] and not wheel._readers
        assert kernel.CloseHandle.call_count == 2
        paths.return_value = ['B66E']
        read.side_effect = [resting, None]
        assert wheel.sample()['status'] == 'ok'
        now.return_value = 12.
        wheel._expire_readers()
        assert not wheel._readers and kernel.CloseHandle.call_count == 3
        driver.side_effect = None
        read.side_effect = OSError("unavailable")
        result = wheel.sample()
        assert result['status'] == 'error' and not result['pads']
        assert not wheel._readers and kernel.CloseHandle.call_count == 4


def test_polling():
    from playwright.sync_api import sync_playwright
    web = Path(__file__).resolve().parent / 'web'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True, args=['--mute-audio'])
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        page.set_default_timeout(6000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))

        def route(r):
            name = r.request.url.rsplit('/', 1)[-1]
            if not name:
                r.fulfill(content_type='text/html', body="""<!doctype html><meta charset="utf-8">
                <meta name="roadlab-wheel" content="fixture-key">
                <script type="module">import {createInput} from './drive_input.js';
                window.io=createInput();</script>""")
            elif name.endswith(('.js', '.css')) and (web / name).is_file():
                r.fulfill(path=web/name, content_type='application/javascript' if name.endswith('.js') else 'text/css')
            else:
                r.abort()

        page.route('**/*', route)
        mock="""window.n=0;window.hide=false;window.stall=false;
        Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
        Object.defineProperty(document,'visibilityState',{get:()=>hide?'hidden':'visible'});
        window.visibility=flag=>{window.hide=flag;document.dispatchEvent(new Event('visibilitychange'))};
        window.pad={id:'T300 RS GT · WinMM 1',axes:[0,-1,-1],buttons:[],mapping:'',connected:true};
        window.data={status:'ok',message:'虚拟设备',pads:[pad]};
        window.badRequest=false;
        window.fetch=async (url,opt)=>{
          n++;
          if(url!=='/drive/wheel'||opt.method!=='GET'||opt.mode!=='same-origin'||
             opt.headers['X-RoadLab-Wheel']!=='fixture-key')window.badRequest=true;
          if(stall)await new Promise(done=>setTimeout(done,330));
          return new Response(JSON.stringify(data));
        }"""
        page.add_init_script(mock)
        page.goto('http://127.0.0.1:8181/')
        ev = page.evaluate

        def stopped():
            count = ev('n')
            page.wait_for_timeout(240)
            assert ev('n') == count

        ev('io.openWheel()')
        stopped()
        assert ev('n') == 0
        page.click('[data-source=windows]')
        page.wait_for_selector('[data-devices]:text("T300")')
        page.click('[data-close]')
        page.wait_for_function('!io.modal()')
        stopped()
        ev('io.openWheel()')
        page.click('[data-source=windows]')
        page.wait_for_selector('[data-devices]:text("T300")')
        assert page.input_value('[data-preset]') == 't300'
        page.click('[data-wizard]')
        for axes in ([0,-1,-1], [-1,-1,-1], [1,-1,-1], [0,1,-1], [0,-1,1], [0,-1,-1]):
            ev('axes=>pad.axes=axes', axes)
            page.wait_for_timeout(90)
            page.click('[data-capture]')
        assert page.is_hidden('[data-guide]')
        page.click('[data-save]')
        page.wait_for_selector('dialog[open]', state='hidden')
        assert ev("!!localStorage['roadlab.drive.wheel.winmm']&&!localStorage['roadlab.drive.wheel']")
        saved=page.context.storage_state()
        ev('io.read();pad.axes[1]=1')
        page.wait_for_function('io.read().gas===1')
        ev("data={status:'empty',pads:[],message:'设备断开'}")
        page.wait_for_function('!io.read().connected')
        assert not ev('io.read().gas')
        ev("data={status:'ok',pads:[pad],message:'重新连接'}")
        page.wait_for_function('io.read().connected')
        assert not ev('io.read().gas')  # held throttle must not rearm on reconnect
        ev('pad.axes[1]=-1')
        page.wait_for_timeout(100)
        ev('io.read();pad.axes[1]=1')
        page.wait_for_function('io.read().gas===1')
        ev('visibility(true)')
        stopped()
        assert not ev('io.read().connected') and not ev('io.read().gas')
        ev('visibility(false)')
        page.wait_for_function('io.read().connected')
        assert not ev('io.read().gas')  # release before rearming
        ev('pad.axes[1]=-1')
        page.wait_for_timeout(100)
        ev('io.read();pad.axes[1]=1')
        page.wait_for_function('io.read().gas===1')
        ev('stall=true')
        page.wait_for_timeout(240)
        assert not ev('io.read().gas')
        ev('stall=false;io.openWheel()')
        page.click('[data-source=browser]')
        stopped()
        assert not ev('io.read().connected')
        ev("data={status:'unsupported',pads:[],message:'请使用浏览器模式'}")
        page.click('[data-source=windows]')
        page.wait_for_selector('[data-win-status]:text("浏览器模式")')
        stopped()
        assert not ev('badRequest')
        page.reload()
        stopped()
        assert ev("n===0&&io.wheelState().enabled")
        page.wait_for_function('io.read().connected&&io.wheelState().armed')
        assert ev('io.wheelState().source') == 'windows'
        page.wait_for_timeout(1150)
        stopped()
        ev('pad.axes[1]=1')
        page.wait_for_function('io.read().connected&&io.wheelState().waitingNeutral')
        assert ev('io.read().gas') == 0
        ev('pad.axes[1]=-1')
        page.wait_for_function('io.read().connected&&io.wheelState().armed')
        ev("window.dispatchEvent(new Event('blur'))")
        stopped()
        assert not ev('io.read().connected')
        ev("window.dispatchEvent(new Event('focus'))")
        page.wait_for_function('io.read().connected&&io.wheelState().armed')
        ev("pad.id='Other wheel with same axes'")
        page.wait_for_function('!io.read().connected')
        assert not ev('io.wheelState().armed')
        ev("pad.id='T300 RS GT · WinMM 1'")
        page.wait_for_function('io.read().connected&&io.wheelState().armed')
        ev('io.openWheel()')
        page.click('[data-source=browser]')
        stopped()
        page.click('[data-close]')
        page.wait_for_function('!io.modal()&&io.read().connected&&io.wheelState().armed')
        ev('io.openWheel()')
        page.click('[data-off]')
        page.wait_for_function('!io.modal()')
        assert ev("io.wheelState().source==='off'&&!io.read().connected")
        page.reload()
        assert not ev('io.read().connected')
        stopped()
        assert ev('n') == 0 and not errors, errors
        # An older explicit disable left the WinMM preset but cleared the
        # browser binding. It must still win over a saved T300 on migration.
        ev("""const blank=JSON.parse(localStorage['roadlab.drive.wheel.winmm']);
        for(const k of ['steer','gas','brake'])blank[k].src='';
        localStorage['roadlab.drive.wheel']=JSON.stringify(blank);
        localStorage.removeItem('roadlab.drive.wheel.source')""")
        page.reload()
        assert ev("!io.read().connected&&io.wheelState().source==='off'")
        stopped()
        # No source marker and a single, valid legacy T300 should restore
        # automatically, including across a new document in the same profile.
        ev("localStorage.removeItem('roadlab.drive.wheel')")
        page.reload()
        page.wait_for_function("io.read().connected&&io.wheelState().armed")
        assert ev("io.wheelState().source==='windows'&&!badRequest")
        assert ev("""()=>{
          const f={manual:true,time:1,x:0,z:0,speed:14,accel:0,steer:0,gas:.1,brake:0,gap:null,limit:16,yawRate:0};
          if(!io.recording()||io.sample(.1,f)!==undefined||io.sample(.1,f)!==true)return false;
          io.flushSamples();
          return JSON.parse(localStorage['roadlab.drive.rows']).length===1;
        }""")
        assert not errors,errors
        # Start another browser session using only the persistent origin data.
        page.close()
        session=browser.new_context(storage_state=saved,service_workers='block')
        new=session.new_page()
        new.set_default_timeout(5000)
        new.route('**/*',route)
        new.add_init_script(mock)
        new.goto('http://127.0.0.1:8181/')
        new.wait_for_function("io.read().connected&&io.wheelState().armed")
        assert new.evaluate("io.wheelState().source==='windows'&&!badRequest")
        new.evaluate("pad.axes[1]=1")
        new.wait_for_function("io.read().gas===1")
        session.close()
        browser.close()


if __name__ == '__main__':
    test_winmm()
    test_t300()
    test_polling()
    print('WinMM ABI, T300 HID snapshots, source switching, visibility, timeouts and persistent selection passed')
