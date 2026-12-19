import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function parsePort() {
  const args = process.argv.slice(2);
  const portFlagIndex = args.indexOf('--port');
  if (portFlagIndex !== -1 && args[portFlagIndex + 1] !== undefined) {
    const parsed = Number(args[portFlagIndex + 1]);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      return { port: parsed, explicit: true };
    }
  }
  if (process.env.PORT !== undefined && process.env.PORT !== '') {
    const parsed = Number(process.env.PORT);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      return { port: parsed, explicit: true };
    }
  }
  return { port: 4173, explicit: false };
}

function resolveFile(requestUrl) {
  const urlPath = (requestUrl || '/').split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  const relativePath = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(distDir, relativePath);

  if (candidate !== distDir && !candidate.startsWith(distDir + path.sep)) {
    return null;
  }

  if (fs.existsSync(candidate)) {
    const stat = fs.statSync(candidate);
    if (stat.isDirectory()) {
      const indexFile = path.join(candidate, 'index.html');
      if (fs.existsSync(indexFile) && fs.statSync(indexFile).isFile()) {
        return indexFile;
      }
      return null;
    }
    if (stat.isFile()) {
      return candidate;
    }
  }

  return null;
}

if (!fs.existsSync(distDir)) {
  console.error('Missing dist/ directory. Run "npm run build" first.');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const filePath = resolveFile(req.url);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  });
  stream.pipe(res);
});

const { port: initialPort, explicit } = parsePort();
let currentPort = initialPort;

function startListening() {
  server.listen(currentPort, '127.0.0.1');
}

server.on('listening', () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : currentPort;
  console.log(`Cognitive Games Hub running at http://127.0.0.1:${actualPort}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !explicit && currentPort < initialPort + 20) {
    currentPort += 1;
    startListening();
    return;
  }
  console.error('Server error:', err.message);
  process.exit(1);
});

startListening();
