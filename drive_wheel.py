"""Read-only Windows snapshots. ReadFile and WinMM only run on local requests."""
import ctypes as ct
import struct
import sys
import threading
import time
from functools import lru_cache


_AXES = "XYZRUV"
_RETURN_AXES_BUTTONS = 0x3F | 0x80  # JOY_RETURNX through V, JOY_RETURNBUTTONS
_ABSENT = (2, 6, 167)  # MMSYSERR_BADDEVICEID / NODRIVER / JOYERR_UNPLUGGED
_T300_ID = 0x044F, 0xB66E
_T300_AXES = ('X', 'Y', 'Rz', 'Slider')
_T300_MAX = (65535, 1023, 1023, 1023)


class _JoyInfoEx(ct.Structure):
    _fields_ = [(name, ct.c_uint32) for name in (
        "dwSize dwFlags dwXpos dwYpos dwZpos dwRpos dwUpos dwVpos dwButtons "
        "dwButtonNumber dwPOV dwReserved1 dwReserved2"
    ).split()]


class _JoyCapsW(ct.Structure):
    # Fixed-width UTF-16 buffers also keep the Windows layout in portable tests.
    _fields_ = [
        ("wMid", ct.c_uint16), ("wPid", ct.c_uint16), ("szPname", ct.c_uint16 * 32),
        *((name, ct.c_uint32) for name in (
            "wXmin wXmax wYmin wYmax wZmin wZmax wNumButtons wPeriodMin wPeriodMax "
            "wRmin wRmax wUmin wUmax wVmin wVmax wCaps wMaxAxes wNumAxes wMaxButtons"
        ).split()),
        ("szRegKey", ct.c_uint16 * 32), ("szOEMVxD", ct.c_uint16 * 260),
    ]


@lru_cache(maxsize=1)
def _driver():
    api = ct.WinDLL("winmm.dll", winmode=0x800)  # LOAD_LIBRARY_SEARCH_SYSTEM32
    api.joyGetNumDevs.argtypes = []
    api.joyGetNumDevs.restype = ct.c_uint
    api.joyGetPosEx.argtypes = [ct.c_uint, ct.POINTER(_JoyInfoEx)]
    api.joyGetPosEx.restype = ct.c_uint
    api.joyGetDevCapsW.argtypes = [ct.c_size_t, ct.POINTER(_JoyCapsW), ct.c_uint]
    api.joyGetDevCapsW.restype = ct.c_uint
    return api


class _Overlapped(ct.Structure):
    _fields_ = [('internal', ct.c_size_t), ('count', ct.c_size_t),
                ('offset', ct.c_uint32 * 2), ('event', ct.c_void_p)]


@lru_cache(maxsize=1)
def _hid_api():
    """Only system libraries. No output, feature, control or force-feedback calls."""
    cm, hid, kernel = (ct.WinDLL(n + '.dll', winmode=0x800, use_last_error=True)
                       for n in ('cfgmgr32', 'hid', 'kernel32'))
    ptr, uint, string = ct.c_void_p, ct.c_uint32, ct.c_wchar_p
    for func, result, args in (
        (hid.HidD_GetHidGuid, None, [ptr]),
        (cm.CM_Get_Device_Interface_List_SizeW, uint, [ptr, ptr, string, uint]),
        (cm.CM_Get_Device_Interface_ListW, uint, [ptr, string, ptr, uint, uint]),
        (kernel.CreateFileW, ptr, [string, uint, uint, ptr, uint, uint, ptr]),
        (kernel.CloseHandle, ct.c_int, [ptr]),
        (kernel.ReadFile, ct.c_int, [ptr, ptr, uint, ptr, ptr]),
        (kernel.CancelIoEx, ct.c_int, [ptr, ptr]),
        (kernel.GetOverlappedResult, ct.c_int, [ptr, ptr, ptr, ct.c_int]),
        (kernel.WaitForSingleObject, uint, [ptr, uint]),
    ):
        func.argtypes, func.restype = args, result
    guid = (ct.c_uint32 * 4)()
    hid.HidD_GetHidGuid(guid)
    return cm, guid, kernel


