import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('../', import.meta.url)));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 5174);
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const legacyApi = 'https://app.tussa.org/tussa/api';
const monbusApi = 'https://monbus.es/santiago';

function upstreams(path) {
  if (path === '/api/stops') return [
    { url: 'https://streleira.org/stops', method: 'POST', body: JSON.stringify({ nombre: '' }) },
    { url: `${legacyApi}/paradas`, method: 'POST', body: JSON.stringify({ nombre: '' }) }
  ];
  if (path === '/api/lines') return [{ url: `${monbusApi}/lines` }, { url: `${legacyApi}/lineas` }];
  const detail = path.match(/^\/api\/line\/(\d+)$/);
  if (detail) return [{ url: legacyApi + '/lineas/' + detail[1] }];
  let match = path.match(/^\/api\/arrivals\/(\d+)$/);
  if (match) return [{ url: `${monbusApi}/rt/stops/${match[1]}` }, { url: `${legacyApi}/paradas/${match[1]}` }];
  match = path.match(/^\/api\/directions\/(\d+)$/);
  if (match) return [{ url: `${monbusApi}/lines/${match[1]}/sentidos` }, { url: `${legacyApi}/lineas/${match[1]}/trayectos` }];
  match = path.match(/^\/api\/route-stops\/(\d+)$/);
  if (match) return [{ url: `${monbusApi}/rutas/${match[1]}/stops` }, { url: `${legacyApi}/trayectos/${match[1]}/paradas` }];
  return null;
}

async function fetchTransportData(path) {
  let lastError;
  for (const upstream of upstreams(path) || []) {
    try {
      const response = await fetch(upstream.url, {
        method: upstream.method || 'GET',
        headers: { Accept: 'application/json', ...(upstream.body ? { 'Content-Type': 'application/json' } : {}) },
        body: upstream.body
      });
      if (!response.ok) throw new Error(`Upstream request failed (${response.status})`);
      const body = await response.text();
      JSON.parse(body);
      return body;
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('No transport endpoint matches this request.');
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';

  if (pathname.startsWith('/api/')) {
    try {
      const body = await fetchTransportData(pathname);
      response.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' });
      response.end(body);
    } catch (error) {
      response.writeHead(502, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'Transport data is unavailable', detail: error.message }));
    }
    return;
  }

  const filePath = resolve(projectRoot, `.${pathname}`);
  if (!filePath.startsWith(projectRoot + sep)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      'Cache-Control': 'no-cache',
      'Content-Length': body.length,
      'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    const status = error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 404 : 500;
    response.writeHead(status).end(status === 404 ? 'Not found' : 'Unable to read file');
  }
});

server.listen(port, host, () => {
  console.log(`ComposBus available at http://${host}:${port}`);
});

server.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
