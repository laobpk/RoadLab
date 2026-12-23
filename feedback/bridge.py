"""Single-owner RoadLab FFB transport. Mount only on an authenticated loopback route."""
import math
import secrets
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path

WORKER = Path(__file__).resolve().parents[1] / 'build' / 'roadlab_ffb.exe'
FRAME = struct.Struct('<QQd')


def uptime_ms():
    # Match GetTickCount64 exactly, including the granularity of the Windows timer.
    import ctypes
    tick = ctypes.windll.kernel32.GetTickCount64
    tick.restype = ctypes.c_uint64
    return tick()


def neutral_t300():
    from drive_wheel import sample
    pads = [p for p in sample()['pads'] if p['id'].startswith('Thrustmaster T300RS · HID')]
    if len(pads) != 1:
        return False
    x, brake, gas, clutch = pads[0]['axes']
    return abs(x) <= .05 and min(brake, gas, clutch) >= .92


class Bridge:
    def __init__(self, enabled=False):
        self.enabled = enabled and sys.platform == 'win32' and WORKER.is_file()
        self.lock = threading.Lock()
        self.process = self.session = None

    def _release(self):
        p, self.process, self.session = self.process, None, None
        if p is not None:
            try:
                p.stdin.write(FRAME.pack(0, 0, 0))
            except OSError:
                pass
            p.stdin.close()
            try:
                p.wait(timeout=.4)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
            p.stdout.close()
        return {'active': False}

    def close(self):
        with self.lock:
            return self._release()

    def _arm(self):
        if not self.enabled or self.process or not neutral_t300():
            return {'active': False, 'reason': '请连接唯一的 T300，回正并松开全部踏板。'}
        p = self.process = subprocess.Popen(
            [str(WORKER), '--live-t300'], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            bufsize=0, creationflags=subprocess.CREATE_NO_WINDOW)
        ready = threading.Event()

        def ack():
            if p.stdout.readline(16).strip() == b'READY':
                ready.set()

        threading.Thread(target=ack, daemon=True).start()
        if not ready.wait(1.5) or p.poll() is not None:
            self._release()
            return {'active': False, 'reason': 'DirectInput 未就绪，请检查驱动、设备独占和转向轴。'}
        self.session = secrets.token_urlsafe(24)
        self.sequence = 0
        self.deadline = time.monotonic() + .8
        return {'active': True, 'session': self.session}

    def command(self, data):
        with self.lock:
            try:
                if self.process and self.process.poll() is not None:
                    self._release()
                if not isinstance(data, dict):
                    return self._release()
                if data.get('op') == 'stop':
                    return self._release()
                if data == {'op': 'arm'}:
                    return self._arm()
                if not self.process or data.get('session') != self.session:
                    return {'active': False}
                nm = data.get('nm')
                if (data.get('op') != 'frame' or type(nm) not in (float, int) or
                        not math.isfinite(nm) or abs(nm) > 14.01 or
                        time.monotonic() >= self.deadline or
                        type(data.get('seq')) is not int or data['seq'] != self.sequence + 1 or
                        (self.sequence == 0 and nm != 0)):
                    return self._release()
                self.sequence += 1
                self.deadline = time.monotonic() + .12
                frame = FRAME.pack(uptime_ms(), self.sequence, nm)
                if self.process.stdin.write(frame) != len(frame):
                    return self._release()
                return {'active': True}
            except (OSError, ValueError, OverflowError):
                return self._release()
