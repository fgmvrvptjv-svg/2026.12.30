import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../server.js';
import { newToken } from '../server/contracts.js';

async function localAI(t, aiMode) {
  const app = createApp({ dbPath: ':memory:', lanHost: '', aiMode });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const actor = newToken();
  return async description => {
    const res = await fetch('http://127.0.0.1:' + app.address().port + '/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Actor': actor },
      body: JSON.stringify({ description }),
    });
    const data = await res.json();
    return { status: res.status, ...data };
  };
}

const candidate = fields => ({ fields, missing: [] });

test('A01 · 本机 HTTP 真实 8 秒截止，忽略、拒绝、返回备用候选均超时，迟到不影响重试', async t => {
  const late = Promise.withResolvers();
  let aborted = 0;
  const suggest = await localAI(t, ({ description }, signal) => {
    if (description === '重试') return candidate({ amount: '601.15' });
    if (description === '提前失败') throw new Error('模拟提供方故障');
    if (description === '忽略中止') return late.promise;
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => {
      aborted++;
      if (description === '中止即拒绝') reject(new Error('停止'));
      else resolve(candidate({ amount: '520.88' }));
    }, { once: true }));
  });
  const start = performance.now();
  const results = await Promise.all(['忽略中止', '中止即拒绝', '中止即返回'].map(suggest));
  assert.ok(performance.now() - start >= 7900, '默认截止不应提前触发');
  assert.equal(aborted, 2);
  const retry = suggest('重试');
  late.resolve(candidate({ amount: '520.88' }));
  assert.deepEqual(await retry, { status: 200, ...candidate({ amount: '601.15' }) });
  const failure = await suggest('提前失败');
  assert.deepEqual([failure.status, failure.code], [502, 'AI_FAILED']);
  assert.deepEqual(results.map(r => [r.status, r.code]), Array(3).fill([504, 'AI_TIMEOUT']));
  for (const r of results) {
    assert.match(r.error, /超时.*重试/);
    assert.equal(r.fields, undefined);
  }
});

test('A02 · 候选金额按字段验收，允许十位整数两位小数，拒绝非法格式和类型', async t => {
  const amounts = ['12345678.12', '123456789.12', '9999999999.99', '0', '0.00', '-1', '9'.repeat(11),
    '1.234', '01', '1e3', '1.', ' 99 ', null, true, 500, ['500'], {}];
  const suggest = await localAI(t, ({ description }) => candidate({ amount: amounts[Number(description)] }));
  const results = await Promise.all(amounts.map((_, i) => suggest(String(i))));
  assert.deepEqual(results.slice(0, 3).map(r => [r.status, r.fields?.amount]),
    amounts.slice(0, 3).map(value => [200, value]));
  for (const r of results.slice(3)) assert.deepEqual([r.status, r.code], [502, 'AI_RESULT']);
});

const ranges = ['2027.01.01-2027.12.31', '2027-01-01 - 2027-12-31', '2027.01.01至2027.12.31',
  '2028-02-29 - 2028-03-01'];
test('A03 · 本地替身接受三种租期写法并保留原文，输入和候选均拒绝混入的敏感信息', async t => {
  const suggest = await localAI(t, 'stub');
  const descriptions = ranges.map(value => '示例样板间租期' + value + '，年租39000元。');
  const results = await Promise.all(descriptions.map(suggest));
  assert.deepEqual(results.map(r => r.status), ranges.map(() => 200));
  results.forEach((r, i) => assert.ok(r.fields.terms.includes(descriptions[i])));
  const invalid = ['2027.02.29-2027.12.31', '2027-01-01 - 2027-13-31', '2027.02.29至2027.12.31',
    '0'.repeat(16), '0'.repeat(5) + ranges[0], ranges[0] + '0'.repeat(5),
    '甲'.repeat(1001), ...['1' + '0'.repeat(10), '0'.repeat(17) + 'X', '签名', '人脸',
      'data:image/png;base64,AAAA'].map(extra => descriptions[0] + extra)];
  let notes = '';
  const provider = await localAI(t, () => candidate({ notes }));
  for (const value of invalid) {
    const input = await suggest(value);
    assert.deepEqual([input.status, input.code], [400, 'AI_INPUT']);
    notes = value.length > 1000 ? '甲'.repeat(2001) : value;
    const output = await provider('普通租约');
    assert.deepEqual([output.status, output.code], [502, 'AI_RESULT']);
  }
});
