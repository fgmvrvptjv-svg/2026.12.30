import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { createApp } from '../server.js';
import { newToken } from '../server/contracts.js';
import { blank, example, upperMoney } from '../public/templates.js';

const owner = newToken(), signer = newToken(), outsider = newToken();
const identity = { name:'示例甲', phone:'1' + '0'.repeat(10), idCard:'0'.repeat(17) + 'x' };
const other = { name:'示例乙', phone:'1' + '0'.repeat(9) + '1', idCard:'0'.repeat(17) + '2' };
const signature = [[[0, 0.3], [0.4, 0.7], [1, 0.4]]];
const submission = { identity:other, signature:[[[0, 0.1], [0.9, 0.6]]] };
function content(type, fields = {}) {
  const d = blank(type);
  return Object.assign(d, example(d), fields);
}
function draft(type, fields = {}) {
  return { draftId:randomUUID(), type, identityVersion:1, requireFace:false, identity, ...fields };
}

async function serve(t, dbPath = ':memory:') {
  let clock = Date.now();
  const app = createApp({ dbPath, faceMode:'mock', aiMode:'off', lanHost:'', linkTtlSeconds:60, now:() => clock });
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  const close = () => new Promise(resolve => app.close(resolve));
  t.after(() => app.listening && close());
  const base = 'http://127.0.0.1:' + app.address().port + '/api/';
  async function call(path, data, { actor = owner, token, status = 200 } = {}) {
    const headers = { 'X-Actor':actor, 'Content-Type':'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(base + path, {
      method:data ? 'POST' : 'GET', headers, body:data ? JSON.stringify(data) : undefined,
    });
    const result = await response.json();
    assert.equal(response.status, status, path + ' ' + (result.code || ''));
    return result;
  }
  return { call, close, expire:() => { clock += 61_000; } };
}

test('ESIGN-003 · 人民币大写精确到分，整数、含零、整角、零元几分、角分齐全及无效输入', () => {
  for (const [amount, expected] of [
    ['0.03','零元叁分'], ['0.70','零元柒角整'], ['10','壹拾元整'], ['101.01','壹佰零壹元零壹分'],
    ['10000.35','壹万元叁角伍分'], ['10000.36','壹万元叁角陆分'], ['100010001','壹亿零壹万零壹元整'],
    ['100000008.9','壹亿零捌元玖角整'], ['123400.00','壹拾贰万叁仟肆佰元整'],
  ]) assert.equal(upperMoney(amount), expected);
  for (const bad of [null, 1, '', '-1', '1.235', '1e8', '01', '1'.repeat(11)]) assert.equal(upperMoney(bad), '');
});

