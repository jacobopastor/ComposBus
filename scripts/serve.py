from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen
import json
import re

ROOT = Path(__file__).resolve().parent.parent
HOST = '127.0.0.1'
PORT = 5174
LEGACY = 'https://app.tussa.org/tussa/api'
MONBUS = 'https://monbus.es/santiago'


def get_upstream(candidates):
    errors = []
    for method, url, body in candidates:
        request = Request(url, data=body, method=method, headers={
            'Accept': 'application/json',
            'User-Agent': 'ComposBus local app',
            **({'Content-Type': 'application/json'} if body is not None else {})
        })
        try:
            with urlopen(request, timeout=12) as response:
                payload = response.read(8 * 1024 * 1024 + 1)
                if len(payload) > 8 * 1024 * 1024:
                    raise ValueError('Upstream response is too large.')
                json.loads(payload.decode('utf-8-sig'))
                return payload
        except (HTTPError, URLError, TimeoutError, ValueError) as error:
            errors.append(str(error))
    raise RuntimeError('; '.join(errors) or 'No data source responded.')


class ComposBusHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        match = re.fullmatch(r'/api/(stops|lines)', path)
        if match:
            kind = match.group(1)
            if kind == 'stops':
                candidates = [
                    ('POST', 'https://streleira.org/stops', b'{"nombre":""}'),
                    ('POST', f'{LEGACY}/paradas', b'{"nombre":""}')
                ]
            else:
                candidates = [('GET', f'{MONBUS}/lines', None), ('GET', f'{LEGACY}/lineas', None)]
            return self.proxy(candidates)

        for pattern, candidates in [
            (r'/api/line/(\d+)', lambda value: [('GET', f'{LEGACY}/lineas/{value}', None)]),
            (r'/api/arrivals/(\d+)', lambda value: [
                ('GET', f'{MONBUS}/rt/stops/{value}', None),
                ('GET', f'{LEGACY}/paradas/{value}', None)
            ]),
            (r'/api/directions/(\d+)', lambda value: [
                ('GET', f'{MONBUS}/lines/{value}/sentidos', None),
                ('GET', f'{LEGACY}/lineas/{value}/trayectos', None)
            ]),
            (r'/api/route-stops/(\d+)', lambda value: [
                ('GET', f'{MONBUS}/rutas/{value}/stops', None),
                ('GET', f'{LEGACY}/trayectos/{value}/paradas', None)
            ])
        ]:
            match = re.fullmatch(pattern, path)
            if match:
                return self.proxy(candidates(match.group(1)))
        return super().do_GET()

    def proxy(self, candidates):
        try:
            payload = get_upstream(candidates)
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except Exception as error:
            payload = json.dumps({'error': 'Transport data is unavailable', 'detail': str(error)}).encode('utf-8')
            self.send_response(502)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)


if __name__ == '__main__':
    server = ThreadingHTTPServer((HOST, PORT), ComposBusHandler)
    print(f'ComposBus available at http://{HOST}:{PORT}/')
    print('Local API proxy enabled for stop, arrival and route data.')
    server.serve_forever()
