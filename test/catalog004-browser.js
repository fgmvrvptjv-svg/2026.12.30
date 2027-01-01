// 可独立运行的浏览器抽查。仅使用内存 SQLite，与 npm test 及 Playwright 计数分开。
import { once } from 'node:events';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server.js';
import { catalog } from '../public/catalog.js';
import { action, fill, invitation, issue, record, refresh, sign } from '../e2e/desk004-helpers.js';
import { fits } from '../e2e/fixtures.js';

const browser = await chromium.launch({channel:process.env.E2E_CHANNEL || 'msedge',headless:true});
const server = createApp({ dbPath:':memory:',faceMode:'off',aiMode:'off',lanHost:'' });
let errors = 0;
let passed = 0;
let stage = '启动';
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const owner = await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN'});
  const receiver = await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844},locale:'zh-CN'});
  for (const page of [owner,receiver]) {
    page.on('pageerror',()=>errors++);
    page.setDefaultTimeout(8000);
  }
  for (const { name,type,steps } of catalog) {
    stage = name + ' · 模板预览';
    await owner.goto(origin + '/#template/' + type);
    await owner.locator('#original [data-type="' + type + '"]').waitFor();
    await owner.locator('#begin').click();
    if (type === 'complaint') {
      stage = name + ' · 保存和重开';
      await owner.locator('#terms').fill('演示纠纷，待核对。');
      await owner.locator('#preview').click();
      await owner.locator('#saveDraft').click();
      await owner.locator('#revise').waitFor();
      await owner.goto(origin + '/#folder/draft');
      await owner.locator('a.record[href^="/classic#contract/"]').click();
      await owner.locator('#revise').click();
      await expect(owner.locator('#terms')).toHaveValue('演示纠纷，待核对。');
      await expect(owner.locator('#write')).toHaveCount(0);
      passed++;
      console.log(name,'草稿保存与重开通过');
      continue;
    }
    stage = name + ' · 填写与发起';
    if (type === 'loan' || type === 'receipt') await owner.locator('dialog[open] .solid').click();
    await owner.locator('#samplePeople').click();
    await owner.locator('#demo').click();
    for (const _ of steps) await owner.locator('#next').click();
    const id = await issue(owner);
    stage = name + ' · 补齐资料';
    const link = await invitation(owner,1);
    const prepared = await fill(receiver,link);
    const initiatorFirst = type === 'loan' || type === 'receipt';
    expect(prepared.firstSigner).toBe(initiatorFirst ? 0 : 1);
    stage = name + ' · 签字和确认';
    if (initiatorFirst) {
      await refresh(owner);
      await sign(owner);
      await refresh(receiver);
      if (type === 'receipt') await action(receiver,'claim');
      else await sign(receiver);
    } else {
      await sign(receiver);
      await refresh(owner);
      await sign(owner);
    }
    stage = name + ' · 双方归档';
    const signatures=type === 'receipt' ? 1 : 2;
    for (const page of [owner,receiver]) {
      const saved = await record(page,id);
      expect(saved.status).toBe('signed');
      expect(saved.content.type).toBe(type);
      expect(saved.parties.filter(p=>p.signature).length).toBe(signatures);
      await page.goto(origin + '/#folder/signed');
      await page.locator('a.record[href="#view/' + id + '"]').click();
      await expect(page.locator('#original .cat-signatures canvas')).toHaveCount(signatures);
      await fits(page);
    }
    passed++;
    console.log(name,signatures + ' 份笔迹，双方查档通过');
  }
  expect(passed).toBe(21);
  expect(errors).toBe(0);
  console.log('已核对',passed,'种模板，页面异常',errors);
} catch (error) {
  // 不在终端输出会话标识、邀请或合同快照。
  console.error('失败',stage,error.name);
  process.exitCode=1;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
