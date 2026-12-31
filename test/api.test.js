import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PNG } from 'pngjs';
import { newToken, openStore } from '../server/contracts.js';
import { faceProvider } from '../server/face.js';

const a = newToken();
const b = newToken();
const third = newToken();
const alice = { name: '虚构甲', phone: '1' + '0'.repeat(9) + '1', idCard: '0'.repeat(16) + '1x' };
const bob = { name: '虚构乙', phone: '1' + '0'.repeat(9) + '2', idCard: '0'.repeat(16) + '22' };
const signature = [[[0, 0.3], [0.5, 0.5], [1, 0.8]]];
const submission = { identity: bob, signature };
const general = {
  type: 'general', title: '演示协议', startDate: '2027-01-01', endDate: '2027-12-31',
  terms: '第一条  交付蓝色样稿。\n第二条  仅限演示。', notes: '虚构备注', amount: '100.10', images: [],
};
const lease = {
  ...general, type: 'lease', title: '房屋租赁合同', period: 'month', amount: '3500',
  deposit: '3500', address: '虚构示范路 1 号',
};
const draftBody = overrides => ({ draftId: randomUUID(), identity: alice, requireFace: false, ...overrides });

function temporaryDb(t) {
  const root = join(import.meta.dirname, '..', 'data');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'test-'));
  const dbPath = join(dir, 'test.sqlite');
  const stores = [];
  t.after(() => {
    for (const store of stores) store.close();
    if (existsSync(dbPath)) unlinkSync(dbPath);
    rmdirSync(dir);
  });
  return { dbPath, stores };
}

function launch(t, options = {}) {
  let clock = Date.now();
  const store = openStore({
    dbPath: ':memory:', now: () => clock, linkTtlSeconds: 604800,
    provider: faceProvider('mock'), ...options,
  });
  let closed = false;
  const close = () => {
    if (!closed) store.close();
    closed = true;
  };
  if (options.stores) options.stores.push({ close });
  else t.after(close);
  return { ...store, close, advance: ms => { clock += ms; } };
}

function preview(store, content = general, options = {}) {
  const { draftId } = store.draft(a, draftBody(options));
  if (options.requireFace) store.verifyA(a, { draftId, outcome: 'pass' });
  const { previewId } = store.preview(a, { draftId, content });
  return { draftId, previewId, signature };
}

function issue(store, ...args) {
  return store.issue(a, preview(store, ...args));
}

function rejects(code, fn) {
  assert.throws(fn, error => error.code === code && error.status >= 400);
}

test('R04/R05 · 两方回执丢失重试仅存一份，不同资料或笔迹明确提示本次未生效', t => {
  const disk = temporaryDb(t);
  let store = launch(t, disk);
  const request = preview(store);
  const issued = store.issue(a, request);
  assert.deepEqual(store.issue(a, request), issued);
  const alternate = [[[0, 1], [1, 1]]];
  rejects('SIGNED_CONFLICT', () => store.issue(a, { ...request, signature: alternate }));
  const { token } = issued;
  assert.equal(store.read(token, b).token, undefined);
  const prepared = store.prepare(token, b, submission);
  assert.deepEqual(store.prepare(token, b, submission), prepared);
  assert.equal(store.list(b).length, 0);
  const signed = store.finish(token, b, prepared);
  assert.equal(signed.status, 'signed');
  assert.equal(signed.partyA.verifiedAt, null);
  assert.equal(signed.partyB.verifiedAt, null);
  assert.deepEqual(signed.partyA.signature, signature);
  assert.deepEqual(signed.partyB.signature, signature);
  for (const participant of [alice, bob]) {
    assert.ok(!JSON.stringify(signed).includes(participant.phone));
    assert.ok(!JSON.stringify(signed).includes(participant.idCard.toUpperCase()));
  }
  store.close();
  store = launch(t, disk);
  for (let i = 0; i < 6; i++) assert.deepEqual(store.finish(token, b, prepared), signed);
  assert.equal(store.issue(a, request).status, 'signed');
  assert.deepEqual(store.detail(b, null, signed.id), signed);
  assert.deepEqual(store.detail(a, null, signed.id), { ...signed, role: 'owner' });
  assert.deepEqual(store.prepare(token, b, submission), prepared);
  rejects('SIGNED_CONFLICT', () => store.prepare(token, b, { ...submission, signature: alternate }));
  rejects('SIGNED_CONFLICT', () => store.prepare(token, b, { ...submission, identity: alice }));
  rejects('SIGNED_CONFLICT', () => store.finish(token, third, prepared));
  for (const actor of [a, b]) assert.equal(store.list(actor).length, 1);
  assert.deepEqual(store.list(third), []);
  rejects('NOT_FOUND', () => store.detail(third, null, signed.id));
});

