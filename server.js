import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { openStore, newToken } from './server/contracts.js';
import { faceProvider } from './server/face.js';
import { ApiError } from './server/validation.js';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const missing = () => new ApiError(404, 'NOT_FOUND', '没有找到该页面或接口。');

async function serveAsset(path, res) {
  const file = ['/', '/sign', '/sign/'].includes(path) ? '/index.html' : path;
  const type = mime[extname(file)];
  if (!type || !/^\/(?:[\w-]+\/)*[\w.-]+$/.test(file)) throw missing();
  try {
    const bytes = await readFile(join(import.meta.dirname, 'public', file));
    res.writeHead(200, { 'Content-Type': type }).end(bytes);
  } catch (error) {
    if (error.code === 'ENOENT') throw missing();
    throw error;
  }
}

function session(req, res, name, path) {
  const prefix = name + '=';
  const cookie = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(prefix))?.slice(prefix.length);
  if (cookie && /^[\w-]{43}$/.test(cookie)) return cookie;
  const value = newToken();
  res.setHeader('Set-Cookie', prefix + value + '; Path=' + path + '; HttpOnly; SameSite=Strict; Max-Age=2592000');
  return value;
}

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'JSON_REQUIRED', '请使用 JSON 格式提交。');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new ApiError(413, 'TOO_LARGE', '提交内容过大，请精简后再试。');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* 统一处理无效 JSON */ }
  throw new ApiError(400, 'INVALID_JSON', '提交内容格式有误，请检查后再试。');
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value));
}

async function api(req, res, path, store) {
  const post = req.method === 'POST';
  if (!post && req.method !== 'GET') throw new ApiError(405, 'METHOD', '不支持该操作。');
  const body = post ? await readJson(req) : null;
  if (path === '/api/contracts') {
    const owner = session(req, res, 'esign_owner', path);
    if (post) return json(res, 201, store.issue(owner, body));
    return json(res, 200, { contracts: store.list(owner) });
  }
  const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization)?.[1] || '';
  const signer = session(req, res, 'esign_signer', '/api/sign');
  if (path === '/api/sign') {
    return json(res, 200, post ? store.sign(token, signer, body) : store.read(token, signer));
  }
  if (post && path === '/api/sign/verify') return json(res, 200, store.verify(token, signer, body));
  throw missing();
}

export function createApp({
  dbPath = join(import.meta.dirname, 'data', 'esign.sqlite'),
  faceMode = process.env.FACE_MODE ?? 'mock',
  linkTtlSeconds = Number(process.env.LINK_TTL_SECONDS ?? 604800),
  now = Date.now,
} = {}) {
  if (!Number.isInteger(linkTtlSeconds) || linkTtlSeconds < 1 || linkTtlSeconds > 31536000) {
    throw new Error('LINK_TTL_SECONDS 应为 1 到 31536000 之间的整数。');
  }
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const store = openStore({ dbPath, now, linkTtlSeconds, provider: faceProvider(faceMode) });
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    try {
      const { host, origin } = req.headers;
      if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
        || (origin && origin !== 'http://' + host)) {
        throw new ApiError(403, 'ORIGIN', '仅支持本机同源访问。');
      }
      const path = req.url.split('?')[0];
      if (path.startsWith('/api/')) return await api(req, res, path, store);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw missing();
      await serveAsset(path, res);
    } catch (error) {
      if (error instanceof ApiError) json(res, error.status, { code: error.code, error: error.message });
      else json(res, 500, { code: 'INTERNAL', error: '本地服务暂时不可用，请稍后再试。' });
    }
  });
  server.on('close', store.close);
  return server;
}

if (import.meta.main) {
  const server = createApp();
  server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
    console.log('电子签本地演示  http://127.0.0.1:' + server.address().port);
  });
}
