"""Read-only, parked CS11_A4 engineering preview capture and offline comparison."""
import argparse
from datetime import datetime
import io
import json
import os
from pathlib import Path
import re
import subprocess
import time

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
PKG = 'com.desaysv.engmode'
SIZE = (2560, 1600)
# Coordinates measured on this specific engineering screen. Exclude the floating widget.
BOXES = [(0, 156, 1280, 601), (1280, 156, 2560, 601),
         (0, 656, 1280, 1101), (1280, 656, 2560, 1101)]
MASK = (800, 0, 1280, 350)


def counters(activity, camera):
    if not re.search(r'mResumedActivity:.*' + re.escape(PKG) + '/', activity):
        raise ValueError('工程模式不在前台')
    clients = camera.partition('Active Camera Clients:')[2].partition('Allowed user IDs:')[0]
    ids = re.findall(r'Camera ID: (\d+),.*?Client Package Name: ([^,\s]+)', clients)
    if sorted(ids) != [(str(i), PKG) for i in range(4)]:
        raise ValueError('未检测到工程模式同时打开四路相机')
    result = {}
    for key, block in re.findall(r'Device (\d+) is open\.(.*?)(?=Device \d+ is open\.|\Z)', camera, re.S):
        matches = re.findall(r'Frames produced: (\d+), last timestamp: (\d+) ns', block)
        if len(matches) != 1 or not re.search(r'Dims: 1280 x 800, format 0x11\b', block):
            raise ValueError('预览流格式或计数器与本车样本不符')
        result[key] = list(map(int, matches[0]))
    if set(result) != set('0123'):
        raise ValueError('缺少四路计数器')
    return result


def capture(serial):
    home = os.environ.get('ANDROID_HOME')
    adb = str(Path(home) / 'platform-tools' / 'adb.exe') if home else 'adb'

    def read(*args):
        return subprocess.check_output([adb, '-s', serial, *args], timeout=15)

    def state():
        return counters(read('shell', 'dumpsys', 'activity', 'activities').decode(errors='replace'),
                        read('shell', 'dumpsys', 'media.camera').decode(errors='replace'))

    if read('shell', 'getprop', 'ro.product.model').strip() != b'CS11_A4':
        raise ValueError('仅支持已验证的 CS11_A4 屏幕布局')
    path = ROOT / 'build' / datetime.now().strftime('avm-%Y%m%d-%H%M%S')
    for label in ('A', 'B'):
        counts = state()
        raw = read('exec-out', 'screencap', '-p', '-d', '1')
        state()
        with Image.open(io.BytesIO(raw)) as screen:
            if screen.size != SIZE or screen.format != 'PNG':
                raise ValueError('屏幕尺寸或编码不匹配')
            screen.verify()
        if label == 'A':
            path.mkdir(parents=True)
        (path / (label + '.png')).write_bytes(raw)
        (path / (label + '.json')).write_text(json.dumps(counts))
        if label == 'A':
            time.sleep(1)
    return path


def report(path):
    data = []
    for label in ('A', 'B'):
        with Image.open(path / (label + '.png')) as screen:
            if screen.size != SIZE:
                raise ValueError('预览尺寸不匹配')
            gray = np.array(screen.convert('L'), dtype=np.int16)
        data.append((gray, json.loads((path / (label + '.json')).read_text())))
    (a, start), (b, end) = data
    rates = {}
    for key in '0123':
        frames, ns = (hi - lo for hi, lo in zip(end[key], start[key]))
        if frames <= 0 or ns <= 0:
            raise ValueError('计数器已重置或流未更新')
        rates[key] = dict(frames=frames, elapsed_ns=ns, fps=round(frames * 1e9 / ns, 3))
    tiles = []
    for i, (x, y, right, bottom) in enumerate(BOXES):
        one, two = a[y:bottom, x:right], b[y:bottom, x:right]
        valid = np.ones(one.shape, bool)
        if i == 0:
            x0, y0, x1, y1 = MASK
            valid[y0:y1, x0:x1] = False
        delta = np.abs(one[valid] - two[valid])
        tiles.append(dict(label=f'AVM{i+1}', box=[x,y,right,bottom], mask=MASK if i==0 else None,
                          luma_change=round(float(delta.mean()), 2),
                          luma_std=round(float(one[valid].std()), 2)))
    info = dict(source='engineering-screen', calibrated=False, camera_to_tile=None,
                camera_service=rates, tiles=tiles)
    (path / 'summary.json').write_text(json.dumps(info, indent=2))
    html = (ROOT / 'avm_preview.html').read_text(encoding='utf-8')
    (path / 'index.html').write_text(html.replace('/*REPORT*/null', json.dumps(info)), encoding='utf-8')
    print(path / 'index.html')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    mode = cli.add_mutually_exclusive_group(required=True)
    mode.add_argument('--offline', type=Path, help='采样目录，包含 A/B.png 和 A/B.json')
    mode.add_argument('--parked-serial', help='仅限已停稳挂 P 挡，且工程模式四路画面已打开时填写 ADB 序列号')
    args = cli.parse_args()
    report(args.offline or capture(args.parked_serial))
