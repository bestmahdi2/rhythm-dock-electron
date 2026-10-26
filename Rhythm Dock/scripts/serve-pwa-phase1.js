'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../pwa/phase1');
const BASE = '/rhythm-phase1/';
const MIME = {'.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json'};
function createServer({transform} = {}) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/' || url.pathname === BASE.slice(0,-1)) {response.writeHead(302, {Location:BASE}); response.end(); return;}
      if (!['GET','HEAD'].includes(request.method) || !url.pathname.startsWith(BASE)) {response.writeHead(404); response.end(); return;}
      const filename = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html';
      const target = path.resolve(ROOT, filename);
      const relative = path.relative(ROOT, target);
      if (relative.startsWith('..') || path.isAbsolute(relative) || !MIME[path.extname(target)]) {response.writeHead(404); response.end(); return;}
      const content = await fs.promises.readFile(target);
      const body = transform ? transform(filename, content) : content;
      response.writeHead(200, {'Content-Type':MIME[path.extname(target)], 'Cache-Control':'no-cache',
        'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'X-Robots-Tag':'noindex, nofollow',
        ...(filename === 'sw.js' ? {'Service-Worker-Allowed':BASE} : {})});
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (_) {response.writeHead(404, {'Cache-Control':'no-store'}); response.end('Not found');}
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  createServer().listen(port, '127.0.0.1', () => console.log(`Offline lab: http://localhost:${port}${BASE}`));
}
module.exports = {createServer, ROOT, BASE};