test('ESIGN-003 · 四类双签开关核验，借贷两种方向，签发锁定、重试及双方唯一归档', async t => {
  const { call } = await serve(t);
  let count = 0;
  for (const requireFace of [false, true]) {
    for (const [type, ownerRole] of [['lease'], ['loan','lender'], ['loan','borrower'], ['general'], ['custom']]) {
      const data = content(type);
      if (ownerRole) data.ownerRole = ownerRole;
      const body = draft(type, { requireFace, ownerRole });
      const key = { draftId:body.draftId, identityVersion:1 };
      await call('draft', body);
      if (requireFace) {
        await call('preview', { ...key, content:data }, { status:403 });
        await call('verify', { ...key, outcome:'pass' });
      }
      const { previewId } = await call('preview', { ...key, content:data });
      const request = { ...key, previewId, signature };
      const sent = await call('issue', request);
      assert.equal(sent.status, 'pending');
      assert.ok(isDeepStrictEqual(await call('issue', request), sent));
      await call('preview', { ...key, content:data }, { status:409 });
      await call('draft', body, { status:409 });
      const invited = { token:new URL(sent.url).hash.slice(1), actor:signer };
      const read = await call('sign', null, invited);
      assert.deepEqual(read.content, sent.content);
      assert.deepEqual(read.content, type === 'lease' ? { ...data, articles:sent.content.articles } : data);
      assert.equal(read.partyA.name, identity.name);
      assert.equal(read.partyB, null);
      assert.equal(Boolean(read.partyA.verifiedAt), requireFace);
      const prepared = await call('sign/prepare', submission, invited);
      if (requireFace) {
        await call('sign/finish', { ...prepared, outcome:'fail' }, { ...invited, status:422 });
        assert.equal((await call('sign', null, invited)).status, 'pending');
        prepared.outcome = 'pass';
      }
      const signed = await call('sign/finish', prepared, invited);
      assert.ok(isDeepStrictEqual(signed, await call('sign/finish', prepared, invited)));
      assert.equal(signed.status, 'signed');
      assert.equal(signed.partyB.name, other.name);
      assert.equal(Boolean(signed.partyB.verifiedAt), requireFace);
      count++;
      for (const actor of [owner, signer]) {
        const all = await call('contracts', null, { actor });
        assert.equal(all.contracts.length, count);
        const summary = all.contracts.find(c => c.id === sent.id);
        assert.equal(summary.content.type, type);
        assert.equal(summary.content.ownerRole, ownerRole);
        const saved = await call('contracts/' + sent.id, null, { actor });
        assert.ok(isDeepStrictEqual(saved, { ...signed, role:actor === owner ? 'owner' : 'signer' }));
      }
    }
  }
  assert.deepEqual((await call('contracts', null, { actor:outsider })).contracts, []);
});

test('ESIGN-003 · 租赁十五条锁定，月季年独立金额、不同付款安排及修订互不覆盖', async t => {
  const { call } = await serve(t);
  const records = [];
  for (const [period, amount, paymentPeriod, price, payment] of [
    ['month','3500','year','每月租金为人民币 3,500 元','按年支付'],
    ['quarter','10200','half','每季度租金为人民币 10,200 元','按半年支付'],
    ['year','39000','month','每年租金为人民币 39,000 元','按月支付'],
    ['month','3500','quarter','每月租金为人民币 3,500 元','按季度支付'],
  ]) {
    const body = draft('lease', { previousId:records.at(-1)?.id });
    const data = content('lease', { period, amount, paymentPeriod, deliveryDate:'2026-12-30',
      returnDate:'2028-01-02', sublet:'手工转租约定', terms:'手工补充条款' });
    const key = { draftId:body.draftId, identityVersion:1 };
    await call('draft', body);
    for (const change of [{ paymentPeriod:'week' }, { articles:[] }, { waterFee:'他人' }, { deliveryDate:'' },
      { returnDate:'2026-01-01' }, { area:'0' }, { sublet:'' }, { deposit:'-1' }, { paymentMethod:'' }]) {
      await call('preview', { ...key, content:{ ...data, ...change } }, { status:400 });
    }
    const { previewId } = await call('preview', { ...key, content:data });
    const saved = await call('issue', { ...key, previewId, signature });
    const { articles } = saved.content;
    assert.equal(articles.length, 15);
    assert.ok(articles[2].parts[0].includes(price) && articles[2].parts[1].includes(payment));
    assert.ok(articles[3].parts[0].includes('押金为人民币 3,500 元'));
    assert.ok(articles[5].parts[0].includes(data.deliveryDate) && articles[5].parts[0].includes(data.returnDate));
    assert.ok(articles[8].parts[1].includes(data.sublet));
    assert.equal(articles[14].parts[0], data.terms);
    records.push(saved);
    assert.equal(saved.number, records[0].number);
    assert.equal(saved.version, records.length);
  }
  for (const record of records) assert.deepEqual((await call('contracts/' + record.id)).content, record.content);
});

