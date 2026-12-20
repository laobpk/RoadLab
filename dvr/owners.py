"""Read only Android camera service ownership and eviction events. No frames."""
import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time


def snapshot(text):
    active = text.partition('Active Camera Clients:')[2].partition('Allowed user IDs:')[0]
    if not active.strip():
        raise ValueError('缺少相机服务信息，请检查设备是否允许读取')
    owners = re.findall(r'Camera ID: (\d+),.*?Client Package Name: ([^,\s]+)', active)
    if not owners and active.strip() != '[]':
        raise ValueError('无法识别相机占用列表')
    events = text.partition('Camera service events log')[2]
    changes = re.findall(r'(?m)^\s*(\d\d-\d\d [\d:]+) : (CONNECT|DISCONNECT|EVICT) device (\d+) client (?:for|held by) package ([\w.]+)[^\r\n]*(?:\r?\n\s*- Evicted by device \d+ client for package ([\w.]+))?', events)
    return dict(active=dict(owners), history=[dict(time=t, action=a, id=i, owner=p, by=b or None)
                                              for t,a,i,p,b in changes])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('serial')
    parser.add_argument('--seconds',type=int,default=60,choices=range(1,301),metavar='1..300')
    args = parser.parse_args()
    adb = shutil.which('adb') or str(Path(os.environ['ANDROID_HOME']) / 'platform-tools/adb.exe')
    out = Path(__file__).resolve().parents[1] / 'build' / datetime.now().strftime('owners-%Y%m%d-%H%M%S.jsonl')
    out.parent.mkdir(exist_ok=True)
    print(out,flush=True)
    last = None
    until = time.monotonic() + args.seconds
    with out.open('x',encoding='utf-8') as file:
        while time.monotonic() < until:
            raw = subprocess.check_output([adb,'-s',args.serial,'shell','dumpsys','media.camera'],timeout=8)
            state = snapshot(raw.decode(errors='replace'))
            if state != last:
                now = datetime.now().astimezone().isoformat(timespec='milliseconds')
                print(now,state['active'],state['history'][:1],flush=True)
                print(json.dumps(dict(observed=now,**state)),file=file,flush=True)
                last = state
            time.sleep(1)


if __name__ == '__main__':
    main()
