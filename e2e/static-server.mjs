import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

// The unpackaged app loads the Angular dev URL, so the built renderer is served
// here instead of starting `ng serve`. Assets are small; no cache headers are
// needed for one test run.

const root = join(process.cwd(), 'angular', 'dist', 'ember-codex', 'browser');
const port = Number(process.env.PORT ?? 4200);

const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

async function resolveFile(pathname) {
  const relative = normalize(pathname).replace(/^([/\\]|\.\.[/\\])+/, '');
  const candidate = join(root, relative);
  try {
    const info = await stat(candidate);
    if (info.isFile()) {
      return candidate;
    }
    if (info.isDirectory()) {
      return join(candidate, 'index.html');
    }
  } catch {
    // A client-side route has no file: serve the shell so the router can answer.
    return join(root, 'index.html');
  }
  return join(root, 'index.html');
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = await resolveFile(pathname);
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, { 'content-type': type });
  createReadStream(file)
    .on('error', () => response.end())
    .pipe(response);
});

server.listen(port, () => {
  console.log(`serving ${root} on http://localhost:${port}`);
});
