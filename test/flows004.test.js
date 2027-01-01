import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { createApp } from '../server.js';
import { newToken } from '../server/contracts.js';
import { openFlows } from '../server/flows.js';
import { catalog, newDocument, roleNames } from '../public/catalog.js';
import { defaultZone } from '../public/file-schema.js';

const owner = newToken(), peer = newToken(), third = newToken(), stranger = newToken();
const person = (i = 0) => ({
  name:['示例小宇','示例乙','示例丙'][i],
  phone:'1' + '0'.repeat(9) + i, idCard:'0'.repeat(16) + i + 'x',
});
const ink = [[[0.1,0.2],[0.5,0.8],[0.7,0.3]]];
const reason = '虚构演示的协商原因';
const problem = code => e => e.code === code;
const stale = problem('FLOW_CHANGED');
const invalid = problem('INVALID_INPUT');
const missing = problem('NOT_FOUND');
const changed = problem('IDENTITY_CHANGED');

function draft(type = 'lease', ownerIndex = 0, supplied = false) {
  return {
    op:'prepare', draftId:randomUUID(), identityVersion:1, content:newDocument(type, true), ownerIndex,
    parties:[0,1].map(i => ({ identity:i === ownerIndex ? person(0) : supplied ? person(1) : null })),
  };
}

function setup(t, disk = false) {
  const dir = disk && mkdtempSync(join(import.meta.dirname, '..', 'test-results-004-'));
  const dbPath = disk ? join(dir,'fiction.sqlite') : ':memory:';
  let clock = Date.parse('2027-01-01T00:00:00.000Z');
  const open = () => openFlows({ dbPath, now:() => clock });
  let store = open();
  t.after(() => {
    store.close();
    if (disk) {
      unlinkSync(dbPath);
      rmdirSync(dir);
    }
  });
  const call = (actor, body, token) => store.request(actor, body, token);
  const get = (actor, id, token) => call(actor, { op:'get', id }, token);
  const act = (actor, { id, revision }, op, more, token) =>
    call(actor, { id, revision, op, ...more }, token);
  const send = body => {
    const { draftId, snapshot } = call(owner, body);
    return call(owner, { op:'issue', draftId, snapshot });
  };
  const fill = (c, identity = person(1)) =>
    act(peer, c, 'fill', { identity }, c.parties[1 - c.ownerIndex].token);
  const sign = (actor, c) => act(actor,c,'sign',{ signature:ink });
  const list = actor => call(actor, { op:'list' }).contracts;
  return { call, send, get, act, fill, sign, list, tick:ms => clock += ms,
    restart:() => { store.close(); store = open(); } };
}

test('004 · 20 种可签模板按实际角色签署归档，起诉状及未知模板不能发起', t => {
  const { send, get, sign, fill, act, list, call } = setup(t);
  for (const { type } of catalog.filter(item => item.type !== 'complaint')) {
    const body = draft(type, type === 'receipt' ? 1 : 0);
    const sent = send(body);
    assert.equal(sent.status, 'pending');
    assert.deepEqual(sent.parties.map(p => p.role), roleNames(type));
    assert.ok(sent.parties.every(p => !p.signature));
    assert.throws(() => sign(owner, sent), stale);
    const filled = fill(sent);
    assert.equal(filled.me, 1 - sent.ownerIndex);
    assert.equal(JSON.stringify(filled.content), JSON.stringify(body.content));
    const first = type === 'loan' ? owner : peer;
    const signed = sign(first, filled);
    assert.equal(signed.status, type === 'receipt' ? 'signed' : 'pending');
    const result = type === 'receipt' ? signed : sign(first === owner ? peer : owner, signed);
    assert.equal(result.status, 'signed');
    assert.equal(result.parties.filter(p => p.signature).length, type === 'receipt' ? 1 : 2);
    assert.equal(get(peer, result.id).revision, get(owner, result.id).revision);
    assert.throws(() => act(owner,result,'revoke'), stale);
  }
  assert.equal(list(owner).length, 20);
  assert.equal(list(peer).length, 20);
  assert.equal(list(stranger).length, 0);
  assert.throws(() => call(owner, draft('complaint')), invalid);
  assert.throws(() => call(owner, { ...draft(), content:{ type:'missing' } }), invalid);
});