test('R03 · 租金周期与押金按版本锁定，两方合同库均跨重启保留附件、备注及笔迹', t => {
  const disk = temporaryDb(t);
  let store = launch(t, disk);
  const image = new PNG({ width: 2, height: 2 });
  image.data.fill(127);
  const url = 'data:image/png;base64,' + PNG.sync.write(image).toString('base64');
  const records = [];
  for (const [period, amount] of [['month', '3500'], ['quarter', '10200'], ['year', '39000']]) {
    const content = { ...lease, period, amount, notes: period + '\n备注', images: [url, url] };
    const locked = issue(store, content, { previousId: records.at(-1)?.id });
    assert.equal(locked.version, records.length + 1);
    assert.deepEqual(store.read(locked.token, b).content, content);
    const signed = store.finish(locked.token, b, store.prepare(locked.token, b, submission));
    assert.deepEqual(signed.content, content);
    records.push(locked);
  }
  assert.equal(new Set(records.map(item => item.number)).size, 1);
  assert.equal(new Set(records.map(item => item.token)).size, 3);
  const independent = issue(store);
  assert.equal(independent.version, 1);
  assert.notEqual(independent.number, records[0].number);
  assert.equal(independent.content.period, undefined);
  rejects('NOT_FOUND', () => store.draft(b, draftBody({ previousId: records[0].id })));
  store.close();
  store = launch(t, disk);
  assert.equal(store.list(a).length, 4);
  assert.equal(store.list(b).length, 3);
  for (const item of records) {
    for (const actor of [a, b]) {
      const details = store.detail(actor, null, item.id);
      assert.deepEqual(details.content, item.content);
      assert.deepEqual(details.partyA.signature, signature);
      assert.deepEqual(details.partyB.signature, signature);
    }
  }
});

test('R02/R06 · 中英文多行边界原样保留，身份、金额、备注超限或无效周期拒绝，空结束日先提示必填', t => {
  const store = launch(t);
  const { draftId } = store.draft(a, draftBody());
  for (const change of [{ name: ' ' }, { name: '甲'.repeat(41) }, { phone: '123' }, { phone: alice.phone + '0' },
    { idCard: '' }, { idCard: bob.idCard + '8' }, { idCard: '0'.repeat(17) + 'z' }]) {
    rejects('INVALID_INPUT', () => store.draft(a, draftBody({ identity: { ...alice, ...change } })));
  }
  const invalidContent = [
    { title: '甲'.repeat(81) }, { terms: '甲'.repeat(10012) }, { notes: '乙'.repeat(2001) },
    { amount: '0' }, { amount: '3.500' }, { amount: '99999999999' }, { amount: 12 }, { deposit: '-1' },
    { period: 'week' }, { period: undefined }, { period: '' }, { address: '' },
    { startDate: '2027-02-29' }, { endDate: '2026-01-01' }, { requireFace: true },
  ];
  for (const change of invalidContent) {
    rejects('INVALID_INPUT', () => store.preview(a, { draftId, content: { ...lease, ...change } }));
  }
  rejects('INVALID_IMAGE', () => store.preview(a, { draftId, content: { ...lease, images: ['坏图'] } }));
  assert.throws(() => store.preview(a, { draftId, content: { ...lease, endDate: '' } }), /请填写结束日期/);
  const boundary = {
    ...lease, title: 'T'.repeat(80), terms: '甲\n乙 '.repeat(2500), notes: 'A\n  '.repeat(500),
    amount: '9999999999.99', deposit: '0',
  };
  const { previewId } = store.preview(a, { draftId, content: boundary });
  const issued = store.issue(a, { draftId, previewId, signature });
  assert.deepEqual(issued.content, boundary);
  assert.deepEqual(store.read(issued.token, b).content, boundary);
  const prepared = store.prepare(issued.token, b, submission);
  store.finish(issued.token, b, prepared);
  for (const actor of [a, b]) assert.deepEqual(store.detail(actor, null, issued.id).content, boundary);
});

