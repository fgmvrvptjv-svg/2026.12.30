import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.js';

const draft = {
  title: '虚构样例设计协议', partyA: '测试甲方', contact: '示例甲', phone: '10000000001',
  amount: '100.20', startDate: '2027-01-01', endDate: '2027-12-31',
  terms: '第一条 样例交付。\n第二条 仅用于测试。', requireFace: false,
};
const submission = {
  partyB: '示例乙', phone: '10000000002', signature: [[[0, 0.3], [0.5, 0.5], [1, 0.8]]],
};
const contracts = '/api/contracts';
const sign = '/api/sign';
const verify = '/api/sign/verify';

async function launch(t, options = {}) {
  const app = createApp({ dbPath: ':memory:', faceMode: 'mock', linkTtlSeconds: 604800, ...options });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = 'http://127.0.0.1:' + app.address().port;
  const stop = () => app.listening && new Promise(resolve => app.close(resolve));
  t.after(stop);
  // 每个调用方单独保存服务端分配的会话，模拟独立浏览器。
  function browser(cookies = new Map()) {
    return async (path, { token, body, status = 200, code } = {}) => {
      const headers = { cookie: [...cookies.values()].join('; ') };
      if (token) headers.authorization = 'Bearer ' + token;
      if (body) headers['content-type'] = 'application/json';
      const res = await fetch(base + path, {
        method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
      });
      const cookie = res.headers.get('set-cookie');
      if (cookie) {
        assert.match(cookie, /HttpOnly; SameSite=Strict/);
        cookies.set(cookie.split('=')[0], cookie.split(';')[0]);
      }
      const result = await res.json();
      assert.equal(res.status, status, path + ' ' + (result.error ?? ''));
      if (code) assert.equal(result.code, code);
      return result;
    };
  }
  return { browser, stop };
}

test('未开启核验可直接签署，重试与并发提交只产生一条持久记录，重启后两方一致', async t => {
  const data = join(import.meta.dirname, '..', 'data');
  mkdirSync(data, { recursive: true });
  const dir = mkdtempSync(join(data, 'test-'));
  const dbPath = join(dir, 'test.sqlite');
  const ownerCookies = new Map();
  let server;
  try {
    server = await launch(t, { dbPath });
    const owner = server.browser(ownerCookies);
    const signer = server.browser();
    const { token } = await owner(contracts, { body: draft, status: 201 });
    const pending = await signer(sign, { token });
    assert.equal(pending.status, 'pending');
    assert.equal(pending.token, undefined);
    await signer(verify, { token, body: { outcome: 'pass' }, status: 409, code: 'NOT_REQUIRED' });
    const results = await Promise.all(Array.from({ length: 6 },
      () => signer(sign, { token, body: submission })));
    const signed = results[0];
    assert.equal(signed.status, 'signed');
    assert.equal(signed.result.verifiedAt, null);
    assert.deepEqual(signed.result.signature, submission.signature);
    for (const result of results) assert.deepEqual(result, signed);
    assert.deepEqual(await signer(sign, { token, body: { ...submission, partyB: '另一个样例' } }), signed);
    await server.stop();

    const db = new DatabaseSync(dbPath, { readOnly: true });
    const count = db.prepare('SELECT COUNT(*) AS n FROM signatures').get().n;
    db.close();
    assert.equal(count, 1);
    server = await launch(t, { dbPath });
    const listed = await server.browser(ownerCookies)(contracts);
    assert.deepEqual(listed.contracts, [{ ...signed, token }]);
    assert.deepEqual(await server.browser()(sign, { token }), signed);
  } finally {
    await server?.stop();
    if (existsSync(dbPath)) unlinkSync(dbPath);
    rmdirSync(dir);
  }
});

test('发出后原版不变，重发生成独立版本与链接，甲乙会话互相隔离', async t => {
  const { browser } = await launch(t);
  const owner = browser();
  const signer = browser();
  const first = await owner(contracts, { body: draft, status: 201 });
  const updated = { ...draft, previousId: first.id, terms: '修订后的样例', requireFace: true };
  const second = await owner(contracts, { body: updated, status: 201 });
  const third = await owner(contracts, { body: updated, status: 201 });
  assert.deepEqual([first.version, second.version, third.version], [1, 2, 3]);
  assert.equal(new Set([first.token, second.token, third.token]).size, 3);
  assert.deepEqual((await owner(contracts)).contracts, [third, second, first]);
  assert.deepEqual((await signer(contracts)).contracts, []);
  await signer(contracts, { body: updated, status: 404, code: 'NOT_FOUND' });
  for (const field of [{ terms: '其他内容' }, { requireFace: false }, { verified: true }, { id: first.id }]) {
    await signer(sign, { token: second.token, body: { ...submission, ...field }, status: 400 });
  }
  assert.equal((await signer(sign, { token: first.token })).terms, draft.terms);
  assert.equal((await signer(sign, { token: second.token })).terms, updated.terms);
  assert.equal((await signer(sign, { token: second.token })).requireFace, true);
  await signer(sign, { token: first.token, body: submission });
  assert.equal((await signer(sign, { token: second.token })).status, 'pending');
});