test('ESIGN-003 · 类型和借贷方向不可串用，模板白名单、资料版本、旧预览和无效金额校验', async t => {
  const { call } = await serve(t);
  for (const body of [
    draft('complaint'), draft('unknown'), draft('loan'), draft('loan', { ownerRole:'payer' }),
    draft('custom', { ownerRole:'lender' }), draft('general', { identityVersion:undefined }),
  ]) await call('draft', body, { status:400 });
  const body = draft('loan', { ownerRole:'borrower' });
  const key = { draftId:body.draftId, identityVersion:1 };
  await call('draft', body);
  for (const change of [{ ownerRole:'lender' }, { type:'custom', ownerRole:undefined }]) {
    await call('draft', { ...body, ...change }, { status:409 });
  }
  const data = content('loan', { ownerRole:'borrower', rate:'0' });
  for (const change of [{ ownerRole:'lender' }, { type:'receipt' }, { rate:'-1' }, { rate:'' }, { endDate:'2026-01-01' },
    { amount:0 }, { amount:'0' }, { amount:'1.234' }, { amount:'1'.repeat(11) }, { deposit:'0' }, { images:['坏图'] }]) {
    await call('preview', { ...key, content:{ ...data, ...change } }, { status:400 });
  }
  const prior = await call('preview', { ...key, content:data });
  data.amount = '0.03';
  const next = await call('preview', { ...key, content:data });
  await call('issue', { ...key, signature, previewId:prior.previewId }, { status:409 });
  const issued = await call('issue', { ...key, signature, previewId:next.previewId });
  assert.equal(issued.content.amount, '0.03');
  await call('draft', draft('custom', { previousId:issued.id }), { status:409 });
  const custom = draft('custom');
  await call('draft', custom);
  for (const change of [{ title:'' }, { terms:'' }, { amount:'1' }, { period:'year' }]) {
    await call('preview', { draftId:custom.draftId, identityVersion:1, content:content('custom', change) }, { status:400 });
  }
});

test('ESIGN-003 · 个人收据只需收款人手写，证件类型与号码脱敏、重试唯一、无到期和付款任务', async t => {
  const { call, expire } = await serve(t);
  const recipient = { ...identity, idType:'护照', idCard:'AB' + '0'.repeat(6) + 'x' };
  const body = draft('receipt', { identity:recipient });
  const key = { draftId:body.draftId, identityVersion:1 };
  const data = content('receipt', { payerIdCard:other.idCard, payerPhone:other.phone });
  for (const change of [{ requireFace:true }, { identity }, { identity:{ ...recipient, idType:'居民身份证' } }]) {
    await call('draft', { ...body, ...change }, { status:400 });
  }
  const saved = await call('draft', body);
  assert.equal(saved.partyA.idType, '护照');
  assert.equal(saved.partyA.idCard, 'AB0**000X');
  await call('verify', { ...key, outcome:'pass' }, { status:409 });
  await call('draft', { ...body, identity:{ ...recipient, idType:'其他证件' } }, { status:409 });
  for (const change of [{ payerPhone:'12' }, { payerIdCard:'无效' }, { payerName:'' }, { receiptDate:'2027-02-29' },
    { amount:'0' }, { amount:'34.012' }, { payerVerified:true }, { payerSignature:signature }]) {
    await call('preview', { ...key, content:{ ...data, ...change } }, { status:400 });
  }
  const { previewId } = await call('preview', { ...key, content:data });
  const request = { ...key, previewId };
  await call('issue', request, { status:400 });
  const receipt = await call('issue', { ...request, signature });
  assert.equal(receipt.status, 'issued');
  assert.equal(receipt.partyB, null);
  assert.equal(receipt.partyA.verifiedAt, null);
  assert.ok(isDeepStrictEqual(receipt.partyA.signature, signature));
  assert.equal(receipt.expiresAt, null);
  assert.ok(!receipt.url && !receipt.token);
  assert.equal(receipt.content.payerPhone, '100****0001');
  assert.equal(receipt.content.payerIdCard, '000***********0002');
  assert.ok(![recipient.idCard.toUpperCase(), recipient.phone, other.phone, other.idCard]
    .some(raw => JSON.stringify(receipt).includes(raw)));
  await call('issue', { ...request, signature:submission.signature }, { status:409 });
  await call('draft', body, { status:409 });
  expire();
  assert.ok(isDeepStrictEqual(await call('issue', { ...request, signature }), receipt));
  assert.equal((await call('issue/resolve', request)).issued, true);
  assert.equal((await call('contracts')).contracts.length, 1);
  assert.deepEqual((await call('contracts', null, { actor:signer })).contracts, []);
  await call('contracts/' + receipt.id, null, { actor:signer, status:404 });
  await call('sign/prepare', submission, { actor:signer, status:404 });
});