test('004 · 房东、租客双向发起，补填前只有摘要，先签与撤销竞态只允许一种结果', t => {
  const { send, get, sign, fill, act, list } = setup(t);
  for (const role of [0,1]) {
    const sent = send(draft('lease', role));
    const token = sent.parties[1 - role].token;
    assert.throws(() => get(owner, null, token), missing);
    assert.throws(() => get(stranger, sent.id), missing);
    const link = get(peer, null, token);
    assert.equal(link.content, null);
    assert.ok(link.parties.every(p => !p.token && !p.signature));
    assert.equal(list(peer).some(c => c.id === sent.id), false);
    const ready = fill(sent);
    assert.throws(() => get(stranger, null, token), missing);
    assert.equal(ready.firstSigner, 1 - role);
    assert.throws(() => act(peer,ready,'sign',{signature:[]}),invalid);
    assert.throws(() => sign(owner,ready), stale);
    const signed = sign(peer, ready);
    assert.throws(() => act(owner,ready,'revoke'),stale);
    assert.throws(() => act(owner,signed,'revoke'),stale);
    assert.throws(() => send({ ...draft('lease',role), previousId:signed.id }),stale);
    assert.equal(sign(peer, ready).revision, signed.revision);
    const complete = sign(owner,signed);
    assert.equal(get(peer,null,token).status, 'signed');
    assert.equal(complete.events.filter(e => e.op === 'sign').length, 2);
    assert.ok(list(peer).every(c => !c.content && !c.events && c.parties.every(p => !p.signature && !p.token)));
  }
  const ready = fill(send(draft('lease')));
  assert.equal(act(owner,ready,'revoke').status, 'revoked');
  assert.throws(() => sign(peer,ready), stale);
});

test('004 · 预览乱序、掩码变化、x/X、退回重核、旧签发晚到和同名独立稿', t => {
  const { call, get, sign, act, fill, list } = setup(t);
  const current = draft('lease');
  const old = structuredClone(current);
  old.parties[0].identity.name = '示例小雨';
  current.identityVersion = 2;
  current.content.notes = '保留虚构备注';
  current.content.values.paymentPeriod = 'year';
  const oldView = call(owner, old);
  const view = call(owner, current);
  assert.equal(view.parties[0].identity.name, '示例小宇');
  assert.throws(() => call(owner,old), changed);
  const key = { draftId:current.draftId, op:'issue' };
  assert.throws(() => call(owner,{ ...key, snapshot:oldView.snapshot }), changed);
  const identity = current.parties[0].identity;
  identity.idCard = identity.idCard.toUpperCase();
  assert.ok(call(owner,current).snapshot === view.snapshot);
  identity.phone = identity.phone.slice(0,4) + '9' + identity.phone.slice(5);
  assert.throws(() => call(owner,current), changed);
  current.identityVersion++;
  const latest = call(owner,current);
  assert.ok(latest.snapshot !== view.snapshot);
  assert.equal(latest.parties[0].identity.phone, view.parties[0].identity.phone);
  identity.idCard = identity.idCard.slice(0,8) + '1' + identity.idCard.slice(9);
  assert.throws(() => call(owner,current), changed);
  const issue = { ...key, snapshot:latest.snapshot };
  for (let i = 0; i < 2; i++) assert.equal(call(owner,{ ...issue, op:'resolve' }).unissued, true);
  assert.throws(() => call(owner,issue), changed);
  current.identityVersion++;
  const next = call(owner,current);
  assert.throws(() => call(owner,issue), changed);
  issue.snapshot = next.snapshot;
  const issued = call(owner,issue);
  assert.equal(issued.parties[0].identity.name, '示例小宇');
  assert.equal(call(owner,{ ...issue, op:'resolve' }).id, issued.id);
  assert.equal(call(owner,issue).id, issued.id);
  for (const late of [old,{ ...issue, snapshot:oldView.snapshot }]) {
    assert.throws(() => call(owner,late), e => e.code==='FLOW_CHANGED' && e.issuedId===issued.id);
  }
  const received = fill(issued);
  const revised = act(peer,received,'fill',{ identity:person(2) });
  assert.throws(() => sign(peer,received), stale);
  const complete = sign(owner,sign(peer,revised));
  assert.throws(() => call(owner,old), stale);
  assert.equal(complete.parties[1].identity.name, '示例丙');
  assert.equal(get(peer,complete.id).parties[0].identity.name, '示例小宇');
  assert.equal(complete.content.values.amount, '3500');
  assert.equal(complete.content.values.deposit, '3500');
  assert.equal(complete.content.values.paymentPeriod, 'year');
  assert.equal(complete.content.notes, current.content.notes);
  assert.ok(!JSON.stringify(complete).includes(identity.idCard));
  call(owner, { ...current, draftId:randomUUID() });
  assert.equal(list(owner).length, 1);
});

