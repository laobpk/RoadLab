"""No hardware, HID access or live worker launch in these tests."""
import io
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

from feedback import bridge


class FakeProcess:
    def __init__(self):
        self.stdin, self.stdout = io.BytesIO(), io.BytesIO()
        self.exit = None

    def poll(self):
        return self.exit

    def wait(self, timeout):
        self.exit = 0


class Transport(unittest.TestCase):
    def setUp(self):
        self.b = bridge.Bridge()
        self.p = FakeProcess()
        self.b.process = self.p
        self.b.session = 'owner'
        self.b.sequence = 0
        self.b.deadline = time.monotonic() + .8
        mock = patch.object(bridge, 'uptime_ms', return_value=10)
        mock.start()
        self.addCleanup(mock.stop)

    def send(self, seq=1, nm=0, session='owner'):
        return self.b.command(dict(op='frame', session=session, seq=seq, nm=nm))['active']

    def test_default_off(self):
        with patch.object(bridge, 'neutral_t300', side_effect=AssertionError):
            self.assertFalse(bridge.Bridge().command({'op': 'arm'})['active'])

    def test_owner_and_replay(self):
        self.assertFalse(self.send(session='other'))
        self.assertTrue(self.send())
        self.assertTrue(self.send(2, -12))
        self.assertFalse(self.send(2, -12))
        self.assertTrue(self.p.stdin.closed)
        self.assertFalse(self.send(3, 1))

    def test_disconnect(self):
        self.p.exit = 4
        self.assertFalse(self.send())
        self.assertIsNone(self.b.session)

    def test_nonzero_start(self):
        self.assertFalse(self.send(nm=3))
        self.assertTrue(self.p.stdin.closed)

    def test_nan(self):
        self.assertTrue(self.send())
        self.assertFalse(self.send(2, float('nan')))
        self.assertTrue(self.p.stdin.closed)

    def test_expiry(self):
        self.b.deadline = time.monotonic() - 1
        self.assertFalse(self.send())
        self.assertTrue(self.p.stdin.closed)

    def test_panic(self):
        self.assertTrue(self.send())
        self.assertFalse(self.b.command({'op': 'stop'})['active'])
        self.assertFalse(self.send(2))
        self.assertTrue(self.p.stdin.closed)


@unittest.skipUnless(sys.platform == 'win32' and bridge.WORKER.is_file(), 'build feedback/build_ffb.cmd first')
class Native(unittest.TestCase):
    def setUp(self):
        self.p = subprocess.Popen([str(bridge.WORKER), '--dry-run'], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, bufsize=0)
        self.addCleanup(self.p.__exit__, None, None, None)
        self.assertEqual(self.p.stdout.readline().strip(), b'READY')
        self.write(1, 0)
        self.assertEqual(self.read(), 0)

    def write(self, seq, nm, age=0):
        self.p.stdin.write(bridge.FRAME.pack(bridge.uptime_ms()-age, seq, nm))

    def read(self):
        return int(self.p.stdout.readline().strip())

    def test_limits(self):
        values = []
        for i in range(2, 17):
            time.sleep(.02)
            self.write(i, 14)
            values.append(self.read())
        self.assertEqual(max(values), 500)
        self.assertTrue(all(0 <= b-a <= 81 for a, b in zip([0] + values, values)))
        self.write(17, 0)
        self.assertEqual(self.read(), 0)
        time.sleep(.02)
        self.write(18, -12)
        self.assertLess(self.read(), 0)
        self.write(0, 0)
        self.assertEqual(self.p.wait(timeout=1), 0)

    def test_heartbeat_timeout(self):
        self.assertEqual(self.p.wait(timeout=1), 4)

    def test_stale(self):
        self.write(2, .3, 100)
        self.assertEqual(self.p.wait(timeout=1), 5)

    def test_bad_packet(self):
        self.write(2, float('inf'))
        self.assertEqual(self.p.wait(timeout=1), 5)

    def test_pipe_disconnect(self):
        self.p.stdin.close()
        self.assertEqual(self.p.wait(timeout=1), 0)


if __name__ == '__main__':
    unittest.main()