test('ESIGN-003 · 起诉状增删请求及证据，未知可空、冲突保护、仅本人重开，跨两次重启与已签档案分离', async t => {
  const dir = mkdtempSync(join(import.meta.dirname, '..', 'test-results-003-'));
  const dbPath = join(dir, 'docs.sqlite');
  let app = await serve(t, dbPath);
  const { call } = app;
  const photo = new PNG({ width:2, height:2 });
  photo.data.fill(155);
  const image = 'data:image/png;base64,' + PNG.sync.write(photo).toString('base64');
  const data = { ...blank('complaint'), ...identity, terms:'待核对事实', notes:'示例草稿', images:[image] };
  const body = { draftId:randomUUID(), revision:0, content:data };
  const first = await call('complaint', body);
  assert.ok(isDeepStrictEqual(first, await call('complaint', body)));
  assert.equal(first.status, 'draft');
  assert.equal(first.content.defendantName, '');
  assert.equal(first.content.defendantIdCard, '');
  assert.equal(first.revision, 1);
  assert.ok(!first.url && !first.token && !first.partyA.signature && !first.partyB);
  const key = { draftId:body.draftId, identityVersion:1 };
  await call('draft', { ...draft('lease'), ...key }, { status:409 });
  await call('issue', { ...key, signature }, { status:404 });
  await call('preview', { ...key, content:data }, { status:404 });
  await call('contracts/' + first.id, null, { actor:outsider, status:404 });
  for (const change of [{ type:'general' }, { requests:['占'.repeat(2001)] }, { evidence:[{ item:'示例' }] },
    { defendantPhone:'22' }, { signature }, { images:['无效'] }]) {
    await call('complaint', { ...body, content:{ ...data, ...change } }, { status:400 });
  }
  data.requests = ['示例请求之一', '示例请求之二'];
  data.evidence = [{ item:'示例附件', source:'自制图片' }, { item:'待补证据', source:'' }];
  const second = await call('complaint', { ...body, revision:1 });
  assert.equal(second.id, first.id);
  assert.ok(isDeepStrictEqual(second.content, data));
  await call('complaint', { ...body, revision:1, content:first.content }, { status:409 });
  data.requests.shift();
  data.evidence.pop();
  const third = await call('complaint', { ...body, revision:2 });
  assert.equal(third.revision, 3);
  assert.ok(isDeepStrictEqual(third.content, data));
  const signed = draft('receipt', { identity:{ ...identity, idType:'居民身份证' } });
  await call('draft', signed);
  await call('complaint', { ...body, draftId:signed.draftId }, { status:409 });
  const ref = { draftId:signed.draftId, identityVersion:1 };
  const { previewId } = await call('preview', { ...ref, content:content('receipt') });
  const receipt = await call('issue', { ...ref, signature, previewId });
  for (let i = 0; i < 2; i++) {
    await app.close();
    app = await serve(t, dbPath);
    const { contracts } = await app.call('contracts');
    assert.deepEqual(contracts.map(c => c.status).sort(), ['draft', 'issued']);
    assert.ok(!JSON.stringify(contracts).includes(identity.phone));
    assert.ok(isDeepStrictEqual(await app.call('contracts/' + first.id), third));
    assert.ok(isDeepStrictEqual(await app.call('contracts/' + receipt.id), receipt));
    assert.deepEqual((await app.call('contracts', null, { actor:signer })).contracts, []);
  }
  await app.close();
  unlinkSync(dbPath);
  rmdirSync(dir);
});
