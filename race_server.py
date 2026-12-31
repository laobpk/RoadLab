"""Dedicated RoadLab Racing origin. No ADAS server, world DLL or capture directories."""
import argparse
import json
import re
import secrets
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from feedback.bridge import Bridge

WEB = Path(__file__).resolve().parent / 'web'
PORT = 18808
ASSET = re.compile(r'(?:race/[\w/-]+\.(?:js|css|json)|drive_[a-z0-9_]+\.js|drive_input\.css|(?:three|scene|landscape)\.js)')
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json'}


class RaceServer(ThreadingHTTPServer):
    request_queue_size = 64

    def __init__(self, port=PORT, ffb=False):
        super().__init__(('127.0.0.1', port), RaceHandler)
        self.origin = f'http://127.0.0.1:{self.server_port}'
        self.key = secrets.token_urlsafe(32)
        self.bridge = Bridge(ffb)

    def server_close(self):
        if hasattr(self, 'bridge'):
            self.bridge.close()
        super().server_close()


class RaceHandler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass

    def local(self):
        return self.headers.get('Host') == self.server.origin[7:]

    def authorized(self, output=False):
        h = self.headers
        key = h.get('X-RoadLab-Wheel', '')
        origins = (self.server.origin,) if output else (None, self.server.origin, 'http://127.0.0.1')
        return (self.local() and key.isascii() and secrets.compare_digest(key, self.server.key)
                and h.get('Origin') in origins and h.get('Sec-Fetch-Site') == 'same-origin'
                and h.get('Sec-Fetch-Mode') == 'same-origin' and h.get('Sec-Fetch-Dest') == 'empty')

    def send(self, data, mime='application/json'):
        self.send_response(200)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                         "object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        if self.command != 'HEAD':
            try:
                self.wfile.write(data)
            except (ConnectionError, BrokenPipeError):
                pass

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.local():
            return self.send_error(403)
        path = urlsplit(self.path).path
        if path in ('/', '/race.html'):
            meta = f'<meta name="roadlab-wheel" content="{self.server.key}">'
            meta += '<meta name="roadlab-gamepad" content="xinput">'
            if self.server.bridge.enabled:
                meta += '<meta name="roadlab-ffb" content="enabled">'
            page = (WEB / 'race.html').read_bytes().replace(b'<title>', meta.encode() + b'<title>', 1)
            return self.send(page, 'text/html')
        if path in ('/drive/wheel', '/drive/gamepad'):
            if self.command != 'GET' or not self.authorized():
                return self.send_error(403)
            if path == '/drive/gamepad':
                from race_gamepad import sample
            else:
                from drive_wheel import sample
            return self.send(json.dumps(sample(), allow_nan=False).encode())
        name = path[1:]
        if ASSET.fullmatch(name):
            asset = (WEB / name).resolve()
            if asset.is_relative_to(WEB) and asset.is_file():
                return self.send(asset.read_bytes(), MIME[asset.suffix])
        self.send_error(404)

    def do_POST(self):
        if (self.path != '/drive/ffb' or not self.server.bridge.enabled or
                not self.authorized(output=True) or self.headers.get_content_type() != 'application/json'):
            return self.send_error(403)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 384 or self.headers.get('Transfer-Encoding'):
                raise ValueError()
            data = json.loads(self.rfile.read(size))
        except ValueError:
            self.server.bridge.close()
            return self.send_error(400)
        return self.send(json.dumps(self.server.bridge.command(data)).encode())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=PORT)
    parser.add_argument('--no-browser', action='store_true')
    parser.add_argument('--enable-ffb', action='store_true', help='Allow a separate, explicit in-page arm')
    args = parser.parse_args()
    with RaceServer(args.port, args.enable_ffb) as server:
        print('RoadLab Racing  ' + server.origin, flush=True)
        if args.enable_ffb and not server.bridge.enabled:
            print('未找到 Windows 力反馈程序，当前仅可读取输入。')
        if not args.no_browser:
            threading.Timer(.3, webbrowser.open, [server.origin]).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
