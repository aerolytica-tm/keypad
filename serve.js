// Serves the app to this computer only, at http://localhost:8840
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = Number(process.env.PORT) || 8840;
const FILES = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'],
  '/device.js': ['device.js', 'text/javascript'], '/protocol.js': ['protocol.js', 'text/javascript'], '/app.js': ['app.js', 'text/javascript'] };
http.createServer((req, res) => {
  const f = FILES[req.url.split('?')[0]];
  if (!f) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8', 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(__dirname, f[0])).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`KeyPad is at http://localhost:${PORT} (close this window to stop it)`));
