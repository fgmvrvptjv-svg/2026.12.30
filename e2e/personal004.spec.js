import { test, expect, fits, landscape, portrait } from './fixtures.js';
import { issue, fill, invitation, sign, refresh, record } from './desk004-helpers.js';
import { readFile } from 'node:fs/promises';
import { PDFiumLibrary } from '@hyzyla/pdfium';

test.use({options:{legacyHome:false,faceMode:'off'}});
const checks = [
  ['service','scope','制作布展方案'],['parttime','hours','周六'],['accident','facts','刮擦'],
  ['license','purpose','印制活动手册'],['cleaning','checklist','整理桌面'],['pet','care','检查门窗'],
  ['shop','purpose','文创用品'],['goods','items','样机'],['parking','bay','07 号'],
  ['decoration','installments','30%'],['gift','item','藏书'],['pasture','plot','草场东区'],
  ['statement','entries-0-item','196.25'],['simple','amount','196.25'],['general','subject','插画设计'],
  ['custom','terms','演示自拟正文']
];
for (const [i,[type,key,value]] of checks.entries()) {
  test('个人版文书 · '+type+' 业务字段、实际条文、双会话及原件',async({owner,signer})=>{
    if(i%2) await owner.setViewportSize(portrait);
    await owner.locator('.all-templates').click();
    await expect(owner.locator('#catalog a')).toHaveCount(21);
    await owner.locator('[data-type="'+type+'"]').click();
    await expect(owner.locator('#original')).toBeVisible();
    await owner.locator('#begin').click();
    const main=owner.locator('#doc-'+key);
    await expect(main).toBeVisible();
    if(type==='custom'){
      await expect(owner.locator('#doc-title')).toHaveValue('');
      await expect(main).toHaveValue('');
      await expect(owner.locator('#doc-amount')).toHaveCount(0);
      await main.fill(value);
    }
    await owner.locator('#samplePeople').click();
    await owner.locator('#demo').click();
    if(type==='statement'){
      await owner.locator('[data-add]').click();
      await expect(owner.locator('.cat-entry')).toHaveCount(3);
      await owner.locator('.cat-entry').last().getByText('删除').click();
      await expect(owner.locator('.cat-entry')).toHaveCount(2);
      await owner.locator('#doc-amount').fill('5');
      await owner.locator('#next').click();
      await expect(owner.locator('#err-amount')).toContainText('合计');
      await owner.locator('#doc-amount').fill('196.25');
    }else await expect(main).toHaveValue(new RegExp(value));
    await owner.locator('#notes').fill('示例 · '+type);
    await fits(owner);
    await owner.locator('#next').click();
    const id=await issue(owner);
    await expect(owner.locator('#original')).toContainText(value);
    await fill(signer,await invitation(owner,1));
    await expect(signer.locator('#original')).toContainText(value);
    await sign(signer);
    await refresh(owner);
    await sign(owner);
    await refresh(signer);
    const saved=await record(signer,id);
    expect(saved.content.type).toBe(type);
    expect(saved.parties.filter(p=>p.signature).length).toBe(2);
    expect(saved.content.notes).toBe('示例 · '+type);
    await expect(signer.locator('#original')).toContainText(value);
    if(type==='general'){
      const [pdf]=await Promise.all([owner.waitForEvent('download'),owner.locator('[data-service="pdf"]').click()]);
      const data=await readFile(await pdf.path());
      const lib=await PDFiumLibrary.init();
      const document=await lib.loadDocument(data);
      try{expect(document.getPageCount()).toBeGreaterThan(0);}
      finally{document.destroy();lib.destroy();}
      await owner.locator('[data-service="mail"]').click();
      await owner.locator('dialog input').fill('sample@example.invalid');
      await owner.locator('dialog[open] .solid').click();
      await owner.locator('dialog[open] .solid').click();
      await expect(owner.locator('dialog[open]')).toContainText('未发送');
    }
  });
}

test('首页、场景、模板搜索与纯模板分享、AI 未配置、草稿保留及回退',async({owner,app})=>{
  const external=[];
  owner.on('request',r=>{if(!r.url().startsWith(app.url)&&/^https?:/.test(r.url()))external.push('external');});
  await owner.setViewportSize(portrait);
  await owner.locator('[data-quick=ai]').click();
  await expect(owner.locator('dialog')).toContainText('暂未接入');
  await owner.locator('.cancel').click();
  await owner.locator('[data-scene="1"]').click();
  await owner.locator('#find').fill('宠物');
  await expect(owner.locator('#catalog a')).toHaveCount(1);
  await owner.locator('[data-type=pet]').click();
  await owner.locator('#shareTemplate').click();
  await owner.locator('dialog .copy').click();
  await expect.poll(()=>owner.evaluate(()=>window.copied)).toBe(app.url+'/#template/pet');
  await owner.locator('dialog .cancel').click();
  await owner.locator('#return').click();
  await expect(owner.locator('#find')).toHaveValue('宠物');
  await owner.locator('#catalog a').click();
  await owner.locator('#begin').click();
  await owner.locator('#doc-care').fill('保留草稿演示内容');
  await owner.locator('#face').click();
  await expect(owner.locator('dialog')).toContainText('未接入');
  await owner.locator('dialog .cancel').click();
  await owner.locator('#ai').click();
  await owner.locator('dialog .cancel').click();
  await owner.locator('#swap').click();
  await owner.locator('dialog .cancel').click();
  await expect(owner.locator('#doc-care')).toHaveValue('保留草稿演示内容');
  await owner.locator('#swap').click();
  await owner.locator('dialog .solid').click();
  await owner.goto(app.url+'/#folder/draft');
  await owner.locator('.record').click();
  await expect(owner.locator('#doc-care')).toHaveValue('保留草稿演示内容');
  await owner.setViewportSize(landscape);
  await fits(owner);
  await owner.locator('#swap').click();
  await owner.locator('dialog .light').click();
  await expect(owner.locator('#catalog')).toBeVisible();
  await owner.goto(app.url+'/#folder/draft');
  await expect(owner.locator('#docs')).toContainText('暂无匹配');
  expect(external).toHaveLength(0);
});

test('扩展起诉状从新入口预览、保存后重启由个人文件夹重开，无签署入口',async({owner,app})=>{
  await owner.setViewportSize(portrait);
  await owner.locator('.all-templates').click();
  await owner.locator('[data-type=complaint]').click();
  await owner.locator('#begin').click();
  await owner.locator('#example').click();
  await owner.locator('#terms').fill('本地演示 · 文书草稿');
  await owner.locator('#preview').click();
  await expect(owner.locator('h1')).toContainText('文书草稿');
  await owner.locator('#saveDraft').click();
  await expect(owner.locator('#revise')).toBeVisible();
  await app.restart();
  await owner.goto(app.url+'/#folder/draft');
  await owner.locator('.record').click();
  await owner.locator('#revise').click();
  await expect(owner.locator('#terms')).toHaveValue('本地演示 · 文书草稿');
  await expect(owner.locator('#write,#issue,#toSign')).toHaveCount(0);
  await fits(owner);
});
