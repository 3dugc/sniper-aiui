import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { nightLineToken } from '../../scripts/night-line-config.js';

const require = createRequire(import.meta.url);
const host = '127.0.0.1';
const port = Number(process.env.SNIPER_PHONE_PORT || 8801);
const voicePort = Number(process.env.SNIPER_PHONE_VOICE_PORT || 8800);
const origin = `http://${host}:${port}`;
const upstream = `http://${host}:${voicePort}`;
const authorization = process.env.BACKEND_API_TOKEN
  ? `Bearer ${nightLineToken(process.env.BACKEND_API_TOKEN, 'sniper')}` : null;
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/phone.css', ['phone.css', 'text/css']],
  ['/phone.js', ['phone.js', 'text/javascript']],
  ['/shared-client.js', ['shared-client.js', 'text/javascript']],
  ['/vendor/agora-rtc.js', [require.resolve('agora-rtc-sdk-ng'), 'text/javascript']],
]);
const voiceRoute = /^\/voice\/sessions(?:\/[\da-f-]{36}\/(?:start|stop|renew))?$/;
const gameRoute = /^\/night-line\/games(?:\/[\da-f-]{36}\/(?:action|brief|state))?$/;

function json(response, status, error) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({ error }));
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  if (request.headers.host !== `${host}:${port}`) return json(response, 403, 'LOCAL_ONLY');
  const path = request.url;
  const file = files.get(path);
  if (file && request.method === 'GET') {
    const [name, type] = file;
    const source = new URL(name, import.meta.url);
    response.writeHead(200, {
      'Content-Type': `${type}; charset=utf-8`,
      'Content-Length': statSync(source).size,
    });
    createReadStream(source).pipe(response);
    return;
  }
  if (request.method !== 'POST' || (!voiceRoute.test(path) && !gameRoute.test(path)))
    return json(response, 404, 'NOT_FOUND');
  if (request.headers.origin !== origin || request.headers['sec-fetch-site'] === 'cross-site')
    return json(response, 403, 'ORIGIN_DENIED');
  if (!authorization) return json(response, 503, 'VOICE_CONFIG_MISSING');
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 4096) return json(response, 413, 'BODY_TOO_LARGE');
      chunks.push(chunk);
    }
    const result = await fetch(upstream + path, {
      method: 'POST',
      headers: { Authorization: authorization, ...(length && { 'Content-Type': 'application/json' }) },
      ...(length && { body: Buffer.concat(chunks) }),
      signal: AbortSignal.timeout(22_000),
    });
    response.writeHead(result.status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(await result.text());
  } catch {
    if (!response.headersSent) json(response, 502, 'LOCAL_VOICE_SERVICE_UNREACHABLE');
    else response.end();
  }
});
server.requestTimeout = 25_000;
server.listen(port, host, () => console.log(`任务来电测试 ${origin}`));
