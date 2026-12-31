"""Synthetic XInput reports and the loopback route. Never opens a controller."""
import http.client
import json
import struct
import threading
import unittest
from unittest.mock import patch

import race_gamepad as gamepad
from race_server import RaceServer


class GamepadTest(unittest.TestCase):
    def test_standard_axes_and_separate_triggers(self):
        report = struct.pack('<IHBBhhhh', 42, 0, 77, 255, -32768, 32767, 32767, -32768)
        pad = gamepad._pad(2, report)
        self.assertEqual((pad['id'], pad['index'], pad['mapping']), ('XInput 3', 2, 'standard'))
        self.assertEqual(pad['axes'], [-1, -1, 1, 1])
        self.assertEqual(len(pad['buttons']), 17)
        self.assertEqual(pad['buttons'][6:8], [
            {'value': 77 / 255, 'pressed': True}, {'value': 1, 'pressed': True}])

    def test_buttons(self):
        for bit, index in enumerate((12, 13, 14, 15, 9, 8, 10, 11, 4, 5, None, None, 0, 1, 2, 3)):
            report = struct.pack('<IH10x', 3, 1 << bit)
            buttons = gamepad._pad(0, report)['buttons']
            self.assertEqual([i for i, b in enumerate(buttons) if b['pressed']],
                             [] if index is None else [index])

    def test_live_updates_disconnect_and_reconnect(self):
        devices = {0: 255, 3: 0}
        calls = []

        def read(index, state):
            calls.append(index)
            if index not in devices:
                return 1167
            state.raw = struct.pack('<IHBB8x', 1, 0, 0, devices[index])
            return 0

        with patch.object(gamepad, '_get_state', return_value=read), \
                patch.object(gamepad, '_retry', [0.] * 4), \
                patch.object(gamepad.time, 'monotonic', return_value=1.) as clock:
            pads = gamepad.sample()['pads']
            self.assertEqual([p['index'] for p in pads], [0, 3])
            self.assertEqual(pads[0]['buttons'][7]['value'], 1)
            self.assertEqual(calls, [0, 1, 2, 3])
            calls.clear()
            devices[0] = 0
            self.assertEqual(gamepad.sample()['pads'][0]['buttons'][7]['value'], 0)
            self.assertEqual(calls, [0, 3])
            del devices[0]
            self.assertEqual([p['id'] for p in gamepad.sample()['pads']], ['XInput 4'])
            devices.clear()
            self.assertEqual(gamepad.sample()['status'], 'empty')
            devices[0] = 50
            clock.return_value += .51
            self.assertEqual(gamepad.sample()['pads'][0]['buttons'][7]['value'], 50 / 255)

    def test_missing_api(self):
        with patch.object(gamepad, '_get_state', return_value=None):
            snapshot = gamepad.sample()
            self.assertEqual(snapshot['status'], 'unsupported')
            self.assertEqual(snapshot['pads'], [])

    def test_authorized_get_only(self):
        fixture = {'status': 'ok', 'pads': [gamepad._pad(0, bytes(16))], 'message': 'fixture'}
        with patch.object(gamepad, 'sample', return_value=fixture) as sample, RaceServer(0) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            conn = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=2)
            headers = {'X-RoadLab-Wheel': server.key, 'Sec-Fetch-Site': 'same-origin',
                       'Sec-Fetch-Mode': 'same-origin', 'Sec-Fetch-Dest': 'empty'}

            def request(method='GET', path='/drive/gamepad', **overrides):
                conn.request(method, path, headers={**headers, **overrides})
                response = conn.getresponse()
                return response.status, response.read()

            try:
                self.assertIn(b'<meta name="roadlab-gamepad" content="xinput">', request(path='/')[1])
                self.assertEqual(request('HEAD')[0], 403)
                self.assertEqual(request('POST')[0], 403)
                self.assertEqual(request(Origin='https://example.com')[0], 403)
                self.assertEqual(request(**{'X-RoadLab-Wheel': ''})[0], 403)
                self.assertEqual(request(**{'Sec-Fetch-Site': 'cross-site'})[0], 403)
                sample.assert_not_called()
                status, body = request()
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body), fixture)
                sample.assert_called_once_with()
            finally:
                conn.close()
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    unittest.main()