test('004 · 双向借条按发起人先签，催办、拒签、撤销和第 30 天过期均不产生结清', t => {
  const { send, get, sign, fill, act, tick } = setup(t);
  for (const role of [0,1]) {
    const sent = send(draft('loan',role));
    const reminded = act(owner,sent,'remind');
    assert.throws(() => act(owner,reminded,'remind'), stale);
    const ready = fill(reminded);
    assert.throws(() => sign(peer,ready), stale);
    const waiting = sign(owner,ready);
    assert.throws(() => act(owner,waiting,'settle',{ reason }), stale);
    assert.throws(() => act(peer,waiting,'reject',{ reason:'   ' }), invalid);
    const refused = act(peer,waiting,'reject',{ reason });
    assert.equal(get(owner,refused.id).status,'rejected');
    assert.equal(refused.events.at(-1).reason, reason);
    assert.throws(() => sign(peer,waiting), stale);
    const second = sign(owner,fill(send(draft('loan',role))));
    assert.equal(act(owner,second,'revoke').status,'revoked');
  }
  const sent = send(draft('loan'));
  const ready = sign(owner,fill(sent));
  const duration = 30 * 86400000;
  assert.equal(Date.parse(ready.expiresAt) - Date.parse(ready.createdAt),duration);
  tick(duration - 1);
  assert.equal(get(owner,ready.id).status, 'pending');
  tick(1);
  assert.throws(() => sign(peer,ready), stale);
  assert.equal(get(owner,ready.id).status, 'expired');
  assert.equal(get(peer,ready.id).events.filter(e => e.op === 'expire').length,1);
});

test('004 · 两种收据、代填更正、收款人唯一签字、领取或拒绝、解除与撤销', t => {
  const { send, sign, fill, act, get } = setup(t);
  const a = send(draft('receipt',0,true));
  const waiting = sign(owner,a);
  assert.throws(() => fill(waiting,person(2)), stale);
  const token = waiting.parties[1].token;
  const ready = act(peer,waiting,'fill',{},token);
  assert.ok(ready.actions.includes('claim'));
  assert.throws(() => sign(peer,ready), stale);
  assert.throws(() => act(owner,ready,'revoke'), stale);
  assert.throws(() => send({ ...draft('receipt',0), previousId:ready.id }), stale);
  const claimed = act(peer,ready,'claim');
  assert.equal(claimed.status,'signed');
  assert.equal(claimed.parties[1].signature,null);
  const end = act(owner,claimed,'terminate',{reason});
  assert.equal(act(peer,end,'approve').status,'terminated');
  assert.equal(get(owner,a.id).events.filter(e => e.op === 'sign').length,1);

  const self = send(draft('receipt',0));
  assert.throws(() => sign(owner,self), stale);
  const refusal = act(peer,sign(owner,fill(self)),'reject',{ reason });
  assert.equal(refusal.status,'rejected');
  assert.throws(() => act(peer,refusal,'claim'), stale);
  const request = send(draft('receipt',1,true));
  const corrected = fill(request,person(2));
  assert.throws(() => sign(owner,corrected), stale);
  const payer = get(owner,request.id);
  for (const op of ['reject','revoke','claim']) {
    assert.ok(!payer.actions.includes(op));
    assert.throws(() => act(owner,payer,op,op === 'reject' ? { reason } : {}), stale);
  }
  assert.ok(corrected.actions.includes('sign') && corrected.actions.includes('reject'));
  const received = sign(peer,corrected);
  assert.equal(received.status,'signed');
  assert.equal(received.parties[0].identity.name,'示例丙');
  assert.equal(received.parties[1].signature,null);
  const idle = send(draft('receipt',1));
  assert.equal(act(owner,idle,'revoke').status,'revoked');
  assert.throws(() => fill(idle), missing);
  const pending = send(draft('receipt',1));
  const rejected = act(peer,pending,'reject',{reason},pending.parties[0].token);
  assert.equal(rejected.content, null);
  assert.equal(rejected.status,'rejected');
  const supplemented = fill(send(draft('receipt',0)));
  const payee = get(owner,supplemented.id);
  assert.ok(payee.actions.includes('sign') && payee.actions.includes('reject'));
  assert.equal(act(owner,payee,'reject',{ reason }).status,'rejected');
});

