// 在含有发单基线的 Git 工作区单独运行。既不切换分支，也不打开试玩数据库。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { newToken, openStore } from '../server/contracts.js';
import { faceProvider } from '../server/face.js';
import { blank, example } from '../public/templates.js';

const baseline = 'ad3b052185f8c8a4c3204af0d55c3095128f8b14';
const root = realpathSync(join(import.meta.dirname, '..'));
const git = (...args) => execFileSync('git', args, { cwd:root, windowsHide:true, stdio:['ignore','pipe','pipe'] });
try {
  assert.equal(realpathSync(git('rev-parse', '--show-toplevel').toString().trim()), root);
  git('cat-file', '-e', baseline + '^{commit}');
} catch {
  throw new Error('请在含有基线 ' + baseline + ' 的本项目 Git 工作区运行。');
}

const tmp = join(root, 'tmp');
mkdirSync(tmp, { recursive:true });
assert.equal(realpathSync(tmp), tmp, '请使用项目内的独立 tmp 目录。');
const dir = mkdtempSync(join(tmp, 'verify-upgrade-'));
try {
  for (const file of ['package.json', 'public/ai-input.js', 'server/contracts.js',
    'server/extras.js', 'server/face.js', 'server/validation.js']) {
    const dest = join(dir,file);
    mkdirSync(dirname(dest), { recursive:true });
    writeFileSync(dest, git('cat-file','blob',baseline + ':' + file));
  }
  const old = await import(pathToFileURL(join(dir,'server/contracts.js')));
  const face = await import(pathToFileURL(join(dir,'server/face.js')));
  verify(join(dir,'demo.sqlite'), old.openStore, face.faceProvider);
} finally {
  // 只清理本次 mkdtemp 创建的目录，保留其他试玩与测试结果。
  assert.equal(dirname(dir), tmp);
  assert.equal(realpathSync(dir), dir);
  rmSync(dir, { recursive:true, maxRetries:3 });
}

function verify(dbPath, oldStore, oldFace) {
  const a = newToken(), b = newToken(), other = newToken();
  const identity = { name:'示例旧甲', phone:'1' + '0'.repeat(10), idCard:'0'.repeat(17) + 'x' };
  const submission = { identity:{ name:'示例旧乙', phone:'1' + '0'.repeat(9) + '1', idCard:'0'.repeat(17) + '2' },
    signature:[[[1,0.9],[0.6,0.4]]] };
  const signature = [[[0,0.2],[0.8,0.9]]];
  const image = new PNG({ width:3, height:3 });
  image.data.fill(160);
  const content = { type:'general', title:'示例旧协议', amount:'1200.99', startDate:'2027-01-01', endDate:'2027-12-31',
    notes:'历史备注', terms:'旧正文\n演示条款', images:['data:image/png;base64,' + PNG.sync.write(image).toString('base64')] };
  const lease = { ...content, type:'lease', title:'示例旧租约', address:'虚构旧址', amount:'3500', period:'month', deposit:'3500' };
  let clock = Date.now();
  function run(check, factory = openStore, provider = faceProvider) {
    const store = factory({ dbPath, now:() => clock, linkTtlSeconds:900, provider:provider('mock') });
    try { return check(store); }
    finally { store.close(); }
  }
  function issue(store, doc, { previousId, requireFace = false, type } = {}) {
    const key = { draftId:randomUUID(), identityVersion:1 };
    store.draft(a, { ...key, previousId, requireFace, identity, ...(type && { type }) });
    if (requireFace) store.verifyA(a, { ...key, outcome:'pass' });
    const { previewId } = store.preview(a, { ...key, content:doc });
    return store.issue(a, { ...key, signature, previewId });
  }
  function sign(store, { token, requireFace }) {
    const prepared = store.prepare(token,b,submission);
    if (requireFace) prepared.outcome = 'pass';
    assert.equal(store.finish(token,b,prepared).status, 'signed');
  }
  const { expired, general, v1, v2, pending } = run(store => {
    const expired = issue(store,content);
    clock += 901000;
    const general = issue(store,content);
    sign(store,general);
    const v1 = issue(store,lease,{ requireFace:true });
    sign(store,v1);
    const v2 = issue(store,{ ...lease, period:'year', amount:'39000' },{ previousId:v1.id, requireFace:true });
    const pending = issue(store,content);
    return { expired, general, v1, v2, pending };
  }, oldStore, oldFace);

  function snapshot(store) {
    const actors = [a,b,other];
    const all = actors.map(actor => store.list(actor));
    assert.deepEqual(all.map(items => items.length), [5,2,0]);
    const details = all.map((items,i) => items.map(({ id }) => store.detail(actors[i],null,id)));
    const invitations = [general,v1,v2,pending].map(({ token }) => store.read(token));
    assert.throws(() => store.read(expired.token), { code:'LINK_EXPIRED' });
    const db = new DatabaseSync(dbPath, { readOnly:true });
    try {
      const rows = ['hq_versions','hq_documents','hq_completed','hq_prepared'].map(table =>
        db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all().map(({ template, owner_role, ...old }) => old));
      return { all, details, invitations, rows };
    } finally { db.close(); }
  }
  const before = run(snapshot,oldStore,oldFace);
  for (let i = 1; i <= 2; i++) {
    assert.ok(isDeepStrictEqual(before,run(snapshot)), '历史库升级后内容、身份或状态不一致。');
    console.log('第 ' + i + ' 次启动核对通过。甲方 5 份、乙方 2 份、其他身份 0 份，4 份有效邀请及 1 份过期邀请，四张原表旧列一致。');
  }
  const v3 = run(store => {
    sign(store,v2);
    const data = blank('lease');
    return issue(store,Object.assign(data,example(data)),{ previousId:v2.id, type:'lease' });
  });
  run(store => {
    for (const actor of [a,b]) {
      assert.ok(isDeepStrictEqual(store.detail(actor,null,v1.id).content,lease));
      const signed = store.detail(actor,null,v2.id);
      assert.equal(signed.status,'signed');
      assert.ok(isDeepStrictEqual(signed.content,v2.content));
    }
    const revised = store.detail(a,null,v3.id);
    assert.ok(revised.number === v1.number && revised.version === 3 && revised.content.articles.length === 15);
    assert.ok(isDeepStrictEqual(store.read(pending.token).content,content));
  });
  console.log('旧版 V2 邀请完成签署，修订生成十五条 V3，重启后 V1、V2、V3 及旧通用邀请一致。');
}
