import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { openStore, newToken } from '../server/contracts.js';
import { faceProvider } from '../server/face.js';

const owner = newToken();
const identity = { name: '演示甲', phone: '1' + '0'.repeat(10), idCard: '0'.repeat(17) + 'X' };
const content = { type: 'general', title: '虚构时序样例', terms: '虚构演示正文', notes: '原文',
  startDate: '2027-01-01', endDate: '2027-12-31', amount: '120', images: [] };
const signature = [[[0, 0.3], [0.5, 0.5], [1, 0.8]]];

function ready(store) {
  const draftId = randomUUID();
  store.draft(owner, { draftId, identity, requireFace: true });
  store.verifyA(owner, { draftId, outcome: 'pass' });
  const { previewId } = store.preview(owner, { draftId, content });
  return { draftId, previewId };
}

test('F01 · 先核对未发，重启仍拒绝迟到签发，重复核对不能撤销新预览', t => {
  const dir = mkdtempSync(join(import.meta.dirname, '..', 'test-results-f01-'));
  const dbPath = join(dir, 'draft.sqlite');
  const launch = () => openStore({ dbPath, now: Date.now, linkTtlSeconds: 3600, provider: faceProvider('mock') });
  let db = launch();
  t.after(() => { db.close(); unlinkSync(dbPath); rmdirSync(dir); });
  const old = ready(db);
  const other = ready(db);
  const resolve = () => db.resolveIssue(owner, old);
  assert.throws(() => db.resolveIssue(newToken(), old), { code: 'NOT_FOUND' });
  assert.throws(() => db.resolveIssue(owner, { ...other, previewId: old.previewId }), { code: 'PREVIEW_CHANGED' });
  assert.equal(resolve().issued, false);
  db.close();
  db = launch();
  assert.equal(resolve().issued, false);
  assert.throws(() => db.issue(owner, { ...old, signature }), { code: 'PREVIEW_REQUIRED' });
  assert.equal(db.list(owner).length, 0);
  const { draftId } = old;
  const { previewId } = db.preview(owner, { draftId, content });
  assert.notEqual(previewId, old.previewId);
  assert.throws(resolve, { code: 'PREVIEW_CHANGED' });
  assert.throws(() => db.issue(owner, { ...old, signature }), { code: 'PREVIEW_REQUIRED' });
  assert.equal(db.issue(owner, { draftId, previewId, signature }).status, 'pending');
  assert.equal(db.issue(owner, { ...other, signature }).status, 'pending');
  assert.equal(db.list(owner).length, 2);
});

test('F01 · 先签发再核对只返回已发状态，原件与邀请唯一，禁止编辑', t => {
  const db = openStore({ dbPath: ':memory:', now: Date.now, linkTtlSeconds: 3600, provider: faceProvider('mock') });
  t.after(db.close);
  const request = ready(db);
  const issue = () => db.issue(owner, { ...request, signature });
  const first = issue();
  assert.deepEqual(db.resolveIssue(owner, request), { issued: true, contractId: first.id });
  assert.throws(() => db.preview(owner, { draftId: request.draftId, content }), { code: 'SIGNED_CONFLICT' });
  assert.ok(issue().token === first.token);
  assert.deepEqual(issue().partyA.signature, signature);
  assert.equal(db.list(owner).length, 1);
});