test('004 · 签后结清、解除互斥，双方申请、取消、拒绝、确认及两次重启均保留原件', t => {
  const { send, sign, fill, act, get, restart, tick } = setup(t,true);
  const signed = sign(peer,sign(owner,fill(send(draft('loan',1)))));
  const snapshot = digestSigned(signed);
  assert.throws(() => act(owner,signed,'repay'), stale);
  const reminded = act(peer,signed,'repay');
  assert.equal(reminded.status,'signed');
  const request = act(owner,reminded,'terminate',{reason});
  assert.throws(() => act(owner,request,'approve'), stale);
  assert.throws(() => act(peer,reminded,'settle',{reason}), stale);
  const cancelled = act(owner,request,'cancel');
  assert.equal(cancelled.status,'signed');
  assert.throws(() => act(peer,request,'approve'), stale);
  const refusal = act(owner,act(peer,cancelled,'settle',{reason}),'decline',{reason});
  assert.equal(refusal.status,'signed');
  const both = act(owner,refusal,'settle',{reason});
  restart();
  assert.equal(get(peer,both.id).proposal.reason, reason);
  const confirmed = act(peer,both,'approve');
  assert.equal(confirmed.status,'settled');
  assert.equal(act(peer,both,'approve').revision, confirmed.revision);
  tick(31 * 86400000);
  restart();
  for (const actor of [owner,peer]) {
    const final = get(actor,signed.id);
    assert.equal(final.status,'settled');
    assert.ok(snapshot === digestSigned(final));
    assert.equal(final.events.filter(e => e.op === 'approve').length,1);
    assert.equal(final.actions.length,0);
  }
  function digestSigned(c) { return JSON.stringify([c.content,c.parties]); }
});

test('004 · 修订另发版本，旧版资料和签名保留，并发修订不能占用同一版本', t => {
  const { send, sign, fill, act, get, call, list } = setup(t);
  const first = sign(owner,sign(peer,fill(send(draft()))));
  const revised = { ...draft(), previousId:first.id };
  revised.content.values.amount = '4200';
  const concurrent = call(owner,{ ...revised, draftId:randomUUID() });
  const second = send(revised);
  assert.throws(() => call(owner,{ op:'issue', draftId:concurrent.draftId, snapshot:concurrent.snapshot }), stale);
  assert.equal(second.number,first.number);
  assert.equal(second.version,2);
  assert.ok(second.parties.every(p => !p.signature));
  assert.equal(second.content.values.amount, '4200');
  assert.equal(get(owner,first.id).content.values.amount,'3500');
  assert.equal(get(peer,first.id).status,'signed');
  assert.throws(() => act(peer,second,'sign',{ signature:ink }),missing);
  assert.throws(() => call(stranger,{ ...draft(), previousId:second.id }),missing);
  const thirdVersion = send({ ...draft(), previousId:second.id });
  assert.equal(get(owner,second.id).status,'revoked');
  assert.throws(() => fill(second), missing);
  assert.equal(thirdVersion.version,3);
  assert.equal(list(peer).length,1);
});

