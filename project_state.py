"""Local handoff snapshot. Prints no paths, trip names, remote URLs or private notes."""
import re
import shutil
import subprocess

from recorder_paths import ROOT, PATHS, status


def repository(folder):
    # An outer workspace may also have a .git. Never report it as a nested checkout.
    if not (folder / '.git').exists():
        return '未连接'
    if not shutil.which('git'):
        return '未找到 Git'

    def git(*args):
        return subprocess.run(['git', '--no-optional-locks', '-C', str(folder), *args],
                              capture_output=True, check=True, timeout=15,
                              encoding='utf8', errors='replace').stdout

    try:
        head = git('rev-parse', '--short', 'HEAD').strip()
        branch = git('branch', '--show-current').strip() or 'HEAD'
        raw = git('status', '--porcelain=v2', '--branch', '-z', '-uno').split('\0')
        delta = next((r[12:] for r in raw if r.startswith('# branch.ab ')), '无跟踪分支')
        modified = sum(row.startswith(('1 ', '2 ', 'u ')) for row in raw)
        # Count files, including untracked reports, rather than collapsed directories.
        extra = git('ls-files', '-z', '--others', '--exclude-standard').count('\0')
        return f'{branch}  {head}  {delta}  已跟踪改动 {modified}  未跟踪 {extra}'
    except (OSError, subprocess.SubprocessError):
        return '未能读取版本，请在对应目录查看 git status -sb'


def summary(root, paths):
    for name, folder in [('智驾', root), ('赛车', root.parent / 'RoadLab-Racing'),
                         ('采集', paths['recorder'])]:
        yield f'{name}  {repository(folder)}'
    s = status(paths)
    cache = root / 'build/gpu-trips'
    count = sum(1 for p in cache.glob('*/analysis.json')
                if re.fullmatch('[0-9]{8}_[0-9]{6}', p.parent.name))
    yield (f"行程目录 {s['sessions']}  含 GPS 与 IMU 文件 {s['sessionsWithGpsAndImuFiles']}  "
           f"Daily 缓存 {count}")
    for key, name in [('profiles', '采样报告'), ('scenes', '场景'), ('replay', '回放依赖')]:
        yield f"{name}  {sum(s[key].values())}/{len(s[key])}"
    yield '版本差按本地跟踪分支统计。这里只检查文件存在，快照校验用 recorder_snapshot.py。'


if __name__ == '__main__':
    print(*summary(ROOT, PATHS), sep='\n')
