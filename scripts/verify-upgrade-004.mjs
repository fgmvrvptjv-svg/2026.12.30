// 只抽取两个固定版本的必要模块，在独立目录各造一份虚构库。全程不切换分支。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { createApp } from '../server.js';
import { newToken } from '../server/contracts.js';
import { newDocument } from '../public/catalog.js';

const root = realpathSync(join(import.meta.dirname, '..'));
const git = (...args) => execFileSync('git',args,{ cwd:root, windowsHide:true, stdio:['ignore','pipe','pipe'] });
const base = 'ad3b052185f8c8a4c3204af0d55c3095128f8b14';
const prior = '991d5118aeebb8f0aadb5fdc60baea073b1faa27';
try {
  assert.equal(realpathSync(git('rev-parse','--show-toplevel').toString().trim()), root);
  assert.equal(git('rev-parse',prior + '^').toString().trim(),base);
  git('cat-file','-e',base + '^{commit}');
} catch {
  throw new Error('请在包含 test 与 PR #7 两个固定提交的本项目 Git 检出中运行。');
}
const tmp = join(root,'tmp');
mkdirSync(tmp,{ recursive:true });
assert.equal(realpathSync(tmp),tmp,'请使用项目内的独立 tmp 目录。');

for (const sha of [base,prior]) {
  const dir = mkdtempSync(join(tmp,'upgrade-004-'));
  const files = ['package.json','server/contracts.js','server/face.js','server/extras.js',
    'server/validation.js','public/ai-input.js'];
  if (sha === prior) files.push('public/templates.js');
  try {
    for (const file of files) {
      const target = join(dir,file);
      mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,git('cat-file','blob',sha + ':' + file));
    }
    const load = file => import(pathToFileURL(join(dir,file)));
    const { openStore } = await load('server/contracts.js');
    const { faceProvider } = await load('server/face.js');
    console.log('生成隔离基线库', sha);
    await verify(join(dir,'fiction.sqlite'),openStore,faceProvider,
      sha === prior ? await load('public/templates.js') : null);
  } finally {
    assert.equal(dirname(dir),tmp);
    assert.equal(realpathSync(dir),dir);
    for (const file of [...files,'fiction.sqlite','fiction.sqlite-journal']) {
      const path = join(dir,file);
      if (existsSync(path)) unlinkSync(path);
    }
    for (const sub of ['server','public','']) {
      const path = join(dir,sub);
      if (existsSync(path)) rmdirSync(path);
    }
  }
}

function readOldColumns(path, withTemplates) {
  const db = new DatabaseSync(path,{ readOnly:true });
  const tables = ['hq_versions','hq_documents','hq_prepared','hq_completed'];
  if (withTemplates) tables.push('hq_complaints');
  try {
    return tables.map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()
      .map(row => {
        if (!withTemplates && table === 'hq_versions') {
          delete row.template;
          delete row.owner_role;
        }
        return row;
      }));
  } finally { db.close(); }
}

