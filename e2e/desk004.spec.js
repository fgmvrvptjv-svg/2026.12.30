import { PNG } from 'pngjs';
import { test, expect, fits, ink, write } from './fixtures.js';
import { action, confirmIssue, fill, invitation, issue, record, refresh, sign, submit } from './desk004-helpers.js';

test.use({ options:{ legacyHome:false, faceMode:'off' } });

const oldName = '示例小雨', finalName = '示例小宇';
const peerName = '示例青禾';
const notes = '仅供演示，请核对虚构家具清单。';
const terms = '双方约定退房时共同核对房屋和家具。';
const photo = PNG.sync.write(new PNG({ width:12, height:12, fill:true }));
const status = (page,text) => expect(page.locator('.status').first()).toContainText(text);
const op = (page,key) => page.locator('[data-op="' + key + '"]');
const name = (page,index) => page.locator('[data-person="' + index + '"] [data-k="name"]');

async function start(page,type,role = 0,provide = false) {
  await page.locator('.common a.' + type).click();
  await expect(page.locator('#original [data-type="' + type + '"]')).toBeVisible();
  await page.locator('#begin').click();
  if (type === 'loan' || type === 'receipt') await page.locator('dialog[open] .solid').click();
  if (role === 1) await page.locator('[data-role="1"]').click();
  const tab = page.locator('[data-role="' + role + '"]');
  await expect(tab).toHaveAttribute('aria-pressed','true');
  await page.locator('#samplePeople').click();
  if (provide) {
    await page.locator('[data-fill="' + (1-role) + '"][data-mode="1"]').click();
    await page.locator('.other .use-sample').click();
  }
  await page.locator('#demo').click();
  await fits(page);
}

