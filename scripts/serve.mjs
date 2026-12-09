import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT) || 4111;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const isIndex = url.pathname === '/' || url.pathname === '/index.html';
  const isGetOrHead = req.method === 'GET' || req.method === 'HEAD';

  if (!isIndex || !isGetOrHead) {
    res.writeHead(404, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method !== 'HEAD') res.end('Not found');
    else res.end();
    return;
  }

  let body;
  try {
    body = await readFile('dist/index.html');
  } catch {
    res.writeHead(500, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : 'Build first: npm run build');
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  if (req.method === 'GET') res.end(body);
  else res.end();
});

server.listen(port, () => {
  console.log('Simple PII running at http://localhost:' + port);
});
