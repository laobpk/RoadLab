"""Synthetic ADB responses only. No phone, platform-tools, models or recordings."""
import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import pull_recorder as imp


DAY = '20261229'
TRIP = DAY + '_193325'


def session(name=TRIP, status='STOPPED'):
    files = {f: b'synthetic' for f in imp.REQUIRED}
    files['session.json'] = json.dumps(dict(id=name, status=status, cameraMp4='camera.mp4')).encode()
    return files


class ImportTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)/'trip folder with spaces'
        self.remote = {TRIP: session()}
        self.devices = ['a unauthorized model:SM_F7310', 'b device model:SM_F7310x',
                        'c offline model:SM_F7310', 'test device product:b5 model:SM_F7310 transport_id:4']
        self.pulled = []
        self.corrupt = set()
        adb = patch.object(imp, '_adb', return_value='C:/Android Tools/adb.exe')
        run = patch.object(subprocess, 'run', side_effect=self.simulate)
        self.addCleanup(adb.stop)
        self.addCleanup(run.stop)
        adb.start()
        self.run_mock = run.start()

    def simulate(self, args, **kwargs):
        self.assertEqual(args[0], 'C:/Android Tools/adb.exe')
        self.assertTrue(kwargs['capture_output'] and kwargs['check'])
        self.assertFalse(kwargs.get('shell'))
        if args[1:] == ('devices', '-l'):
            lines = ['List of devices attached', *self.devices, '']
        else:
            self.assertEqual(args[1:3], ('-s', 'test'))
            op, arg = args[3:5]
            if (op, arg) == ('shell', 'find'):
                top = args[5]
                self.assertEqual(args[6:9], ('-maxdepth', '1', '-type'))
                if top == imp.REMOTE:
                    self.assertEqual(args[9], 'd')
                    lines = [top, *(top+'/'+name for name in self.remote)]
                else:
                    self.assertEqual(args[9], 'f')
                    self.assertTrue(top.startswith(imp.REMOTE+'/'))
                    lines = [top+'/'+f for f in self.remote[top.split('/')[-1]]]
            elif (op, arg) == ('pull', '-a'):
                remote, dest = args[5:]
                folder, name, f = remote.rsplit('/', 2)
                self.assertEqual(folder, imp.REMOTE)
                self.assertEqual(Path(dest).parent.parent.parent, self.root)
                self.pulled.append((name, f))
                Path(dest).write_bytes(self.remote[name][f])
                lines = []
            elif (op, arg) == ('shell', 'sha256sum'):
                lines = []
                for remote in args[5:]:
                    folder, name, f = remote.rsplit('/', 2)
                    self.assertEqual(folder, imp.REMOTE)
                    content = b'different' if f in self.corrupt else self.remote[name][f]
                    lines.append(hashlib.sha256(content).hexdigest()+'  '+remote)
            else:
                self.fail('Unexpected ADB operation')
        return subprocess.CompletedProcess(args, 0, '\r\n'.join(lines).encode(), b'ignored diagnostic')

    def test_inclusive_transfer_skip_existing_and_ignore_unrelated_files(self):
        self.remote[TRIP].update({'obd.csv': b'signals', 'stop_trace.jsonl': b'stop',
                                  'camera_capabilities.txt': b'camera', 'perception.jsonl': b'boxes',
                                  'irrelevant.onnx': b'model', '../bad.csv': b'not a file'})
        for name in ('20261228_000000', '20261230_235959', '20261332_276099',
                     '20261229_193326/../../tmp', '20261230_000000;'):
            self.remote[name] = session(name)
        other = '20261230_235959'
        self.assertEqual(imp.pull_new(DAY, self.root), [self.root/TRIP, self.root/other])
        self.assertEqual({p.name for p in (self.root/TRIP).iterdir()},
                         imp.REQUIRED | {'obd.csv', 'stop_trace.jsonl', 'camera_capabilities.txt', 'perception.jsonl'})
        self.assertEqual({k for k, f in self.pulled}, {TRIP, other})
        (self.root/TRIP/'camera.mp4').write_bytes(b'existing')
        self.pulled.clear()
        self.assertEqual(imp.pull_new(DAY, self.root), [])
        self.assertEqual(self.pulled, [])
        self.assertEqual((self.root/TRIP/'camera.mp4').read_bytes(), b'existing')

    def test_incomplete_or_live(self):
        for files in [session(status='RECORDING'), session(status='ERROR'), session('different'),
                      {**session(), 'session.json': b'{'}, {**session(), 'camera.mp4': b''},
                      {k:v for k,v in session().items() if k != 'imu.csv'}]:
            self.remote[TRIP] = files
            self.assertEqual(imp.pull_new(DAY, self.root), [])
            self.assertEqual(list(self.root.iterdir()), [])

    def test_each_corrupt_file_aborts_without_publishing(self):
        self.remote[TRIP]['obd.csv'] = b'optional'
        for file in self.remote[TRIP]:
            self.corrupt = {file}
            with self.assertRaisesRegex(RuntimeError, 'SHA-256'):
                imp.pull_new(DAY, self.root)
            self.assertEqual(list(self.root.iterdir()), [])

    def test_invalid_time_never_calls_adb(self):
        for day in ('202612', '20260230', '2026-12-29', '20261229x'):
            with self.assertRaises(ValueError):
                imp.pull_new(day, self.root)
        self.run_mock.assert_not_called()

    def test_absent_unauthorized_and_ambiguous(self):
        for devices in ([], self.devices[:-1], self.devices + ['second device model:SM_F7310']):
            self.devices = devices
            with self.assertRaises(RuntimeError):
                imp.pull_new(DAY, self.root)
        self.assertFalse(self.root.exists())

    def test_failure_redacts_arguments_and_cleans_staging(self):
        def fail_on_pull(args, **kwargs):
            if 'pull' in args:
                raise subprocess.CalledProcessError(1, args, stderr=b'private identifier')
            return self.simulate(args, **kwargs)
        self.run_mock.side_effect = fail_on_pull
        with self.assertRaises(RuntimeError) as err:
            imp.pull_new(DAY, self.root)
        self.assertNotIn(TRIP, str(err.exception))
        self.assertNotIn('private', str(err.exception))
        self.assertEqual(list(self.root.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
