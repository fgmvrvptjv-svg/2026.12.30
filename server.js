import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { isIPv4 } from 'node:net';
import { openFlows } from './server/flows.js';
import { convertFile } from './server/files.js';
import { openStore } from './server/contracts.js';
import { faceProvider } from './server/face.js';
import { ApiError } from './server/validation.js';

import { aiSuggest, qrDataURL, validateImages } from './server/extras.js';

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

async function serveAsset(path, res, legacyHome) {
  if (path === '/vendor/html2canvas.js') {
    const bytes = await readFile(join(import.meta.dirname, 'node_modules/html2canvas/dist/html2canvas.min.js'));
    return res.writeHead(200, { 'Content-Type': mime['.js'] }).end(bytes);
  }
  const file = ['/sign','/sign/','/classic'].includes(path) || (path === '/' && legacyHome)
    ? '/classic.html' : path === '/' ? '/index.html' : path;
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

async function readJson(req, limit = 6) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'JSON_REQUIRED', '请使用 JSON 格式提交。');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit * 1024 * 1024) throw new ApiError(413, 'TOO_LARGE', '提交内容超出 ' + limit + ' MiB，请减小文件后再试。');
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

async function api(req, res, path, store, aiMode, lanHost, flows) {
  const actor = req.headers['x-actor'];
  if (!/^[\w-]{43}$/.test(actor)) throw new ApiError(401, 'SESSION', '请启用浏览器本地存储后重新打开。');
  const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization)?.[1] || '';
  const legacy = /(?:^|; *)esign_owner=([\w-]{43})(?:;|$)/.exec(req.headers.cookie)?.[1] || null;
  const send = data => json(res, 200, data);
  const origin = lanHost ? 'http://' + lanHost + ':' + req.socket.localPort : 'http://' + req.headers.host;
  function invitation(c) {
    const { token: key, ...contract } = c;
    if (!key || c.status !== 'pending' || c.legacy) return contract;
    return { ...contract, url: origin + '/sign#' + key, lan: Boolean(lanHost) };
  }
  if (req.method === 'GET') {
    if (path === '/api/contracts') return send({ contracts: store.list(actor, legacy) });
    if (path.startsWith('/api/contracts/')) return send(invitation(store.detail(actor, legacy, path.slice(15))));
    if (path === '/api/sign') return send(store.read(token, actor));
    throw missing();
  }
  if (req.method !== 'POST') throw new ApiError(405, 'METHOD', '不支持该操作。');
  const body = await readJson(req, ['/api/flow','/api/convert'].includes(path) ? 40 : 6);
  if (path === '/api/flow') return send(flows.request(actor, body, token));
  if (path === '/api/convert') return send(await convertFile(body));
  if (path === '/api/invite-qr') {
    const c = flows.request(actor, { op:'get',id:body.id }, '');
    const key = c.parties[body.index]?.token;
    if (!key || c.status !== 'pending' || c.ownerIndex !== c.me) throw missing();
    const url = origin + '/#join/' + key;
    return send({ url, lan:Boolean(lanHost), image:await qrDataURL(url) });
  }
  switch (path) {
    case '/api/draft': return send(store.draft(actor, body, { allowLegacyEdit: false }));
    case '/api/complaint': return send(store.saveComplaint(actor, body));
    case '/api/verify': return send(store.verifyA(actor, body));
    case '/api/preview': return send(store.preview(actor, body));
    case '/api/issue/resolve': return send(store.resolveIssue(actor, body));
    case '/api/issue': return send(invitation(store.issue(actor, body)));
    case '/api/sign/prepare': return send(store.prepare(token, actor, body));
    case '/api/sign/finish': return send(store.finish(token, actor, body));
    case '/api/ai': return send(await aiSuggest(body, aiMode));
    case '/api/images':
      validateImages(body.images);
      return send({ ok: true });
    case '/api/qr': {
      const prefix = origin + '/sign#';
      if (!lanHost || typeof body.url !== 'string' || !body.url.startsWith(prefix)
        || !/^[\w-]{43}$/.test(body.url.slice(prefix.length))) {
        throw new ApiError(400, 'NO_LAN', '请先配置本机局域网地址再出示签约码。');
      }
      const c = store.read(body.url.slice(prefix.length), actor);
      if (invitation(store.detail(actor, legacy, c.id)).url !== body.url) throw missing();
      return send({ image: await qrDataURL(body.url) });
    }
    default: throw missing();
  }
}

function privateHost(host) {
  return isIPv4(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}

export function createApp({
  lanHost = process.env.LAN_HOST || '',
  aiMode = process.env.AI_MODE || 'off',
  dbPath = join(import.meta.dirname, 'data', 'esign.sqlite'),
  faceMode = process.env.FACE_MODE ?? 'off',
  legacyHome = false,
  linkTtlSeconds = Number(process.env.LINK_TTL_SECONDS ?? 604800),
  now = Date.now,
} = {}) {
  if (lanHost && !privateHost(lanHost)) throw new Error('LAN_HOST 必须为本机私有局域网 IPv4 地址。');
  if (!Number.isInteger(linkTtlSeconds) || linkTtlSeconds < 1 || linkTtlSeconds > 31536000) {
    throw new Error('LINK_TTL_SECONDS 应为 1 到 31536000 之间的整数。');
  }
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const store = openStore({ dbPath, now, linkTtlSeconds, provider: faceProvider(faceMode) });
  const flows = openFlows({ dbPath, now });
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    try {
      const { host, origin } = req.headers;
      if ((!(lanHost && host === lanHost + ':' + req.socket.localPort) && !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host))
        || (origin && origin !== 'http://' + host)) {
        throw new ApiError(403, 'ORIGIN', '仅支持本机同源访问。');
      }
      const path = req.url.split('?')[0];
      if (path.startsWith('/api/')) return await api(req, res, path, store, aiMode, lanHost, flows);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw missing();
      await serveAsset(path, res, legacyHome);
    } catch (error) {
      if (error instanceof ApiError) json(res, error.status, {
          code: error.code, error: error.message, identityVersion: error.identityVersion, issuedId: error.issuedId,
      });
      else json(res, 500, { code: 'INTERNAL', error: '本地服务暂时不可用，请稍后再试。' });
    }
  });
  server.on('close', () => { flows.close(); store.close(); });
  return server;
}

if (import.meta.main) {
  const host = process.env.LAN_HOST || '127.0.0.1';
  const server = createApp();
  server.listen(Number(process.env.PORT ?? 3000), host, () => {
    console.log('合签演示  http://' + host + ':' + server.address().port);
  });
}
