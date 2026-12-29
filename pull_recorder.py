"""Read-only USB import of completed Z Flip5 video trips, using Android platform-tools.

    python -B -X utf8 pull_recorder.py --since 20261229

No phone files are changed. Existing local directories are never merged or replaced.
"""
import argparse
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

from recorder_paths import SESSIONS


REMOTE = '/sdcard/Android/data/com.example.adasrecorder/files/ADAS'
REQUIRED = {'session.json', 'camera.mp4', 'camera_timestamps.csv', 'imu.csv', 'gps.csv', 'health.csv'}
OPTIONAL = {'camera_capabilities.txt', 'stop_trace.jsonl', 'perception-config.json',
            'perception.jsonl', 'cone-candidates.jsonl', 'obd.csv'}


def _adb():
    executable = shutil.which('adb')
    if executable:
        return executable
    for key in ('ANDROID_HOME', 'ANDROID_SDK_ROOT', 'LOCALAPPDATA'):
        if os.environ.get(key):
            root = Path(os.environ[key])
            if key == 'LOCALAPPDATA':
                root /= 'Android'
            path = root / 'platform-tools' / 'adb.exe'
            if path.is_file():
                return str(path)
    raise RuntimeError('未找到 Android platform-tools 中的 adb')


def _run(*args, timeout=30):
    # No host shell. Do not echo serials, command lines or filenames in diagnostics.
    try:
        p = subprocess.run(args, capture_output=True, check=True, timeout=timeout,
                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.SubprocessError):
        raise RuntimeError('ADB 读取失败，请检查 USB 连接、授权和录制目录') from None
    return p.stdout.decode('utf-8', errors='replace').splitlines()


def _phone():
    adb = _adb()
    matches = []
    for line in _run(adb, 'devices', '-l'):
        fields = line.split()
        if len(fields) >= 3 and fields[1] == 'device' and 'model:SM_F7310' in fields[2:]:
            matches.append(fields[0])
    if len(matches) != 1:
        raise RuntimeError('请连接且仅连接一台已授权的 Z Flip5（SM_F7310）')
    return adb, '-s', matches[0]


def _children(phone, root, kind):
    # Android find does not follow symbolic links by default. Only direct entries
    # passing the date or filename allow-list below can reach later commands.
    prefix = root + '/'
    return {line[len(prefix):] for line in
            _run(*phone, 'shell', 'find', root, '-maxdepth', '1', '-type', kind)
            if line.startswith(prefix)}


def _sha256(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def _copy(phone, name, stage):
    source = REMOTE + '/' + name
    files = _children(phone, source, 'f')
    if not REQUIRED <= files:
        return False
    stage.mkdir()

    def pull(filename):
        _run(*phone, 'pull', '-a', source+'/'+filename, str(stage/filename), timeout=3600)

    pull('session.json')
    try:
        info = json.loads((stage/'session.json').read_text(encoding='utf-8-sig'))
    except ValueError:
        return False  # May be in the middle of being updated.
    if (not isinstance(info, dict) or info.get('status') != 'STOPPED' or info.get('id') != name
            or info.get('cameraMp4', 'camera.mp4') != 'camera.mp4'):
        return False
    names = sorted(files & (REQUIRED | OPTIONAL))
    for filename in names:
        if filename != 'session.json':
            pull(filename)

    # Verify every byte, including the original manifest, before publication.
    expected = {source+'/'+f: _sha256(stage/f) for f in names}
    lines = _run(*phone, 'shell', 'sha256sum', *expected, timeout=1800)
    actual = {}
    for line in lines:
        parts = line.split(maxsplit=1)
        if len(parts) == 2:
            actual[parts[1]] = parts[0].lower()
    if expected != actual:
        raise RuntimeError('手机与本地文件的 SHA-256 校验不一致，未发布此行程')
    return all((stage/f).stat().st_size > 0 for f in REQUIRED)


def pull_new(since: str, sessions=SESSIONS) -> list[Path]:
    """Import video sessions starting on or after the phone-local date YYYYMMDD."""
    try:
        if not re.fullmatch(r'[0-9]{8}', since):
            raise ValueError
        datetime.strptime(since, '%Y%m%d')
    except (TypeError, ValueError):
        raise ValueError('起始日期应为有效的 YYYYMMDD') from None
    phone = _phone()
    root = Path(sessions)
    root.mkdir(parents=True, exist_ok=True)
    imported = []
    for name in sorted(_children(phone, REMOTE, 'd')):
        if not re.fullmatch(r'[0-9]{8}_[0-9]{6}', name) or name[:8] < since:
            continue
        try:
            datetime.strptime(name, '%Y%m%d_%H%M%S')
        except ValueError:
            continue
        target = root / name
        if os.path.lexists(target):
            continue
        # Nest below an extra level so scanners never see a partial session.
        with TemporaryDirectory(dir=root, prefix='.import-') as tmp:
            stage = Path(tmp)/name
            if not _copy(phone, name, stage) or os.path.lexists(target):
                continue
            stage.rename(target)
            imported.append(target)
    return imported


def main():
    parser = argparse.ArgumentParser(description='从 Z Flip5 导入已停止且完整的视频行程')
    parser.add_argument('--since', required=True, metavar='YYYYMMDD', help='包含当天，以手机日期为准')
    args = parser.parse_args()
    try:
        added = pull_new(args.since)
    except (ValueError, RuntimeError) as e:
        parser.error(str(e))
    except OSError:
        parser.error('本机写入失败，请检查行程目录权限和可用空间')
    print('本次新增并校验通过的行程数', len(added))


if __name__ == '__main__':
    main()
