// Statischer Testserver: liefert das Repo unter /samuel-dashboard/ aus, genau wie GitHub Pages.
// Nötig, weil sw.js absolute Pfade (/samuel-dashboard/…) cacht. Keine Abhängigkeiten.
// Aufruf: node tests/serve.mjs [port]   (Standard 8793; „dash“ in launch.json bleibt 8791)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PREFIX = '/samuel-dashboard/';
const PORT = +(process.argv[2] || process.env.PORT || 8793);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const BLOCKED = /(^|[\\/])(node_modules|\.git|tests|sync)([\\/]|$)|\.bak|\.secrets/;

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/' ) { res.writeHead(302, { location: PREFIX }); return res.end(); }
    if (!url.pathname.startsWith(PREFIX)) { res.writeHead(404); return res.end('not found'); }
    let rel = decodeURIComponent(url.pathname.slice(PREFIX.length)) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(ROOT, rel));
    if (!file.startsWith(ROOT + sep) || BLOCKED.test(rel)) { res.writeHead(403); return res.end('forbidden'); }
    const s = await stat(file).catch(() => null);
    if (!s || !s.isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch (e) { res.writeHead(500); res.end(String(e)); }
}).listen(PORT, '127.0.0.1', () => console.log(`Testserver: http://127.0.0.1:${PORT}${PREFIX}`));