test('拒绝缺项、无效日期与金额、空白笔迹、单击、超限或越界笔迹', async t => {
  const { browser } = await launch(t);
  const owner = browser();
  const signer = browser();
  for (const change of [{ partyA: '  ' }, { amount: '0' }, { amount: '1.234' },
    { startDate: '2027-02-29' }, { endDate: '2026-01-01' }, { requireFace: null }]) {
    await owner(contracts, { body: { ...draft, ...change }, status: 400, code: 'INVALID_INPUT' });
  }
  const { token } = await owner(contracts, { body: draft, status: 201 });
  const invalid = [null, [], [[]], [[[0, 0]]], [[[0, 0], [0.01, 0]]], [[[0, 0], [-1, 1]]],
    [[[0, 0], [null, 1]]], Array(129).fill(submission.signature[0]), [Array(8001).fill([0, 0])]];
  for (const change of [{ partyB: '' }, { phone: '123' }, ...invalid.map(signature => ({ signature }))]) {
    await signer(sign, { token, body: { ...submission, ...change }, status: 400, code: 'INVALID_INPUT' });
  }
  assert.equal((await signer(sign, { token })).result, null);
});

test('模拟核验按合同和乙方会话绑定，失败、取消、超时后必须重新核验', async t => {
  let clock = Date.now();
  const { browser } = await launch(t, { now: () => clock });
  const owner = browser();
  const signer = browser();
  const body = { ...draft, requireFace: true };
  const { token } = await owner(contracts, { body, status: 201 });
  const other = await owner(contracts, { body, status: 201 });
  const deny = { token, body: submission, status: 403, code: 'FACE_REQUIRED' };
  const pass = () => signer(verify, { token, body: { outcome: 'pass' } });
  await signer(sign, deny);
  for (const [outcome, code] of [['fail', 'FACE_FAILED'], ['cancel', 'FACE_CANCELLED'], ['timeout', 'FACE_TIMEOUT']]) {
    await pass();
    await signer(verify, { token, body: { outcome }, status: 422, code });
    await signer(sign, deny);
  }
  await pass();
  assert.equal((await signer(sign, { token })).verified, true);
  await signer(sign, { ...deny, token: other.token });
  await browser()(sign, deny);
  clock += 300000;
  await signer(sign, deny);
  await pass();
  const signed = await signer(sign, { token, body: submission });
  assert.equal(signed.result.verifiedAt, new Date(clock).toISOString());
  assert.equal(signed.status, 'signed');
  assert.deepEqual(await signer(sign, { token, body: submission }), signed);
  await signer(verify, { token, body: { outcome: 'pass' }, status: 409, code: 'SIGNED' });
});

test('未配置核验时拒绝通过及签署，不影响无需核验的合同', async t => {
  const { browser } = await launch(t, { faceMode: 'off' });
  const owner = browser();
  const signer = browser();
  const { token } = await owner(contracts, { body: { ...draft, requireFace: true }, status: 201 });
  const denied = { token, status: 503, code: 'FACE_UNAVAILABLE' };
  await signer(verify, { ...denied, body: { outcome: 'pass' } });
  await signer(sign, { ...denied, body: submission });
  const direct = await owner(contracts, { body: draft, status: 201 });
  await signer(sign, { token: direct.token, body: submission });
});

test('失效链接拒绝读取，过期后不可阅读、核验、签署，甲方保留记录', async t => {
  let clock = Date.now();
  const { browser } = await launch(t, { linkTtlSeconds: 1, now: () => clock });
  const owner = browser();
  const signer = browser();
  const { token } = await owner(contracts, { body: draft, status: 201 });
  await signer(sign, { status: 404, code: 'INVALID_LINK' });
  await signer(sign, { token: 'invalid', status: 404, code: 'INVALID_LINK' });
  clock += 1000;
  const expired = { token, status: 410, code: 'LINK_EXPIRED' };
  await signer(sign, expired);
  await signer(verify, { ...expired, body: { outcome: 'pass' } });
  await signer(sign, { ...expired, body: submission });
  assert.equal((await owner(contracts)).contracts[0].status, 'expired');
});