async function verify(dbPath,oldStore,oldFace,templates) {
  const a = newToken(), b = newToken(), outsider = newToken();
  const sender = { name:'示例小宇', phone:'1' + '0'.repeat(10), idCard:'0'.repeat(17) + 'x' };
  const other = { name:'示例乙', phone:'1' + '0'.repeat(9) + '1', idCard:'0'.repeat(17) + '2' };
  const ink = [[[0,0.2],[0.7,0.8]]];
  const submission = { identity:other, signature:[[[1,0.9],[0.5,0.1]]] };
  const image = new PNG({ width:4,height:4 });
  image.data.fill(127);
  const images = ['data:image/png;base64,' + PNG.sync.write(image).toString('base64')];
  let clock = Date.parse('2027-01-01T01:01:00Z');
  const now = () => clock;
  const linkTtlSeconds = 900;
  const options = { dbPath, now, linkTtlSeconds };
  const old = oldStore({ ...options, provider:oldFace('mock') });
  function sample(type, overrides = {}) {
    const doc = templates ? templates.blank(type) : {
      type, amount:'6800', startDate:'2027-01-01',endDate:'2027-12-31',title:'示例协议',terms:'保留旧条文',
      ...(type === 'lease' && { title:'虚构租约',address:'虚构地址',period:'month',amount:'3500',deposit:'3500' }),
    };
    return { ...doc, ...(templates && templates.example(doc)), images, notes:'虚构历史备注', ...overrides };
  }
  function issue(type, { previousId, requireFace = false, hold, overrides } = {}) {
    const key = { draftId:randomUUID(), identityVersion:2 };
    const identity = type === 'receipt' ? { ...sender, idType:'居民身份证' } : sender;
    const body = { ...key, identity, previousId, requireFace, ...(templates && { type }) };
    old.draft(a,body);
    if (requireFace) old.verifyA(a,{ ...key,outcome:'pass' });
    const content = sample(type,overrides);
    const { previewId } = old.preview(a,{ ...key,content });
    const request = { ...key,previewId,signature:ink };
    return hold ? { request,body,content } : old.issue(a,request);
  }
  let expired, signed, waiting, prepared, general, hold, receipt, complaint, archived;
  try {
    expired = issue('general');
    clock += 901000;
    const first = issue('lease');
    old.finish(first.token,b, old.prepare(first.token,b,submission));
    signed = old.detail(a,null,first.id);
    waiting = issue('lease',{ previousId:first.id,requireFace:true,
      overrides:{ amount:'39000',period:'year' } });
    prepared = old.prepare(waiting.token,b,submission);
    general = issue('general');
    hold = issue('general',{ hold:true });
    if (templates) {
      receipt = issue('receipt',{ overrides:{ payerPhone:other.phone,payerIdCard:other.idCard } });
      complaint = old.saveComplaint(a,{ draftId:randomUUID(),revision:0,content:sample('complaint') });
    }
    archived = old.list(a).map(({ id }) => old.detail(a,null,id));
  } finally { old.close(); }

  const initial = readOldColumns(dbPath,templates);
  // faceMode 反映当前服务配置。邀请链接由每次启动的 HTTP 端口生成。
  function stable({ faceMode, url, lan, token, ...record }) { return record; }
  const same = (actual,expected,label) =>
    assert.ok(isDeepStrictEqual(actual,expected), label + ' 与基线不符。');

  async function serve(faceMode, verifySession) {
    const app = createApp({ ...options, aiMode:'off', faceMode, lanHost:'' });
    app.listen(0,'127.0.0.1');
    await once(app,'listening');
    const baseURL = 'http://127.0.0.1:' + app.address().port + '/api/';
    async function call(actor,path,body,token,status = 200) {
      const headers = { 'X-Actor':actor, 'Content-Type':'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const response = await fetch(baseURL + path,{ method:body ? 'POST' : 'GET', headers,
        body:body ? JSON.stringify(body) : undefined });
      const data = await response.json();
      assert.equal(response.status,status,'接口 ' + path.split('/')[0] + ' ' + (data.code || ''));
      return data;
    }
    try { await verifySession(call); }
    finally { await new Promise(resolve => app.close(resolve)); }
  }

  for (let i = 1; i <= 2; i++) {
    await serve('off',async call => {
      assert.equal((await call(a,'contracts')).contracts.length, templates ? 6 : 4);
      assert.equal((await call(b,'contracts')).contracts.length,1);
      assert.equal((await call(outsider,'contracts')).contracts.length,0);
      for (const record of archived) {
        const after = await call(a,'contracts/' + record.id);
        same(stable(after),stable(record),'升级后的原件和笔迹');
      }
      const forbidden = await call(b,'sign/finish',prepared,waiting.token,503);
      assert.equal(forbidden.code,'FACE_UNAVAILABLE');
      assert.equal((await call(b,'sign',null,waiting.token)).status,'pending');
      assert.equal((await call(b,'sign',null,expired.token,410)).code,'LINK_EXPIRED');
      const draft = await call(a,'draft',hold.body);
      assert.ok(draft.previewId === hold.request.previewId, '原草稿预览无效');
      assert.equal((await call(a,'flow',{ op:'list' })).contracts.length,0);
      if (receipt) await call(b,'contracts/' + receipt.id,null,null,404);
      if (complaint) await call(b,'contracts/' + complaint.id,null,null,404);
    });
    same(readOldColumns(dbPath,templates),initial,'历史表及原始列');
    console.log('连续启动 ' + i + ' 通过，' + initial.length + ' 张表原列、笔迹、附件及角色一致，旧邀请未降级。');
  }

  let fresh;
  await serve('mock',async call => {
    // 仅该次隔离启动启用本地核验替身。旧版的已签甲方无须重签。
    const v2 = await call(b,'sign/finish',{ ...prepared,outcome:'pass' },waiting.token);
    assert.equal(v2.status,'signed');
    assert.equal(v2.version,2);
    same(v2.partyA,waiting.partyA,'旧版甲方资料');
    same(v2.content,waiting.content,'旧版租约');
    const preparedB = await call(b,'sign/prepare',submission,general.token);
    assert.equal((await call(b,'sign/finish',preparedB,general.token)).status,'signed');
    const restored = await call(a,'issue',hold.request);
    same(restored.content,hold.content,'未签发草稿正文');
    if (complaint) {
      complaint = await call(a,'complaint',{ draftId:complaint.draftId,revision:complaint.revision,
        content:{ ...complaint.content,notes:'重开后核对的虚构备注' } });
      assert.equal(complaint.revision,2);
    }
    const draftId = randomUUID();
    const view = await call(a,'flow',{ op:'prepare', draftId,identityVersion:1,ownerIndex:1,
      parties:[{ identity:null },{ identity:sender }],content:{ ...newDocument('lease',true), images } });
    const issued = await call(a,'flow',{ op:'issue',draftId,snapshot:view.snapshot });
    const id = issued.id;
    const ready = await call(b,'flow',{ op:'fill', id, revision:issued.revision,identity:other },issued.parties[0].token);
    const peerSigned = await call(b,'flow',{ op:'sign', id,revision:ready.revision,signature:submission.signature });
    fresh = await call(a,'flow',{ op:'sign', id,revision:peerSigned.revision,signature:ink });
    assert.equal(fresh.status,'signed');
  });
  await serve('off',async call => {
    for (const actor of [a,b]) {
      const oldV1 = await call(actor,'contracts/' + signed.id);
      same(oldV1.content,signed.content,'双签历史正文');
      same(oldV1.partyA,signed.partyA,'历史发起人资料');
      same(oldV1.partyB,signed.partyB,'历史接收人资料');
      const v2 = await call(actor,'contracts/' + waiting.id);
      assert.equal(v2.status,'signed');
      same(v2.content,waiting.content,'旧邀请续签原文');
      same(v2.partyB.signature,submission.signature,'续签笔迹');
      const { contracts } = await call(actor,'flow',{ op:'list' });
      assert.equal(contracts.length,1);
      assert.equal(contracts[0].id,fresh.id);
      const result = await call(actor,'flow',{ op:'get',id:fresh.id });
      same(result.content,fresh.content,'新约原文');
      same(result.parties,fresh.parties,'新约角色资料和笔迹');
    }
    if (receipt) {
      const original = await call(a,'contracts/' + receipt.id);
      same(stable(original),stable(receipt),'旧收据');
      assert.ok(!original.url && !original.partyB && original.status === 'issued');
      await call(b,'contracts/' + receipt.id,null,null,404);
      same(await call(a,'contracts/' + complaint.id),complaint,'旧起诉状重开后保存');
    }
    assert.equal((await call(outsider,'flow',{ op:'list' })).contracts.length,0);
    assert.equal((await call(outsider,'contracts')).contracts.length,0);
  });
  console.log('旧版 V2、通用邀请续签，保留原草稿，租客发起新版双签，重启复核通过。');
  if (templates) console.log('旧收据无新增领取任务，起诉状草稿重开、编辑及再次保存通过。');
}