def _t300_paths():
    cm, guid, _ = _hid_api()
    size = ct.c_uint32()
    # Only present interfaces. Retry if a hot-plug grew the list between calls.
    for _ in range(2):
        if cm.CM_Get_Device_Interface_List_SizeW(ct.byref(size), guid, None, 0):
            break
        paths = ct.create_unicode_buffer(size.value)
        if not cm.CM_Get_Device_Interface_ListW(guid, None, paths, len(paths), 0):
            return sorted(p for p in paths[:].split('\0')
                          if p.lower().startswith(r'\\?\hid#vid_044f&pid_b66e#'))
    raise OSError("HID enumeration failed")


def _t300_pad(index, report):
    # B66E report 7: HID Generic Desktop usages 30, 31, 35, 36 (hex).
    # Separate pedals: Y = brake, Rz = gas, Slider 0 = clutch. Released is +1.
    if len(report) != 64 or report[0] != 7:
        return None
    *raw, mask = struct.unpack_from('<4H2xH', report, 1)
    if any(v > maximum for v, maximum in zip(raw, _T300_MAX)):
        return None
    return {
        "id": "Thrustmaster T300RS · HID X Y Rz Slider", "index": index,
        "mapping": "", "connected": True,
        "axes": [round(2 * v / m - 1, 6) for v, m in zip(raw, _T300_MAX)],
        "axisNames": list(_T300_AXES), "rawAxes": raw,
        "buttons": [{"value": (mask >> i) & 1, "pressed": bool(mask & (1 << i))}
                    for i in range(13)],
    }


class _T300Reader:
    """A shared read handle keeps the HID input queue between HTTP threads."""
    def __init__(self, path):
        self.kernel = _hid_api()[2]
        # GENERIC_READ, SHARE_READ | SHARE_WRITE, OPEN_EXISTING, OVERLAPPED.
        self.handle = self.kernel.CreateFileW(path, 0x80000000, 3, None, 3, 0x40000000, None)
        if self.handle == ct.c_void_p(-1).value:
            raise ct.WinError(ct.get_last_error())
        self.report = None
        self.updated = self.used = time.monotonic()

    def close(self):
        self.kernel.CloseHandle(self.handle)

    def read(self, wait_ms):
        # Only one I/O at a time per handle under _hid_lock. With a null
        # event, Windows signals the file handle when the read completes.
        api, handle = self.kernel, self.handle
        buf, count, overlap = (ct.c_ubyte * 64)(), ct.c_uint32(), _Overlapped()
        op = ct.byref(overlap)
        if not api.ReadFile(handle, buf, len(buf), ct.byref(count), op):
            error = ct.get_last_error()
            if error != 997:  # ERROR_IO_PENDING
                raise ct.WinError(error)
            if api.WaitForSingleObject(handle, wait_ms) != 0:
                api.CancelIoEx(handle, op)
        # Also join cancelled reads before the stack buffers go out of scope.
        if not api.GetOverlappedResult(handle, op, ct.byref(count), True):
            error = ct.get_last_error()
            if error == 995:  # ERROR_OPERATION_ABORTED
                return None
            raise ct.WinError(error)
        return bytes(buf[:count.value])

    def snapshot(self, index):
        self.used = time.monotonic()
        # Drain queued changes to the newest frame, with bounded work.
        for turn in range(64):
            data = self.read(16 if turn == 0 and self.report is None else 0)
            if data is None:
                break
            if data and data[0] == 7:
                self.report = data
                self.updated = time.monotonic()
        # This wheel sends a heartbeat every 250 ms at rest. Never keep an
        # old throttle signal if the stream stops, even on a live USB path.
        if self.report and time.monotonic() - self.updated <= .4:
            return _t300_pad(index, self.report)
        return None


_hid_lock = threading.Lock()
_readers = {}
_expiry = None


def _expire_readers():
    """Handle cleanup only. No timer polls input or stores a history."""
    global _expiry
    with _hid_lock:
        _expiry = None
        _cleanup()


def _cleanup():
    global _expiry
    now = time.monotonic()
    for path, reader in list(_readers.items()):
        if now - reader.used >= 1:
            _readers.pop(path).close()
    if _readers and _expiry is None:
        delay = max(.01, 1 - (now - min(r.used for r in _readers.values())))
        _expiry = threading.Timer(delay, _expire_readers)
        _expiry.daemon = True
        _expiry.start()


