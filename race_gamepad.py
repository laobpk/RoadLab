"""On-demand, read-only XInput snapshots for the racing server."""
import ctypes as ct
from functools import lru_cache
import struct
import sys
import threading
import time


# XINPUT_STATE: packet counter, button mask, LT, RT, LX, LY, RX, RY.
_STATE = struct.Struct('<IHBBhhhh')
_lock = threading.Lock()
_retry = [0.0] * 4


@lru_cache(maxsize=1)
def _get_state():
    if sys.platform == 'win32':
        for dll in ('xinput1_4.dll', 'xinput9_1_0.dll'):
            try:
                read = ct.WinDLL(dll, winmode=0x800).XInputGetState  # System32 only
                read.argtypes = (ct.c_uint32, ct.c_void_p)
                read.restype = ct.c_uint32
                return read
            except (OSError, AttributeError):
                continue
    return None


def _pad(index, report):
    _, mask, lt, rt, lx, ly, rx, ry = _STATE.unpack(report)

    def axis(value):
        return value / (32768 if value < 0 else 32767)

    def digital(bit):
        held = bool(mask & bit)
        return {'value': int(held), 'pressed': held}

    # Standard Gamepad order. The public API does not report the Guide button.
    buttons = [digital(bit) for bit in (0x1000, 0x2000, 0x4000, 0x8000, 0x100, 0x200)]
    buttons.extend({'value': value / 255, 'pressed': value > 30} for value in (lt, rt))
    buttons.extend(digital(bit) for bit in (0x20, 0x10, 0x40, 0x80, 1, 2, 4, 8, 0))
    return {'id': f'XInput {index + 1}', 'index': index, 'connected': True,
            'mapping': 'standard', 'axes': [axis(lx), -axis(ly), axis(rx), -axis(ry)],
            'buttons': buttons}


def sample():
    read = _get_state()
    if read is None:
        return {'status': 'unsupported', 'pads': [], 'message': '本机不支持 XInput，请使用浏览器手柄。'}

    pads = []
    # Active slots are always read live. Only remember when to probe unused
    # slots again. No previous input can survive a disconnect or read failure.
    with _lock:
        now = time.monotonic()
        for index, retry in enumerate(_retry):
            if now < retry:
                continue
            state = ct.create_string_buffer(_STATE.size)
            try:
                ready = read(index, state) == 0
            except OSError:
                ready = False
            if ready:
                pads.append(_pad(index, state))
            else:
                _retry[index] = now + .5
    if pads:
        return {'status': 'ok', 'pads': pads, 'message': f'已连接 {len(pads)} 个 XInput 手柄。'}
    return {'status': 'empty', 'pads': [], 'message': '未找到 XInput 手柄。'}