test('双签顺序、身份变更、跨角色及跨版本隔离，核验失败取消超时过期后可重试', t => {
  const store = launch(t);
  const body = draftBody({ requireFace: true });
  const { draftId } = store.draft(a, body);
  const verify = outcome => store.verifyA(a, { draftId, outcome });
  const show = () => store.preview(a, { draftId, content: general });
  rejects('FACE_REQUIRED', show);
  rejects('NOT_FOUND', () => store.verifyA(b, { draftId, outcome: 'pass' }));
  rejects('INVALID_INPUT', () => store.draft(a, { ...body, verified: true }));
  const failures = [['fail', 'FACE_FAILED'], ['cancel', 'FACE_CANCELLED'], ['timeout', 'FACE_TIMEOUT'],
    ['expired', 'FACE_EXPIRED'], ['off', 'FACE_UNAVAILABLE']];
  for (const [outcome, code] of failures) {
    verify('pass');
    rejects(code, () => verify(outcome));
    rejects('FACE_REQUIRED', show);
  }
  verify('pass');
  const prior = show();
  const other = store.draft(a, draftBody({ requireFace: true }));
  rejects('FACE_REQUIRED', () => store.preview(a, { draftId: other.draftId, content: general }));
  store.draft(a, { ...body, identity: { ...alice, phone: '1001' + alice.phone.slice(4) } });
  store.draft(a, body);
  rejects('FACE_REQUIRED', show);
  verify('pass');
  rejects('PREVIEW_REQUIRED', () => store.issue(a, { draftId, previewId: prior.previewId, signature }));
  const request = { draftId, previewId: show().previewId, signature };
  store.advance(300000);
  rejects('FACE_REQUIRED', () => store.issue(a, request));
  assert.equal(store.list(a).length, 0);
  verify('pass');
  const first = store.issue(a, request);
  const second = issue(store, lease, { requireFace: true, previousId: first.id });
  const token = first.token;
  store.advance(301000);
  rejects('SIGNATURE_REQUIRED', () => store.finish(token, b, { outcome: 'pass' }));
  const priorInk = store.prepare(token, b, { ...submission, identity: alice });
  const prepared = store.prepare(token, b, submission);
  rejects('SIGNATURE_REQUIRED', () => store.finish(token, b, { ...priorInk, outcome: 'pass' }));
  rejects('SIGNATURE_REQUIRED', () => store.finish(token, third, { ...prepared, outcome: 'pass' }));
  rejects('SIGNATURE_REQUIRED', () => store.finish(second.token, b, { ...prepared, outcome: 'pass' }));
  for (const [outcome, code] of failures) {
    rejects(code, () => store.finish(token, b, { ...prepared, outcome }));
    const pending = store.read(token, b);
    assert.equal(pending.status, 'pending');
    assert.equal(pending.partyB, null);
    assert.deepEqual(pending.partyA, first.partyA);
    assert.equal(store.list(b).length, 0);
  }
  const signed = store.finish(token, b, { ...prepared, outcome: 'pass' });
  assert.ok(signed.partyA.verifiedAt && signed.partyB.verifiedAt);
  assert.equal(store.read(second.token, b).status, 'pending');
});

test('甲乙双方均拒绝空白、单击和超限签名，乙方只提交本人资料和笔迹', t => {
  const store = launch(t);
  const request = preview(store);
  const invalid = [null, [], [[]], [[[0, 0]]], [[[0, 0], [0.01, 0]]], [[[0, 0], [-1, 1]]],
    [[[0, 0], [null, 1]]], Array(129).fill(signature[0]), [Array(8001).fill([0, 0])]];
  for (const ink of invalid) rejects('INVALID_INPUT', () => store.issue(a, { ...request, signature: ink }));
  const { token } = store.issue(a, request);
  for (const change of [
    ...invalid.map(ink => ({ signature: ink })), { identity: { ...bob, phone: '123' } },
    { identity: { ...bob, idCard: '' } }, { identity: { ...bob, name: ' ' } },
    { terms: '修改甲方内容' }, { requireFace: true }, { verified: true }, { period: 'year' },
  ]) rejects('INVALID_INPUT', () => store.prepare(token, b, { ...submission, ...change }));
  assert.equal(store.read(token, b).status, 'pending');
});

