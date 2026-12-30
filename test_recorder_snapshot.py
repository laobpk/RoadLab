"""Exercise snapshot creation and verification with synthetic files only."""
import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import recorder_snapshot as snapshot
from recorder_paths import CLIPS, SCENE_DIR, profiles


class RecorderSnapshotTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.source = root / 'old recorder'
        self.dest = root / 'snapshot'
        self.manifest = self.dest / snapshot.MANIFEST
        replay = self.source / 'tools/replay'
        reports = self.source / 'reports'
        scene = reports / SCENE_DIR
        self.files = {}

        def fixture(file, data=b'example'):
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            name = file.relative_to(self.source).as_posix().removeprefix('tools/')
            self.files[name] = [len(data), file.stat().st_mtime_ns, hashlib.sha256(data).hexdigest()]

        for name in ('perception', 'experiment_yolop_objects', 'lane_relation', 'export_scene', 'extra'):
            fixture(replay / (name + '.py'))
        models = []
        for name in ('yolop-640.onnx', 'yolox.onnx', 'yolox_m.onnx'):
            data = name.encode()
            fixture(replay / 'models' / name, data)
            models.append(dict(file=name, sha256=hashlib.sha256(data).hexdigest()))
        for name in ('LICENSE-YOLOP', 'LICENSE-YOLOX'):
            fixture(replay / 'models' / name)
        fixture(replay / 'models/manifest.json', json.dumps(dict(models=models)).encode())
        for file in profiles(reports).values():
            fixture(file)
        fixture(scene / 'comparison.mp4')
        for clip in CLIPS:
            fixture(scene / clip / 'run.json')

    def test_freeze_selects_runtime_only_and_preserves_metadata(self):
        for name in ('tools/replay/.venv/extra.py', 'tools/replay/models/broken.partial',
                     'reports/camera.mp4', 'app/private.csv'):
            file = self.source / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.touch()
        snapshot.freeze(self.source, self.dest)
        copied = {p.relative_to(self.dest).as_posix() for p in self.dest.rglob('*') if p.is_file()}
        self.assertEqual(copied, set(self.files) | {snapshot.MANIFEST})
        self.assertEqual(json.loads(self.manifest.read_text(encoding='utf8')), self.files)
        total = sum(row[0] for row in self.files.values())
        self.assertEqual(snapshot.verify(self.dest), (len(self.files), total))

    def test_missing_inputs_fail_before_writing(self):
        for name in ('tools/replay/export_scene.py', 'tools/replay/models/yolox.onnx',
                     f'reports/{SCENE_DIR}/comparison.mp4'):
            with self.subTest(name=name):
                file = self.source / name
                data = file.read_bytes()
                file.unlink()
                with self.assertRaises(FileNotFoundError):
                    snapshot.freeze(self.source, self.dest)
                self.assertFalse(self.dest.exists())
                file.write_bytes(data)

    def test_bad_model_hash_fails_before_writing(self):
        (self.source / 'tools/replay/models/yolox.onnx').write_bytes(b'changed')
        with self.assertRaises(ValueError):
            snapshot.freeze(self.source, self.dest)
        self.assertFalse(self.dest.exists())

    def test_model_list_must_specify_each_digest_once(self):
        file = self.source / 'tools/replay/models/manifest.json'
        rows = json.loads(file.read_text(encoding='utf8'))['models']
        for items in ([], rows[1:], rows + rows[:1], [dict(file=rows[0]['file']), *rows[1:]]):
            with self.subTest(items=items):
                file.write_text(json.dumps(dict(models=items)), encoding='utf8')
                with self.assertRaises(ValueError):
                    snapshot.freeze(self.source, self.dest)
                self.assertFalse(self.dest.exists())

    def test_existing_destination_is_untouched(self):
        self.dest.mkdir()
        self.manifest.write_bytes(b'previous')
        with self.assertRaises(FileExistsError):
            snapshot.freeze(self.source, self.dest)
        self.assertEqual(list(self.dest.iterdir()), [self.manifest])
        self.assertEqual(self.manifest.read_bytes(), b'previous')

    def test_verify_checks_mtime_and_digest_independently(self):
        snapshot.freeze(self.source, self.dest)
        file = self.dest / 'replay/perception.py'
        stamp = file.stat().st_mtime_ns
        os.utime(file, ns=(stamp, stamp - 2_000_000_000))
        with self.assertRaises(ValueError):
            snapshot.verify(self.dest)
        file.write_bytes(b'X' * file.stat().st_size)
        os.utime(file, ns=(stamp, stamp))
        with self.assertRaises(ValueError):
            snapshot.verify(self.dest)

    def test_verify_rejects_empty_manifest_and_paths_outside_snapshot(self):
        snapshot.freeze(self.source, self.dest)
        outside = self.source / 'tools/replay/perception.py'
        entry = self.files['replay/perception.py']
        for records in ({}, self.files | {'../old recorder/tools/replay/perception.py': entry},
                        self.files | {str(outside): entry}):
            with self.subTest(records=records), patch.object(snapshot, 'record') as read:
                self.manifest.write_text(json.dumps(records), encoding='utf8')
                with self.assertRaises(ValueError):
                    snapshot.verify(self.dest)
                read.assert_not_called()

    def test_verify_requires_complete_inventory_and_ignores_bytecode(self):
        snapshot.freeze(self.source, self.dest)
        cache = self.dest / 'replay/__pycache__'
        cache.mkdir()
        (cache / 'perception.cpython-311.pyc').touch()
        self.assertEqual(snapshot.verify(self.dest)[0], len(self.files))
        for name in ('replay/extra.py', 'replay/models/yolox_m.onnx', f'reports/{SCENE_DIR}/comparison.mp4'):
            with self.subTest(name=name):
                records = self.files.copy()
                del records[name]
                self.manifest.write_text(json.dumps(records), encoding='utf8')
                with self.assertRaises(ValueError):
                    snapshot.verify(self.dest)

    def test_verify_rejects_missing_required_clip_with_or_without_entry(self):
        snapshot.freeze(self.source, self.dest)
        clip = f'reports/{SCENE_DIR}/comparison.mp4'
        (self.dest / clip).unlink()
        with self.assertRaises(ValueError):
            snapshot.verify(self.dest)
        del self.files[clip]
        self.manifest.write_text(json.dumps(self.files), encoding='utf8')
        with self.assertRaises(ValueError):
            snapshot.verify(self.dest)

    def test_verify_rechecks_model_list_even_with_matching_outer_digest(self):
        snapshot.freeze(self.source, self.dest)
        name = 'replay/models/manifest.json'
        file = self.dest / name
        file.write_bytes(b'{"models": []}')
        self.files[name] = snapshot.record(file)
        self.manifest.write_text(json.dumps(self.files), encoding='utf8')
        with self.assertRaises(ValueError):
            snapshot.verify(self.dest)


if __name__ == '__main__':
    unittest.main()