test('004 · 三人图片逐人补填，签名区角色不串位，两次同一会话不能代表不同签署人', t => {
  const { send, get, act, sign, list, tick } = setup(t);
  const raw = jpeg.encode({ data:Buffer.alloc(400,227),width:10,height:10 }).data.toString('base64');
  const content = {
    type:'photos', title:'虚构色板', count:3, accepted:true,
    sources:[{ name:'sample.jpg', data:'data:image/jpeg;base64,' + raw }],
    pages:[{ width:10, height:10, data:raw }],
  };
  content.zones = [0,1,2].map(i => defaultZone(content,i));
  const body = { ...draft(), content, expiresAt:'2027-01-02T00:00:00Z' };
  assert.throws(() => send(body),invalid);
  body.parties.push({ role:'共同签署人', identity:null });
  const sent = send(body);
  const [a,b] = sent.parties.slice(1).map(p => p.token);
  const one = act(peer,sent,'fill',{ identity:person(1) },a);
  assert.throws(() => sign(owner,one),stale);
  assert.throws(() => get(peer,null,b), missing);
  const two = act(third,one,'fill',{ identity:person(2) },b);
  const ownerSigned = sign(owner,two);
  const peerSigned = sign(peer,ownerSigned);
  assert.equal(peerSigned.status,'pending');
  assert.throws(() => sign(third,ownerSigned), stale);
  const done = sign(third,get(third,null,b));
  assert.equal(done.status,'signed');
  assert.equal(done.parties[2].role,'共同签署人');
  assert.deepEqual(done.content.zones,content.zones);
  assert.throws(() => act(peer,done,'terminate',{ reason }), stale);
  for (const who of [owner,peer,third]) assert.equal(list(who).length,1);
  const timed = send({ ...body, draftId:randomUUID() });
  tick(86400000);
  assert.equal(get(owner,timed.id).status,'expired');
  assert.equal(get(peer,sent.id).status,'signed');
});

test('004 · HTTP 并发发起、二维码解码与第二会话、双击签字、互斥操作和网络回查', async t => {
  const app = createApp({ dbPath:':memory:',lanHost:'',faceMode:'off',aiMode:'off' });
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  async function post(actor,body,token,path='flow') {
    const headers = { 'Content-Type':'application/json','X-Actor':actor };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(origin + '/api/' + path,{ method:'POST',headers,body:JSON.stringify(body) });
    return { status:res.status, data:await res.json() };
  }
  const { draftId,snapshot } = (await post(owner,draft())).data;
  const issue = { op:'issue',draftId,snapshot };
  const [first,second] = await Promise.all([post(owner,issue),post(owner,issue)]);
  assert.equal(first.status,200);
  const { id,revision } = first.data;
  assert.equal(second.data.id,id);
  assert.equal((await post(owner,{ op:'resolve',draftId,snapshot })).data.id,id);
  const { image,url,lan } = (await post(owner,{ id,index:1 },null,'invite-qr')).data;
  const png = PNG.sync.read(Buffer.from(image.split(',')[1],'base64'));
  const decoded = jsQR(new Uint8ClampedArray(png.data),png.width,png.height);
  assert.ok(decoded?.data === url && url.startsWith(origin + '/#join/'));
  assert.equal(lan,false);
  const token = new URL(decoded.data).hash.slice('#join/'.length);
  assert.equal((await post(peer,{ op:'get' },token)).data.id,id);
  const ready = await post(peer,{ op:'fill',id,revision,identity:person(1) },token);
  assert.equal(ready.status,200);
  assert.equal((await post(peer,{ id,index:1 },null,'invite-qr')).status,404);
  const sign = { op:'sign',id,revision:ready.data.revision,signature:ink };
  const signed = await Promise.all([post(peer,sign,token),post(peer,sign,token)]);
  assert.ok(signed.every(r => r.status === 200 && r.data.revision === sign.revision + 1));
  const done = await post(owner,{ ...sign,revision:signed[0].data.revision });
  assert.equal(done.data.status,'signed');
  assert.equal(done.data.events.filter(e => e.op === 'sign').length,2);
  assert.equal((await post(owner,{ id,index:1 },null,'invite-qr')).status,404);
  const request = { op:'terminate',id,revision:done.data.revision,reason };
  const actions = await Promise.all([post(owner,request),post(peer,request)]);
  assert.deepEqual(actions.map(a => a.status).sort(),[200,409]);
  for (const actor of [owner,peer]) {
    const contracts = (await post(actor,{ op:'list' })).data.contracts;
    assert.equal(contracts.length,1);
    assert.equal(contracts[0].status,'terminating');
    assert.equal(contracts[0].revision,request.revision + 1);
  }
});
