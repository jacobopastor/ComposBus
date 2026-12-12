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
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const sources = JSON.parse(await readFile(new URL('./upstreams.json', import.meta.url), 'utf8'));

function upstreams(path) {
  const match = path.match(/^\/api\/(?:(lines|stops)|(line|arrivals)\/(\d+))$/);
  if (!match) return [];
  const kind = match[1] || match[2];
  return sources[kind].map(template => ({
    url: template.replace('{id}', match[3] || ''),
    method: kind === 'stops' ? 'POST' : 'GET',
    body: kind === 'stops' ? JSON.stringify({nombre:''}) : undefined
  }));
}

async function fetchTransportData(path) {
  let lastError;
  for (const upstream of upstreams(path)) {
    try {
      const response = await fetch(upstream.url, {
        method: upstream.method || 'GET',
        headers: { Accept: 'application/json', ...(upstream.body ? { 'Content-Type': 'application/json' } : {}) },
        signal: AbortSignal.timeout(8000),
        body: upstream.body
      });
      if (!response.ok) throw new Error(`Upstream request failed (${response.status})`);
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) throw Error('Response too large');
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks).toString('utf8');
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

  if (!/^\/(?:index\.html|sw\.js|manifest\.webmanifest|(?:js|css|assets|locales)\/(?:[\w-]+\/)*[\w-]+\.(?:js|css|svg|png|json))$/.test(pathname)) {
    response.writeHead(404).end('Not found');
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
