"""Local ADAS Recorder inputs. None are needed for the native simulator."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFAULTS = dict(recorder='adas-recorder', sessions='sessions', reports='reports', replay='replay')
SCENE_DIR = '20261213_scene'
CLIPS = ('works', 'morning', 'night')


def resolve_paths(root=ROOT, env=None):
    """Each input is independent. Changing the app must never switch the model."""
    env = os.environ if env is None else env
    config = root/'recorder.local.json'
    try:
        local = json.loads(config.read_text(encoding='utf-8-sig'))
    except FileNotFoundError:
        local = {}
    except (OSError, ValueError) as exc:
        raise ValueError('无法读取 recorder.local.json，请检查权限及 JSON 格式') from exc
    if not isinstance(local, dict) or local.keys() - DEFAULTS.keys():
        raise ValueError('recorder.local.json 只支持 recorder、sessions、reports、replay')
    paths = {}
    for key, folder in DEFAULTS.items():
        name = 'ROADLAB_' + key.upper()
        value = env.get(name, local.get(key, 'private/' + folder))
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f'请为 {name} 或 {key} 指定有效目录')
        paths[key] = (root / Path(value).expanduser()).resolve()
    return paths


def profiles(reports):
    root = reports/'20261104_fast_validation'
    return {'flip': root/'optimized-one-second/perception.jsonl',
            'fast': root/'optimized-half-second/perception.jsonl'}


def status(paths):
    """Only inspect file names. Do not load models, import external code or read trips."""
    sessions, reports, replay = (paths[k] for k in ('sessions', 'reports', 'replay'))
    folders = []
    if sessions.is_dir():
        folders = [d for d in sessions.iterdir() if d.is_dir() and (d/'session.json').is_file()]
    return {
        'recorderManifest': (paths['recorder']/'app/src/main/AndroidManifest.xml').is_file(),
        'sessionsDirectory': sessions.is_dir(),
        'sessions': len(folders),
        'sessionsWithGpsAndImuFiles': sum((d/'gps.csv').is_file() and (d/'imu.csv').is_file()
                                          for d in folders),
        'profiles': {key: file.is_file() for key, file in profiles(reports).items()},
        'scenes': {name: (reports/SCENE_DIR/name/'run.json').is_file() for name in CLIPS},
        'replay': {name: (replay/name).is_file() for name in (
            'perception.py', 'lane_relation.py', 'experiment_yolop_objects.py', 'export_scene.py',
            'models/manifest.json', 'models/yolox.onnx', 'models/yolop-640.onnx')},
    }


PATHS = resolve_paths()
RECORDER = PATHS['recorder']
SESSIONS = PATHS['sessions']
REPORTS = PATHS['reports']
REPLAY = PATHS['replay']

if __name__ == '__main__':
    print(json.dumps(status(PATHS), indent=2))
