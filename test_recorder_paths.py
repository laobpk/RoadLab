"""The simulator and its optional diagnostic must work without private data."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from recorder_paths import resolve_paths, status


class RecorderPathsTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.config = self.root/'recorder.local.json'

    def test_clean_checkout_read_only(self):
        paths = resolve_paths(self.root, {})
        self.assertEqual(paths['replay'], self.root/'private/replay')
        result = status(paths)
        self.assertEqual(result['sessions'], 0)
        self.assertFalse(any(result['profiles'].values()))
        self.assertFalse(any(result['replay'].values()))
        self.assertEqual(list(self.root.iterdir()), [])

    def test_env_precedes_local_and_never_selects_another_model(self):
        self.config.write_text(json.dumps(dict(recorder='app', reports='saved reports',
                                               sessions='data', replay='archive/tools/replay')))
        env = {'ROADLAB_RECORDER': str(self.root/'new app'), 'ROADLAB_REPORTS': 'new reports'}
        paths = resolve_paths(self.root, env)
        self.assertEqual(paths['recorder'], self.root/'new app')
        self.assertEqual(paths['reports'], self.root/'new reports')
        self.assertEqual(paths['sessions'], self.root/'data')
        self.assertEqual(paths['replay'], self.root/'archive/tools/replay')
        override = resolve_paths(self.root, {'ROADLAB_REPLAY': 'selected'})
        self.assertEqual(override['replay'], self.root/'selected')
        self.assertEqual(override['reports'], self.root/'saved reports')

    def test_invalid_settings_rejected(self):
        for text in ('{', '[]', '{"replay": ""}', '{"repaly": "typo"}'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                self.config.write_text(text)
                resolve_paths(self.root, {})

    def test_anonymous_counts_do_not_open_captures(self):
        paths = resolve_paths(self.root, {'ROADLAB_SESSIONS': 'private trips'})
        for name in ('trip-1', 'trip-2'):
            folder = paths['sessions']/name
            folder.mkdir(parents=True)
            (folder/'session.json').write_bytes(b'\xff')
        (folder/'gps.csv').touch()
        (folder/'imu.csv').touch()
        result = status(paths)
        self.assertEqual(result['sessions'], 2)
        self.assertEqual(result['sessionsWithGpsAndImuFiles'], 1)
        self.assertNotIn('trip', json.dumps(result))


if __name__ == '__main__':
    unittest.main()
