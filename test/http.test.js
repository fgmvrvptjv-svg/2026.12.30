import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server.js';
import { newToken } from '../server/contracts.js';

const owner = newToken();
const signer = newToken();
const other = newToken();
const identity = { name:'虚构租客', phone:'1' + '0'.repeat(10), idCard:'0'.repeat(17) + 'x' };
const signature = [[[0.1,0.2],[0.5,0.7]]];
const lease = {
  title:'租赁专项', type:'lease', period:'quarter', amount:'10200', deposit:'3500', address:'示例路',
  startDate:'2027-01-01', endDate:'2027-06-30', terms:'租金按约定支付', notes:'双方可见', images:[],
};

async function launch(t) {
  const server = createApp({ dbPath:':memory:', faceMode:'mock', lanHost:'', linkTtlSeconds:60 });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return async (actor, path, body, token, expected = 200) => {
    const headers = { 'Content-Type':'application/json', 'X-Actor':actor };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(base + '/api/' + path, {
      headers, method:body ? 'POST' : 'GET', body:JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, path + ' ' + (data.code || ''));
    return data;
  };
}

test('HTTP · R01 首发并行、R05 双方并发重试、双核验及租赁快照一致', async t => {
  const send = await launch(t);
  const repeat = job => Promise.all(Array.from({ length:6 }, job));
  await Promise.all([false,true].map(async requireFace => {
    const draftId = randomUUID();
    const content = { ...lease, title:requireFace ? '模拟核验租约' : '免核验租约' };
    const draft = await send(owner,'draft',{ draftId, identity, requireFace });
    assert.equal(draft.url, undefined);
    if (requireFace) {
      await send(owner,'preview',{ draftId, content },null,403);
      await send(owner,'verify',{ draftId, outcome:'pass' });
    }
    await send(owner,'preview',{ draftId, content:{...content, period:'week'} },null,400);
    const { previewId } = await send(owner,'preview',{ draftId, content });
    const responses = await repeat(() => send(owner,'issue',{ draftId, previewId, signature }));
    assert.equal(new Set(responses.map(c => c.id)).size, 1);
    const issued = responses[0];
    assert.equal(issued.status,'pending');
    assert.equal(issued.lan,false);
    const token = new URL(issued.url).hash.slice(1);
    await send(other,'contracts/' + issued.id,undefined,null,404);
    const read = await send(signer,'sign',undefined,token);
    assert.deepEqual(read.content,content);
    assert.equal(read.url,undefined);
    assert.equal(read.token,undefined);
    await send(signer,'sign/finish',{ outcome:'pass' },token,409);
    const prepared = await send(signer,'sign/prepare',{ identity, signature },token);
    if (requireFace) await send(signer,'sign/finish',{ ...prepared, outcome:'fail' },token,422);
    const completed = await repeat(() => send(signer,'sign/finish',
      requireFace ? { ...prepared, outcome:'pass' } : prepared,token));
    for (const c of completed) {
      assert.equal(c.status,'signed');
      assert.deepEqual(c.content, content);
      assert.equal(Boolean(c.partyB.verifiedAt),requireFace);
    }
    const own = await send(owner,'contracts/' + issued.id);
    assert.equal(own.url,undefined);
    assert.deepEqual({ ...own, role:'signer' },completed[0]);
  }));
  for (const actor of [owner,signer]) {
    const { contracts } = await send(actor,'contracts');
    assert.equal(contracts.length,2);
    assert.equal(new Set(contracts.map(c => c.number)).size,2);
  }
  assert.equal((await send(other,'contracts')).contracts.length,0);
});
