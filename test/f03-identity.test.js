import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createApp } from '../server.js';
import { newToken, openStore } from '../server/contracts.js';
import { faceProvider } from '../server/face.js';

const owner = newToken();
const signer = newToken();
const identity = { name:'示例小宇', phone:'1' + '0'.repeat(10), idCard:'0'.repeat(17) + 'x' };
const masked = { name:'示例小宇', phone:'100****0000', idCard:'000***********000X' };
const original = { ...identity, name:'示例小雨' };
const content = { type:'lease', title:'虚构租约', address:'示例样板间', terms:'演示条款',
  notes:'演示备注', startDate:'2027-01-01', endDate:'2027-12-31', period:'quarter',
  amount:'10200', deposit:'3500', images:[] };
const signature = [[[0, 0.3], [0.4, 0.7], [1, 0.4]]];

async function local(t) {
  const app = createApp({ dbPath:':memory:', lanHost:'', aiMode:'off', faceMode:'mock' });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  return async (path, body, expected = 200) => {
    const response = await fetch('http://127.0.0.1:' + app.address().port + '/api/' + path, {
      method:'POST', headers:{ 'X-Actor':owner, 'Content-Type':'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, path + ' ' + (data.code || ''));
    const text = JSON.stringify(data);
    assert.ok(!text.includes(identity.phone) && !text.includes(identity.idCard.toUpperCase()));
    assert.ok(!text.includes('fingerprint'));
    return data;
  };
}

test('P1 · 后填资料先到，较早和同号异资料均不能覆盖已核验预览，相同请求可重试', async t => {
  const post = await local(t);
  const key = { draftId:randomUUID(), identityVersion:3 };
  const save = { ...key, identity, requireFace:true };
  const current = await post('draft', save);
  assert.deepEqual(current.partyA, masked);
  assert.equal(current.identityVersion, 3);
  await post('verify', { ...key, outcome:'pass' });
  const snapshot = await post('preview', { ...key, content });
  assert.deepEqual(snapshot.partyA, masked);
  assert.equal(snapshot.requireFace, true);
  for (const overrides of [
    { identityVersion:1, identity:original }, { identityVersion:2 }, { identityVersion:undefined },
    { requireFace:false }, { identity:original },
    // 只改脱敏区内的一位，显示相同，真实资料不同。
    { identity:{ ...identity, phone:'1001' + identity.phone.slice(4) } },
    { identity:{ ...identity, idCard:'0001' + identity.idCard.slice(4) } },
  ]) {
    const error = await post('draft', { ...save, ...overrides }, 409);
    assert.equal(error.code, 'IDENTITY_CHANGED');
    assert.equal(error.identityVersion, 3);
  }
  assert.deepEqual(await post('draft', save), snapshot);
  const issued = await post('issue', { ...key, previewId:snapshot.previewId, signature });
  assert.equal(issued.partyA.name, masked.name);
  assert.ok(issued.partyA.verifiedAt);
  assert.equal(issued.requireFace, true);
});

test('P1 · 旧核验、预览、查询、签发及缺版本请求均不能影响新资料，更新后须重新核验', async t => {
  const post = await local(t);
  const draftId = randomUUID();
  const first = { draftId, identityVersion:1 };
  const next = { draftId, identityVersion:2 };
  await post('draft', { ...first, identity:original, requireFace:true });
  await post('verify', { ...first, outcome:'pass' });
  const before = await post('preview', { ...first, content });
  const changed = await post('draft', { ...next, identity, requireFace:true });
  assert.equal(changed.verified, false);
  assert.equal(changed.previewId, null);
  await post('verify', { ...first, outcome:'pass' }, 409);
  await post('preview', { ...next, content }, 403);
  await post('verify', { ...next, outcome:'pass' });
  const { previewId } = await post('preview', { ...next, content });
  for (const old of [first, { draftId }]) {
    for (const [path, args] of [['verify', { outcome:'fail' }], ['preview', { content }],
      ['issue/resolve', { previewId }], ['issue', { previewId, signature }]]) {
      const error = await post(path, { ...old, ...args }, 409);
      assert.equal(error.code, 'IDENTITY_CHANGED');
    }
  }
  await post('issue', { ...next, previewId:before.previewId, signature }, 409);
  const issued = await post('issue', { ...next, previewId, signature });
  assert.equal(issued.partyA.name, identity.name);
  await post('draft', { draftId, identityVersion:3, identity:original, requireFace:false }, 409);
});

test('P1 · 版本必须为正安全整数，旧 HTTP 可首次创建与同资料重试，不能无序改写', async t => {
  const post = await local(t);
  const base = { draftId:randomUUID(), identity, requireFace:false };
  for (const identityVersion of [0, -1, null, false, '1', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await post('draft', { ...base, identityVersion }, 400);
  }
  const created = await post('draft', base);
  assert.deepEqual(await post('draft', base), created);
  await post('draft', { ...base, identity:original }, 409);
  const updated = await post('draft', { ...base, identityVersion:2, identity:original });
  assert.equal(updated.contractId, created.contractId);
  await post('draft', base, 409);
});

test('P1 · 从无资料版本列的旧库升级两次，已签原件和双方归档原样保留，未发版本跨重启', t => {
  const dir = mkdtempSync(join(import.meta.dirname, '..', 'test-results-f03-'));
  const dbPath = join(dir, 'old.sqlite');
  const start = () => openStore({ dbPath, now:Date.now, provider:faceProvider('mock'), linkTtlSeconds:3600 });
  let store = start();
  t.after(() => { store.close(); unlinkSync(dbPath); rmdirSync(dir); });
  const draftId = randomUUID();
  store.draft(owner, { draftId, identity:original, requireFace:false });
  const { previewId } = store.preview(owner, { draftId, content });
  const { id, token } = store.issue(owner, { draftId, previewId, signature });
  const prepared = store.prepare(token, signer, { identity, signature });
  store.finish(token, signer, prepared);
  const old = [owner, signer].map(actor => store.detail(actor, null, id));
  store.close();
  // 仅在本例生成的临时 SQLite 中还原上轮表结构。
  const db = new DatabaseSync(dbPath);
  db.exec('ALTER TABLE hq_versions DROP COLUMN identity_version');
  db.close();
  const pending = { draftId:randomUUID(), identityVersion:4, identity, requireFace:false };
  for (let i = 0; i < 2; i++) {
    store = start();
    for (const [index, actor] of [owner, signer].entries()) {
      assert.deepEqual(store.detail(actor, null, id), old[index]);
      assert.equal(store.list(actor).length, 1);
    }
    if (i === 0) {
      store.draft(owner, pending);
      store.close();
    } else {
      assert.throws(() => store.draft(owner, { ...pending, identityVersion:3, identity:original }),
        { code:'IDENTITY_CHANGED' });
    }
  }
});
