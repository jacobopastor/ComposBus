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
SOURCES = json.loads(Path(__file__).with_name('upstreams.json').read_text(encoding='utf-8'))


def get_upstream(candidates):
    errors = []
    for method, url, body in candidates:
        request = Request(url, data=body, method=method, headers={
            'Accept': 'application/json',
            'User-Agent': 'ComposBus local app',
            **({'Content-Type': 'application/json'} if body is not None else {})
        })
        try:
            with urlopen(request, timeout=8) as response:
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

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        if path == '/' or re.fullmatch(r'/(index\.html|sw\.js|manifest\.webmanifest|(?:js|css|assets|locales)/(?:[\w-]+/)*[\w-]+\.(?:js|css|svg|png|json))', path):
            return super().send_head()
        self.send_error(404)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        match = re.fullmatch(r'/api/(?:(lines|stops)|(line|arrivals)/(\d+))', path)
        if not match:
            return super().do_GET()
        kind = match.group(1) or match.group(2)
        method, body = ('POST', b'{"nombre":""}') if kind == 'stops' else ('GET', None)
        return self.proxy([(method, url.replace('{id}', match.group(3) or ''), body)
                           for url in SOURCES[kind]])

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