def _t300_pads(indices):
    with _hid_lock:
        paths = _t300_paths()
        for old, reader in list(_readers.items()):
            # After a hidden tab, stall or navigation, do not replay queued
            # input. This matches the page's 180 ms loss-of-input watchdog.
            if old not in paths or time.monotonic() - reader.used > .18:
                _readers.pop(old).close()
        pads, failed = [], False
        for i, path in enumerate(paths):
            index = indices[i] if i < len(indices) else 16 + i
            try:
                if path not in _readers:
                    _readers[path] = _T300Reader(path)
                pad = _readers[path].snapshot(index)
                if pad:
                    if len(paths) > 1:
                        pad['id'] += f' · {i + 1}'
                    pads.append(pad)
            except OSError:
                failed = True
                if path in _readers:
                    _readers.pop(path).close()
        _cleanup()
        return pads, len(paths), failed


def _pad(index, pos, caps):
    axes, names = [], []
    for i, axis in enumerate(_AXES):
        # Optional axes are the independent JOYCAPS_HASZ/HASR/HASU/HASV flags.
        if i >= 2 and not (caps.wCaps & (1 << (i - 2))):
            continue
        low = getattr(caps, "w" + axis + "min")
        high = getattr(caps, "w" + axis + "max")
        if high <= low:
            continue
        value = getattr(pos, "dw" + axis + "pos")
        axes.append(round(max(-1, min(1, 2 * (value - low) / (high - low) - 1)), 6))
        names.append(axis)
    buttons = []
    for i in range(min(caps.wNumButtons, 32)):
        down = bool(pos.dwButtons & (1 << i))
        buttons.append({"value": int(down), "pressed": down})
    name = bytes(caps.szPname).decode("utf-16le", errors="replace").partition("\0")[0].strip()
    # Slot and axis layout are part of the saved binding key. Two identical
    # controllers must not exchange bindings when the first one disconnects.
    label = f"{name or '游戏控制器'} · WinMM {index + 1} {''.join(names)}"
    return {"id": label, "index": index, "mapping": "", "connected": True,
            "axes": axes, "buttons": buttons}


def sample():
    """Return Gamepad-shaped data. Importing this module never opens a driver."""
    if sys.platform != "win32":
        return {"status": "unsupported", "pads": [], "message": "本机读取需要 Windows，请使用浏览器模式。"}
    pads, error, t300_indices = [], None, []
    try:
        api = _driver()
        # The count is the driver's capacity, not the number currently plugged in.
        for index in range(min(api.joyGetNumDevs(), 16)):
            pos = _JoyInfoEx(dwSize=ct.sizeof(_JoyInfoEx), dwFlags=_RETURN_AXES_BUTTONS)
            code = api.joyGetPosEx(index, ct.byref(pos))
            if code in _ABSENT:
                continue
            if code:
                error = code
                continue
            caps = _JoyCapsW()
            code = api.joyGetDevCapsW(index, ct.byref(caps), ct.sizeof(caps))
            if code:
                error = code
                continue
            if (caps.wMid, caps.wPid) == _T300_ID:
                # On a new HTTP worker WinMM often reports a fictitious
                # midpoint for every pedal. Never mix that with the real HID.
                t300_indices.append(index)
                continue
            pad = _pad(index, pos, caps)
            if pad["axes"] or pad["buttons"]:
                pads.append(pad)
    except (OSError, AttributeError, ct.ArgumentError):
        error = 'WinMM'
    try:
        wheels, count, failed = _t300_pads(t300_indices)
    except (OSError, AttributeError, ct.ArgumentError):
        wheels, count, failed = [], 0, bool(t300_indices)
    pads = wheels + pads
    if failed:
        return {"status": "ok" if pads else "error", "pads": pads,
                "message": "暂时无法读取 T300，请确认其他程序未独占方向盘。"}
    if max(count, len(t300_indices)) > len(wheels):
        return {"status": "ok" if pads else "waiting", "pads": pads,
                "message": "已识别 T300，正在等待方向盘和踏板的 HID 输入。"}
    if pads:
        return {"status": "ok", "pads": pads, "message": f"Windows 已连接 {len(pads)} 个控制器。"}
    if error:
        if error == 'WinMM':
            return {"status": "error", "pads": [], "message": "无法调用 Windows 游戏控制器接口，请检查系统驱动。"}
        return {"status": "error", "pads": [], "message": f"WinMM 读取失败（{error}），请检查控制器驱动。"}
    return {"status": "empty", "pads": [], "message": "WinMM 未发现控制器，请在 Windows 的 joy.cpl 中检查设备。"}
