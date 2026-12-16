// Tiny demo server (no framework, Node 20+).
// TODO: serve ./public, add POST /api/book and POST /api/undo that use @revoka/core.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 0) || 3002;

createServer(async (req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(await readFile(join(here, 'public', 'index.html')));
  }
  // TODO: /.well-known/revoka.json, /api/book, /api/undo
  res.writeHead(404).end('Not found');
}).listen(port, () => console.log(`demo on http://localhost:${port}`));