async function reopen(page,app,id,state,signatures = 2) {
  const folder = app.url + '/#folder/all';
  if (page.url() === folder) await page.reload();
  else await page.goto(folder);
  const row = page.locator('a.record[href="#view/' + id + '"]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(state);
  await row.click();
  await status(page,state);
  const canvases = page.locator('#original .cat-signatures canvas');
  await expect(canvases).toHaveCount(signatures);
  for (let i = 0; i < signatures; ++i) await ink(canvases.nth(i));
  await fits(page);
}

async function leaseSteps(page) {
  await page.locator('#next').click();
  const amount = page.locator('#doc-amount');
  await expect(amount).toHaveValue('3500');
  for (const [period,value] of [['quarter','10200'],['year','39000'],['month','3500']]) {
    await page.locator('#doc-period').selectOption(period);
    await expect(amount).toHaveValue('');
    await amount.fill(value);
    await expect(page.locator('#doc-deposit')).toHaveValue('3500');
  }
  await page.locator('#doc-paymentPeriod').selectOption('year');
  await expect(amount).toHaveValue('3500');
  await fits(page);
  await page.locator('#next').click();
  await page.locator('#doc-terms').fill(terms);
  await page.locator('#notes').fill(notes);
  await page.locator('#imageFiles').setInputFiles({ name:'示例色块.png',mimeType:'image/png',buffer:photo });
  await expect(page.locator('.extra-image img')).toBeVisible();
  await page.locator('#next').click();
  await expect(page.locator('[data-key="paymentPeriod"]')).toContainText('按年支付');
  await fits(page);
}

async function leasePaper(page,index,ready) {
  const paper = page.locator('#original .catalog-paper');
  await expect(paper.locator('section')).toHaveCount(15);
  const myself = paper.locator('.cat-person').nth(index);
  await expect(myself).toContainText(finalName);
  await expect(myself).not.toContainText(oldName);
  await expect(myself).toContainText('100****000' + (index+1));
  await expect(myself).toContainText('000' + '*'.repeat(11) + '00' + (index+1) + 'X');
  if (ready) await expect(paper.locator('.cat-person').nth(1-index)).toContainText(peerName);
  for (const text of ['每月租金','按年支付','押金为人民币 3,500 元',notes,terms]) {
    await expect(paper).toContainText(text);
  }
  const src = await paper.locator('.extra-view img').getAttribute('src');
  expect(src.endsWith(photo.toString('base64'))).toBe(true);
  await fits(page);
}

// 由页面第一次准备预览开始制造乱序。两种顺序都按正常界面重新核对并发起。
async function holdOldPreview(page,lateRequest) {
  const held = Promise.withResolvers(), release = Promise.withResolvers(), result = Promise.withResolvers();
  let taken = false;
  await page.route('**/api/flow',async route => {
    if (route.request().postDataJSON().op !== 'prepare' || taken) return route.continue();
    taken = true;
    const original = lateRequest ? null : await route.fetch();
    held.resolve();
    await release.promise;
    const response = original || await route.fetch();
    await route.fulfill({ response });
    result.resolve(response.status());
  });
  await page.locator('#preview').click();
  await held.promise;
  return async () => {
    release.resolve();
    expect(await result.promise).toBe(lateRequest ? 409 : 200);
  };
}

// 将同一份资料的补填及签字分别停在网络途中，核实旧表单在回执前无法再编辑。
async function whileSubmitting(page,op,trigger,control) {
  const held = Promise.withResolvers(), release = Promise.withResolvers();
  const intercept = async route => {
    if (route.request().postDataJSON().op !== op) return route.continue();
    held.resolve();
    await release.promise;
    await route.continue();
  };
  await page.route('**/api/flow',intercept);
  const request = trigger();
  try {
    await Promise.race([held.promise,request]);
    await expect(page.locator('#detail')).toHaveJSProperty('inert',true);
    const focused = await page.locator(control).evaluate(el => {
      el.focus();
      return document.activeElement === el;
    });
    expect(focused).toBe(false);
  } finally {
    release.resolve();
    // 先等已接管的请求完整结束。提早卸载会与 Playwright 的自动放行竞争。
    try { await request; }
    finally { await page.unroute('**/api/flow',intercept); }
  }
  await expect(page.locator('#detail')).toHaveJSProperty('inert',false);
}

for (const mobile of [false,true]) {
  const role = mobile ? 1 : 0;
  test.describe(mobile ? '个人版手机' : '个人版电脑', () => {
    test.use({ mobile });

    test((mobile ? '租客发起旧回执迟到' : '房东发起旧请求迟到') +
      ' · 三步十五条、月价年付、资料六处一致、对方先签与重启', async ({ owner,signer,app }) => {
      await start(owner,'lease',role,mobile);
      await name(owner,role).fill(oldName);
      if (mobile) await name(owner,0).fill('示例待更正');
      await leaseSteps(owner);
      const release = await holdOldPreview(owner,!mobile);
      await owner.locator('.summary-row').first().click();
      await name(owner,role).fill(finalName);
      await expect(name(owner,role)).toHaveValue(finalName);
      await owner.locator('#next').click();
      await expect(owner.locator('#doc-paymentPeriod')).toHaveValue('year');
      await owner.locator('#next').click();
      await expect(owner.locator('#doc-terms')).toHaveValue(terms);
      await expect(owner.locator('#notes')).toHaveValue(notes);
      await owner.locator('#next').click();
      await submit(owner,'prepare',owner.locator('#preview'));
      if (mobile) await release();
      await leasePaper(owner,role,false);
      const id = await confirmIssue(owner);
      const sent = await record(owner,id);
      expect(sent.ownerIndex).toBe(role);
      expect(sent.firstSigner).toBe(1-role);
      expect(sent.parties[role].identity.name).toBe(finalName);
      expect(sent.parties.every(p => !p.signature)).toBe(true);
      await expect(owner.locator('#write')).toHaveCount(0);
      await signer.goto(await invitation(owner,1-role));
      await expect(signer.locator('#confirmFill')).toBeVisible();
      await expect(signer.locator('#original .catalog-paper')).toHaveCount(0);
      if (mobile) await signer.locator('#changeFill').click();
      await signer.locator('.use-sample').click();
      await name(signer,1-role).fill(peerName);
      await submit(signer,'fill',signer.locator('#confirmFill'));
      await leasePaper(signer,role,true);
      const first = await sign(signer,{ rotate:mobile,check:true });
      if (!mobile) await release();
      expect(first.status).toBe('pending');
      expect(first.next).toEqual([role]);
      expect(first.parties[role].signature == null).toBe(true);
      await refresh(owner);
      await leasePaper(owner,role,true);
      const last = await sign(owner);
      expect(last.events.filter(e => e.op === 'sign').map(e => e.by)).toEqual([1-role,role]);
      await refresh(signer);
      for (const page of [owner,signer]) {
        await status(page,'已签署');
        await leasePaper(page,role,true);
      }
      await app.restart();
      for (const page of [owner,signer]) {
        await reopen(page,app,id,'已签署');
        await leasePaper(page,role,true);
        const archived = await record(page,id);
        expect(archived.status).toBe('signed');
        expect(archived.parties[role].identity.name).toBe(finalName);
        expect(archived.parties[1-role].identity.name).toBe(peerName);
      }
    });

    test((role ? '借给我' : '我出借') + ' · 本人先签、还款提醒、取消和拒绝申请、共同结清', async ({ owner,signer,app }) => {
      await start(owner,'loan',role,!!role);
      await expect(owner.locator('#doc-rate')).toHaveValue('0');
      await expect(owner.locator('[data-cash]')).toContainText('壹万元叁角伍分');
      await owner.locator('#next').click();
      const id = await issue(owner);
      const doc = await fill(signer,await invitation(owner,1-role),{ prefilled:!!role });
      expect(doc.next).toEqual([role]);
      await expect(signer.locator('#original .cat-loan')).toContainText(/借款人\s*示例小舟.*向出借人\s*示例小宇/);
      await expect(signer.locator('#original .cat-loan')).toContainText('壹万元叁角伍分');
      await refresh(owner);
      const waiting = await sign(owner);
      expect(waiting.firstSigner).toBe(role);
      expect(waiting.status).toBe('pending');
      await expect(op(owner,'settle')).toHaveCount(0);
      await refresh(signer);
      expect((await sign(signer)).status).toBe('signed');
      await refresh(owner);
      const lender = role ? signer : owner, borrower = role ? owner : signer;
      expect((await action(lender,'repay')).status).toBe('signed');
      await refresh(borrower);
      const proposal = await action(borrower,'terminate','虚构条款拟变更');
      expect(proposal.proposal.by).toBe(1);
      expect((await action(borrower,'cancel')).status).toBe('signed');
      await refresh(lender);
      await action(lender,'settle','示例对账');
      await refresh(borrower);
      expect((await action(borrower,'decline','示例款项待核对')).status).toBe('signed');
      await action(borrower,'settle','示例双方再次核对');
      await status(borrower,'待对方确认结清');
      await refresh(lender);
      await status(lender,'待我确认结清');
      const confirmed = await action(lender,'approve');
      expect(confirmed.status).toBe('settled');
      expect(confirmed.events.filter(e => e.op === 'approve').length).toBe(1);
      await app.restart();
      for (const page of [owner,signer]) await reopen(page,app,id,'已结清');
    });

    test((role ? '付款人申请' : '收款人开具') + ' · 收据只有收款人签字、双方查档与协商解除', async ({ owner,signer,app }) => {
      await start(owner,'receipt',role,!role);
      await expect(owner.locator('[data-cash]')).toContainText('壹万元叁角伍分');
      await owner.locator('#next').click();
      const id = await issue(owner);
      if (!role) {
        expect((await sign(owner)).status).toBe('pending');
        await status(owner,'待付款人领取');
      } else await expect(owner.locator('#write')).toHaveCount(0);
      const receipt = await fill(signer,await invitation(owner,1-role),{ prefilled:!role });
      await expect(signer.locator('#original')).toContainText('壹万元叁角伍分');
      if (!role) {
        expect(receipt.actions).toContain('claim');
        await expect(op(signer,'reject')).toHaveText('拒绝领取');
        await expect(signer.locator('#write')).toHaveCount(0);
        await action(signer,'claim');
      } else {
        await refresh(owner);
        await status(owner,'待收款人签署');
        for (const key of ['reject','revoke','claim']) await expect(op(owner,key)).toHaveCount(0);
        await expect(op(signer,'reject')).toHaveText('拒签');
        await sign(signer);
      }
      await refresh(owner);
      for (const page of [owner,signer]) {
        await reopen(page,app,id,'收据已完成',1);
        const done = await record(page,id);
        expect(done.parties.map(p => !!p.signature)).toEqual([true,false]);
        expect(done.events.filter(e => e.op === 'claim')).toHaveLength(role ? 0 : 1);
      }
      await action(signer,'terminate','双方商议作废示例收据');
      await refresh(owner);
      expect((await action(owner,'approve')).status).toBe('terminated');
      await app.restart();
      for (const page of [owner,signer]) await reopen(page,app,id,'已解除',1);
    });

    test((role ? '收款人拒签' : '付款人补齐后拒绝领取') + ' · 不能补出第二个签名', async ({ owner,signer }) => {
      await start(owner,'receipt',role);
      await owner.locator('#next').click();
      const id = await issue(owner);
      await expect(owner.locator('#write')).toHaveCount(0);
      await fill(signer,await invitation(owner,1-role));
      if (!role) {
        await refresh(owner);
        await expect(op(owner,'reject')).toHaveText('拒签');
        await sign(owner);
        await refresh(signer);
        await status(signer,'待我领取');
      }
      const reason = '示例事由需更正';
      expect((await action(signer,'reject',reason)).status).toBe('rejected');
      await refresh(owner);
      await status(owner,'已拒绝');
      const result = await record(owner,id);
      expect(result.events.at(-1).reason).toBe(reason);
      expect(result.parties.map(p => !!p.signature)).toEqual([!role,false]);
      await expect(op(signer,'claim')).toHaveCount(0);
    });
  });
}

test('个人版买卖 · 发起回执丢失后查询、签前更正作废笔迹、修订、版本隔离及撤回', async ({ owner,signer,app }) => {
  await start(owner,'sale');
  await owner.locator('#next').click();
  await submit(owner,'prepare',owner.locator('#preview'));
  await owner.locator('#read').check();
  let accepted = false;
  await owner.route('**/api/flow',async route => {
    if (route.request().postDataJSON().op !== 'issue' || accepted) return route.continue();
    const response = await route.fetch();
    accepted = response.ok();
    await route.abort();
  });
  await owner.locator('#issue').click();
  await expect(owner.locator('#resolve')).toBeVisible();
  expect(accepted).toBe(true);
  const first = await submit(owner,'resolve',owner.locator('#resolve'));
  expect(first.version).toBe(1);
  const url = await invitation(owner,1);
  const share = owner.locator('#invite-1');
  await share.locator('.send').click();
  await expect(share).toContainText('系统分享不可用');
  await share.locator('.copy').click();
  await expect(share).toContainText('已复制');
  expect(await owner.evaluate(() => window.copied) === url).toBe(true);
  await fill(signer,url);
  await signer.locator('#agree').check();
  await write(signer);
  await expect(signer.locator('#sign')).toBeEnabled();
  await signer.locator('#correct').click();
  await expect(signer.locator('#sign')).toBeDisabled();
  await expect(signer.locator('#myInk')).toBeHidden();
  await signer.locator('.use-sample').click();
  await signer.locator('[data-k="phone"]').fill('1' + '0'.repeat(4) + '8' + '0'.repeat(4) + '2');
  await whileSubmitting(signer,'fill',() => submit(signer,'fill',signer.locator('#confirmFill')),'[data-k="name"]');
  await expect(signer.locator('#confirmFill')).toHaveCount(0);
  await expect(signer.locator('#agree')).not.toBeChecked();
  await expect(signer.locator('#sign')).toBeDisabled();
  await whileSubmitting(signer,'sign',() => sign(signer),'#correct');
  await refresh(owner);
  const done = await sign(owner);
  expect(done.status).toBe('signed');
  expect(done.events.filter(e => e.op === 'fill').length).toBe(2);
  const panel = owner.locator('dialog[open]');
  await owner.locator('[data-service="compare"]').click();
  await expect(panel).toContainText('签名一致');
  await panel.locator('.cancel').click();
  await owner.locator('[data-service="report"]').click();
  await expect(panel.locator('pre')).toContainText('本机演示数据库');
  await expect(panel.locator('pre')).toContainText('买方　签字');
  await expect(panel.locator('pre')).toContainText('卖方　签字');
  await panel.locator('.cancel').click();
  await owner.locator('[data-service="proof"]').click();
  await panel.locator('[name="email"]').fill('invalid');
  await panel.locator('.solid').click();
  await expect(panel.locator('input:invalid')).toHaveCount(1);
  await panel.locator('[name="email"]').fill('demo@example.invalid');
  await panel.locator('.solid').click();
  await expect(panel).toContainText('demo@example.invalid');
  await panel.locator('.solid').click();
  await expect(panel).toContainText('未发送邮件');
  await panel.locator('.cancel').click();
  await op(owner,'revise').click();
  await owner.locator('dialog[open] .solid').click();
  await owner.locator('#samplePeople').click();
  await owner.locator('#doc-goods').fill('虚构展台第二版');
  await owner.locator('#next').click();
  app.advance(60000);
  const second = await issue(owner);
  const amended = await record(owner,second);
  expect(amended.number).toBe(first.number);
  expect(amended.version).toBe(2);
  expect(amended.parties.every(p => !p.signature)).toBe(true);
  await expect(owner.locator('#original')).toContainText('虚构展台第二版');
  const latest = await invitation(owner,1);
  expect((await action(owner,'revoke')).status).toBe('revoked');
  await signer.goto(latest);
  await expect(signer.getByRole('alert')).toContainText('邀请已失效');
  await signer.goto(app.url + '/#folder/all');
  await expect(signer.locator('#docs .record')).toHaveCount(1);
  await owner.goto(app.url + '/#folder/all');
  await expect(owner.locator('#docs .record')).toHaveCount(2);
  await owner.locator('#search').fill(first.number);
  await owner.locator('#filters').click();
  await owner.locator('select[name="type"]').selectOption('sale');
  await owner.locator('select[name="order"]').selectOption('old');
  await owner.locator('select[name="days"]').selectOption('7');
  await owner.locator('dialog .solid').click();
  await expect(owner.locator('#docs .record').first()).toContainText('V1');
  await owner.locator('[data-cat="ended"]').click();
  await expect(owner.locator('#docs .record')).toHaveCount(1);
  await expect(owner.locator('#docs .record')).toContainText('已撤销');
  await app.restart();
  for (const page of [owner,signer]) {
    await reopen(page,app,first.id,'已签署');
    await expect(page.locator('#original')).toContainText('虚构木制展台');
    await expect(page.locator('#original')).not.toContainText('虚构展台第二版');
  }
});

test('个人版借条 · 补充后可催办或拒签，另一份借条 30 天截止不再允许办理', async ({ owner,signer,app }) => {
  await start(owner,'loan');
  await owner.locator('#next').click();
  const id = await issue(owner);
  await action(owner,'remind');
  await fill(signer,await invitation(owner,1));
  await refresh(owner);
  await sign(owner);
  await refresh(signer);
  await op(signer,'reject').click();
  await signer.locator('dialog[open] .solid').click();
  await expect(signer.locator('dialog .error')).toContainText('原因');
  await signer.locator('dialog .cancel').click();
  const refused = await action(signer,'reject','示例借款方向待核实');
  expect(refused.events.map(e => e.op)).toEqual(['issue','remind','fill','sign','reject']);
  expect((await record(owner,id)).status).toBe('rejected');
  await owner.goto(app.url);
  await start(owner,'loan',1);
  await owner.locator('#next').click();
  const expiring = await issue(owner);
  const url = await invitation(owner,0);
  await fill(signer,url);
  app.advance(30*86400000);
  for (const page of [owner,signer]) {
    await refresh(page);
    await status(page,'已过期');
    await expect(page.locator('#write,#confirmFill')).toHaveCount(0);
    expect((await record(page,expiring)).status).toBe('expired');
  }
});

test('个人版资料冲突 · 同一草稿跨页预览更新，原页按提示重核更正后的资料，签发与重启始终一致', async ({ owner,signer,app }) => {
  await start(owner,'sale');
  await name(owner,0).fill(finalName);
  await owner.locator('#notes').fill(notes);
  await owner.locator('#next').click();
  const otherTab = await owner.context().newPage();
  await otherTab.goto(owner.url());
  await name(otherTab,0).fill(oldName);
  await otherTab.locator('#next').click();
  await submit(otherTab,'prepare',otherTab.locator('#preview'));
  await expect(otherTab.locator('#original')).toContainText(oldName);
  await owner.locator('#preview').click();
  await expect(owner.locator('#toast')).toContainText('重新核对');
  await expect(name(owner,0)).toHaveValue(finalName);
  await expect(owner.locator('#notes')).toHaveValue(notes);
  await owner.locator('#next').click();
  await submit(owner,'prepare',owner.locator('#preview'));
  await expect(owner.locator('#original')).toContainText(finalName);
  await expect(owner.locator('#original')).not.toContainText(oldName);
  await otherTab.close();
  const id = await confirmIssue(owner);
  await fill(signer,await invitation(owner,1));
  await expect(signer.locator('#original')).toContainText(finalName);
  await sign(signer);
  await refresh(owner);
  await sign(owner);
  await app.restart();
  for (const page of [owner,signer]) {
    await reopen(page,app,id,'已签署');
    await expect(page.locator('#original')).toContainText(notes);
    await expect(page.locator('#original')).toContainText(finalName);
    await expect(page.locator('#original')).not.toContainText(oldName);
  }
});
