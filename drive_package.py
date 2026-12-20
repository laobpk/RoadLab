"""Build a portable simulator. Source mode still works without Node or a bundle."""
from base64 import b64encode
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import json
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
BUILD = ROOT / 'build'
OUTPUT = BUILD / 'RoadLab-1.5.html'
STAMP = BUILD / 'drive-package.json'


def inputs():
    return sorted([Path(__file__).resolve(), WEB/'drive.html', WEB/'three.js', WEB/'three.LICENSE.txt',
                   *WEB.glob('drive*.js'), *WEB.glob('drive*.css'), *(WEB/'trips').glob('*.jpg')])


def fingerprint():
    h = sha256()
    for p in inputs():
        h.update(p.name.encode())
        h.update(sha256(p.read_bytes()).digest())
    return h.hexdigest()


def digest(data):
    return b64encode(sha256(data).digest()).decode('ascii')


def build():
    BUILD.mkdir(exist_ok=True)
    compiler = BUILD / 'drive-tools/node_modules/@esbuild/win32-x64/esbuild.exe'
    if not compiler.exists():
        compiler = shutil.which('esbuild')
    if not compiler:
        raise RuntimeError('Install esbuild or @esbuild/win32-x64 in build/drive-tools')
    stamp = fingerprint()
    app = subprocess.run([str(compiler), 'web/drive.js', '--bundle', '--format=iife',
                          '--target=es2020', '--define:import.meta.url=location.href',
                          '--minify', '--charset=utf8', '--legal-comments=inline'],
                         cwd=ROOT, check=True, stdout=subprocess.PIPE).stdout.decode('utf8')
    page = (WEB/'drive.html').read_text(encoding='utf8')
    page = page.replace('<body>', '<link rel="stylesheet" href="drive_input.css"><body>')
    def stylesheet(match):
        name = match.group(1)
        css = (WEB/name).read_text(encoding='utf8')
        return f'<style data-file="{name}">{css}</style>'
    page = re.sub(r'<link rel="stylesheet" href="(drive\w*\.css)">', stylesheet, page)
    covers = {p.stem:'data:image/jpeg;base64,' + b64encode(p.read_bytes()).decode('ascii')
              for p in sorted((WEB/'trips').glob('*.jpg'))}
    license_text = (WEB/'three.LICENSE.txt').read_text(encoding='utf8')
    scripts = [(WEB/'drive_boot.js').read_text(encoding='utf8'),
               'window.roadLabCovers='+json.dumps(covers)+';\n'+app.replace('\r\n','\n')]
    assert all('</script' not in s.lower() for s in scripts)
    tag = '<script src="drive_boot.js" data-modules></script>'
    assert page.count(tag) == 1
    page = page.replace(tag, '<!--\n'+license_text+'\n-->'+''.join('<script>'+s+'</script>' for s in scripts))
    data = page.encode('utf8')
    assert stamp == fingerprint(), 'Sources changed during packaging'
    OUTPUT.write_bytes(data)
    STAMP.write_text(json.dumps(dict(sources=stamp, content=digest(data),
                         scripts=[digest(s.encode('utf8')) for s in scripts])), encoding='utf8')
    print(OUTPUT, len(data), 'bytes')


@lru_cache(maxsize=1)
def _read_current(_versions):
    info = json.loads(STAMP.read_text(encoding='utf8'))
    if info['sources'] != fingerprint():
        return None
    data = OUTPUT.read_bytes()
    hashes = info['scripts']
    if info['content'] != digest(data) or len(hashes)!=2 or not all(
            re.fullmatch(r'[A-Za-z0-9+/]{43}=', x) for x in hashes):
        return None
    return data, ' '.join("'sha256-"+x+"'" for x in hashes)


def current_package():
    """Serve the snapshot only while both it and its source files are current."""
    try:
        versions = tuple((p.name, p.stat().st_mtime_ns, p.stat().st_size) for p in [OUTPUT, STAMP, *inputs()])
        return _read_current(versions)
    except (OSError, ValueError, KeyError, TypeError):
        return None


if __name__ == '__main__':
    build()