test('服务未配置阻止双向核验，重启恢复后可重试，不影响免核验合同', t => {
  const disk = temporaryDb(t);
  let store = launch(t, disk);
  const request = preview(store, lease, { requireFace: true });
  const issued = issue(store, general, { requireFace: true });
  const prepared = store.prepare(issued.token, b, submission);
  store.close();
  store = launch(t, { ...disk, provider: faceProvider('off') });
  const verify = { draftId: request.draftId, outcome: 'pass' };
  const finish = { ...prepared, outcome: 'pass' };
  rejects('FACE_UNAVAILABLE', () => store.verifyA(a, verify));
  rejects('FACE_UNAVAILABLE', () => store.issue(a, request));
  rejects('FACE_UNAVAILABLE', () => store.finish(issued.token, b, finish));
  const direct = issue(store);
  store.finish(direct.token, b, store.prepare(direct.token, b, submission));
  store.close();
  store = launch(t, disk);
  rejects('FACE_REQUIRED', () => store.issue(a, request));
  store.verifyA(a, verify);
  assert.equal(store.issue(a, request).status, 'pending');
  assert.equal(store.finish(issued.token, b, finish).status, 'signed');
});

test('失效、过期邀请不可再读或签，原参与者仍能从合同库找回历史结果', t => {
  const store = launch(t, { linkTtlSeconds: 1 });
  const first = issue(store);
  const second = issue(store);
  const signed = store.finish(first.token, b, store.prepare(first.token, b, submission));
  const prepared = store.prepare(second.token, b, submission);
  rejects('INVALID_LINK', () => store.read('', b));
  rejects('INVALID_LINK', () => store.read('invalid', b));
  store.advance(1000);
  for (const { token } of [first, second]) {
    rejects('LINK_EXPIRED', () => store.read(token, b));
    rejects('LINK_EXPIRED', () => store.prepare(token, b, submission));
    rejects('LINK_EXPIRED', () => store.finish(token, b, prepared));
  }
  assert.deepEqual(store.detail(b, null, first.id), signed);
  assert.equal(store.detail(a, null, first.id).status, 'signed');
  assert.equal(store.detail(a, null, second.id).status, 'expired');
});

test('旧库只读兼容，连续重启两次保留待签、已签、过期、多版本及归属，不补造缺失资料', t => {
  const disk = temporaryDb(t);
  const old = new DatabaseSync(disk.dbPath);
  old.exec(`
    CREATE TABLE contracts (id TEXT PRIMARY KEY, owner TEXT, token TEXT, series TEXT,
      version INTEGER, draft TEXT, created INTEGER, expires INTEGER);
    CREATE TABLE signatures (contract TEXT PRIMARY KEY, result TEXT);
  `);
  const oldOwner = newToken();
  const oldToken = newToken();
  const { type, notes, images, ...fields } = general;
  const content = { ...fields, partyA: '历史甲方', phone: alice.phone, contact: alice.name, requireFace: false };
  for (let i = 1; i <= 3; i++) {
    old.prepare('INSERT INTO contracts VALUES (?,?,?,?,?,?,?,?)')
      .run('old-' + i, oldOwner, i === 1 ? oldToken : newToken(), 'series', i, JSON.stringify(content), 0, i === 3 ? 10 : 1000);
  }
  old.prepare('INSERT INTO signatures VALUES (?,?)').run('old-2', JSON.stringify({
    partyB: bob.name, phone: bob.phone, signature, signedAt: new Date(88).toISOString(), verifiedAt: null,
  }));
  old.close();
  for (let i = 0; i < 2; i++) {
    const store = launch(t, { ...disk, now: () => 100 });
    assert.equal(store.list(a, null).length, 0);
    const rows = store.list(a, oldOwner).sort((x, y) => x.version - y.version);
    assert.deepEqual(rows.map(row => row.status), ['pending', 'signed', 'expired']);
    assert.deepEqual(rows.map(row => row.id), ['old-1', 'old-2', 'old-3']);
    assert.ok(rows.every(row => row.legacy && !row.partyA.signature && !row.partyA.idCard));
    assert.deepEqual(rows[1].partyB.signature, signature);
    assert.equal(rows[1].partyB.idCard, '');
    assert.equal(rows[1].content.period, undefined);
    assert.equal(rows[1].content.terms, general.terms);
    assert.equal(store.detail(a, oldOwner, 'old-3').status, 'expired');
    assert.equal(store.read(oldToken, b).legacy, true);
    rejects('LEGACY', () => store.prepare(oldToken, b, submission));
    store.close();
  }
});
