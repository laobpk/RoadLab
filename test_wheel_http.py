"""Exercise both Chrome Origin variants over loopback without polling a wheel."""
from http.client import HTTPConnection
import re
import threading
from unittest.mock import patch

import drive_wheel
import server


def test_wheel_http():
    with server.RoadLabServer(('127.0.0.1', 0), server.Handler) as httpd:
        host, port = httpd.server_address
        origin = f'http://{host}:{port}'
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()

        def request(method, path, headers):
            conn = HTTPConnection(host, port, timeout=5)
            try:
                conn.request(method, path, b'{}' if method=='POST' else None, headers)
                response = conn.getresponse()
                return response.status, response.read()
            finally:
                conn.close()

        try:
            with patch.object(server, 'URL', origin), patch.object(server, 'PORT', port), \
                    patch.object(drive_wheel, 'sample', return_value={'status':'empty','pads':[]}) as sample:
                status, page = request('GET','/drive.html',{})
                assert status==200
                key = re.search(rb'<meta name="roadlab-wheel" content="([^"]+)">',page)[1].decode()
                headers = {'Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'same-origin',
                           'Sec-Fetch-Dest':'empty','X-RoadLab-Wheel':key}
                stripped = {'Origin':'http://127.0.0.1'}
                for changes in [{}, {'Origin':origin}, stripped]:
                    assert request('GET','/drive/wheel',{**headers,**changes})[0]==200
                assert sample.call_count==3
                sample.reset_mock()
                for name in headers:
                    missing = {k:v for k,v in headers.items() if k!=name}
                    assert request('GET','/drive/wheel',{**missing,**stripped})[0]==403
                for changes in [{'Origin':'null'}, {'Origin':'https://other.invalid'},
                                {'Origin':origin+'0'}, {'Host':'other.invalid'},
                                {'Sec-Fetch-Site':'cross-site'}, {'Sec-Fetch-Site':'same-site'},
                                {'Sec-Fetch-Mode':'navigate'}, {'Sec-Fetch-Dest':'image'},
                                {'X-RoadLab-Wheel':'wrong'}]:
                    assert request('GET','/drive/wheel',{**headers,**stripped,**changes})[0]==403
                assert request('GET','/drive/wheel',{})[0]==403
                assert request('GET','/rig.json',{**headers,**stripped})[0]==403
                assert request('POST','/drive/wheel',{**headers,**stripped,'Content-Type':'application/json'})[0]==403
                sample.assert_not_called()
                assert request('POST','/drive/wheel',{'Origin':origin,'Content-Type':'application/json'})[0]==200
                sample.assert_called_once()
        finally:
            httpd.shutdown()
            thread.join()


if __name__=='__main__':
    test_wheel_http()
    print('PASS wheel read key, Chrome port-less Origin, legacy POST and denied requests')
