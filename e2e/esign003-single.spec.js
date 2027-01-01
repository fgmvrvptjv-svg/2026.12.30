import { PNG } from 'pngjs';
import { test, expect, fits, ink, write, landscape, portrait } from './fixtures.js';
import { library, preview, toSign, loseReceipt, expired } from './flow.js';

const image = PNG.sync.write(new PNG({ width: 12, height: 8, fill: true }));
const ownerCard = 'DEMO-' + 'A'.repeat(5);
const payerCard = 'TEST-' + 'B'.repeat(5);
const ownerPhone = '1' + '0'.repeat(9) + '6';
const payerPhone = '1' + '0'.repeat(9) + '7';

async function attach(page) {
  await page.locator('#imageFiles').setInputFiles({ name:'虚构样图.png', mimeType:'image/png', buffer:image });
  await expect(page.locator('.extra-image img')).toBeVisible();
}

async function noInvitation(page) {
  await expect(page.locator('#link,#wechat,#copy,#qr,#accept,#verify,#requireFace,#outcome')).toHaveCount(0);
  await fits(page);
}

async function paperWithImage(page) {
  await noInvitation(page);
  const doc = page.locator('.document');
  const src = await doc.locator('.extra-view img').getAttribute('src');
  expect(src.split(',')[1] === image.toString('base64')).toBe(true);
  return doc;
}

async function reopen(app, owner, other, status) {
  app.advance(expired);
  await app.restart();
  await Promise.all([owner.goto(app.url),other.goto(app.url)]);
  for (const tab of ['#owned','#signed']) await expect(await library(other,tab)).toHaveCount(0);
  await expect(await library(owner,'#signed')).toHaveCount(0);
  const rows = await library(owner);
  await expect(rows).toHaveCount(1);
  await owner.locator('#filter').selectOption('pending');
  await expect(rows).toHaveCount(0);
  await owner.locator('#filter').selectOption(status);
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('[data-status]')).toHaveAttribute('data-status',status);
  await rows.locator('.view').click();
  await expect(owner.locator('#revise')).toBeVisible();
}

async function checkReceipt(owner, issued) {
  const doc = await paperWithImage(owner);
  const text = await doc.innerText();
  // 只输出布尔断言，避免把输入的演示号码或签名写进失败日志。
  expect([ownerPhone,payerPhone,ownerCard,payerCard].every(value => !text.includes(value))).toBe(true);
  const groups = await doc.locator('.fact-sheet').allInnerTexts();
  expect(groups).toHaveLength(3);
  for (const [index,values] of [
    ['示例付款人','其他证件','TES***BBBB','100****0007'],
    ['示例收款人','护照','DEM***AAAA','100****0006'],
    ['场地费（虚构）','2027-02-01','10,000.35','壹万元叁角伍分','虚构备注'],
  ].entries()) {
    expect(values.every(value => groups[index].includes(value))).toBe(true);
  }
  expect(text.includes('付款人资料由开具人填写，未经核验')).toBe(true);
  expect(/付款人签字|模拟核验通过|乙方待签|待乙方|已到账/.test(text)).toBe(false);
  await expect(doc.locator('.seals > div')).toHaveCount(1);
  await expect(doc.locator('.seals b')).toHaveText('收款人签字');
  await expect(doc.locator('canvas')).toHaveCount(issued ? 1 : 0);
  if (issued) {
    await expect(owner.locator('h1')).toHaveText('收据已开具');
    await ink(doc.locator('[data-ink=partyA]'));
    await expect(owner.locator('#amount,#write,#issue')).toHaveCount(0);
  }
}

async function checkComplaint(owner, facts) {
  const doc = await paperWithImage(owner);
  await expect(doc.locator('.meta')).toHaveText('文书草稿，供核对');
  await expect(owner.locator('#write,#toSign,#issue,canvas,.seals,.completed')).toHaveCount(0);
  const text = await doc.innerText();
  expect(/已立案|已提交法院|已签署|已删除项/.test(text)).toBe(false);
  expect(text.includes(ownerPhone)).toBe(false);
  expect(['示例原告','100****0006','示例被告','待填写','示例法院','2027-03-01','虚构提示']
    .every(value => text.includes(value))).toBe(true);
  await expect(doc.locator('.declarant')).toContainText('具状人　示例原告');
  await expect(doc.locator('.terms').first()).toHaveText(facts);
  await expect(doc.locator('.line')).toHaveText([
    '1. 请求甲','2. 请求乙','1. 样图甲　来源　演示绘制','2. 样图乙　来源　待填写',
  ]);
}

for (const mobile of [false,true]) {
  test.describe(mobile ? '390×844 单方文书' : '1440×900 单方文书', () => {
    test.use({ mobile });

    test('ESIGN-003 收据金额大小写、退回更正作废笔迹、仅收款人开具及重启查档', async ({ owner, signer, app }) => {
      await owner.locator('#receipt').click();
      await noInvitation(owner);
      await owner.locator('#payerName').fill('示例付款人');
      await owner.locator('#payerIdType').selectOption('其他证件');
      await owner.locator('#payerIdCard').fill(payerCard);
      await owner.locator('#payerPhone').fill(payerPhone);
      await owner.locator('#receiptDate').fill('2027-02-01');
      await owner.locator('#terms').fill('场地费（虚构）');
      await owner.locator('#notes').fill('虚构备注');
      await owner.locator('#preview').click();
      await expect(owner.locator('#name')).toBeFocused();
      await owner.locator('#name').fill('示例收款人');
      await owner.locator('#idType').selectOption('护照');
      await owner.locator('#idCard').fill(ownerCard);
      await owner.locator('#phone').fill(ownerPhone);
      const amount = owner.locator('#amount');
      for (const value of ['0','-1','1.234','1e3','9'.repeat(11)]) {
        await amount.fill(value);
        await owner.locator('#preview').click();
        await expect(amount).toBeFocused();
        await expect(amount).toHaveValue(value);
        await expect(owner.locator('#upperMoney')).toContainText('金额应大于零');
        await expect(owner.locator('#toSign')).toHaveCount(0);
      }
      for (const [value,upper] of [
        ['100','壹佰元整'],['0.05','零元伍分'],['1001.04','壹仟零壹元零肆分'],['100.20','壹佰元贰角整'],
      ]) {
        await amount.fill(value);
        await expect(owner.locator('#upperMoney')).toHaveText('人民币大写　' + upper);
      }
      await attach(owner);
      await preview(owner);
      await expect(owner.locator('.document strong').last()).toHaveText('壹佰元贰角整');
      await toSign(owner);
      await ink(owner.locator('#ink'));
      await owner.locator('#back').click();
      await owner.locator('#back').click();
      await amount.fill('10000.35');
      await expect(owner.locator('#upperMoney')).toContainText('壹万元叁角伍分');
      await preview(owner);
      await checkReceipt(owner,false);
      await owner.locator('#toSign').click();
      await expect(owner.locator('#issue')).toBeDisabled();
      await expect(owner.locator('#ink')).toHaveCount(0);
      await write(owner,{ rotate:mobile });
      const issued = owner.waitForResponse('**/api/issue');
      await owner.locator('#issue').click();
      const saved = await (await issued).json();
      expect(saved.status).toBe('issued');
      expect(Boolean(saved.url || saved.token || saved.expiresAt || saved.requireFace || saved.partyB)).toBe(false);
      expect([ownerPhone,payerPhone,ownerCard,payerCard].every(value => !JSON.stringify(saved).includes(value))).toBe(true);
      await expect(owner.locator('h1')).toHaveText('收据已开具');
      await checkReceipt(owner,true);
      await reopen(app,owner,signer,'issued');
      await checkReceipt(owner,true);
    });

    test('ESIGN-003 起诉状未知信息留空、请求证据增删、重开编辑、重启仍为草稿', async ({ owner, signer, app }) => {
      const writes = [];
      owner.on('request', req => {
        if (req.method() === 'POST') writes.push(new URL(req.url()).pathname);
      });
      await owner.locator('#complaint').click();
      await noInvitation(owner);
      await owner.locator('#example').click();
      for (const key of ['defendantName','defendantPhone','defendantIdCard','terms','court','evidence-0-item']) {
        expect(await owner.locator('#' + key).inputValue() === '').toBe(true);
      }
      const facts = '演示房屋交接\n本段仅供功能核对';
      await owner.locator('#name').fill('示例原告');
      await owner.locator('#phone').fill(ownerPhone);
      await owner.locator('#defendantName').fill('示例被告');
      await owner.locator('#terms').fill(facts);
      await owner.locator('#court').fill('示例法院');
      await owner.locator('#fileDate').fill('2027-03-01');
      await owner.locator('#notes').fill('虚构提示');
      for (const [key,add,suffix,first,last] of [
        ['requests','#addRequest','','请求甲','请求乙'],['evidence','#addEvidence','-item','样图甲','样图乙'],
      ]) {
        await owner.locator('#' + key + '-0' + suffix).fill(first);
        await owner.locator(add).click();
        await owner.locator('#' + key + '-1' + suffix).fill('已删除项');
        await owner.locator(add).click();
        await owner.locator('#' + key + '-2' + suffix).fill(last);
        await owner.locator('[data-remove=' + key + '][data-index="1"]').click();
        await expect(owner.locator('#' + key + '-1' + suffix)).toHaveValue(last);
      }
      await owner.locator('#evidence-0-source').fill('演示绘制');
      await attach(owner);
      if (mobile) {
        await owner.setViewportSize(landscape);
        await fits(owner);
        await owner.setViewportSize(portrait);
      }
      await owner.locator('#preview').click();
      await checkComplaint(owner,facts);
      await owner.locator('#saveDraft').click();
      await expect(owner.locator('#revise')).toContainText('继续编辑草稿');
      await checkComplaint(owner,facts);
      await owner.locator('#revise').click();
      await expect(owner.locator('#evidence-0-source')).toHaveValue('演示绘制');
      await expect(owner.locator('#requests-1')).toHaveValue('请求乙');
      const corrected = facts + '，已更正';
      await owner.locator('#terms').fill(corrected);
      const committed = await loseReceipt(owner,'complaint');
      await owner.locator('#saveDraft').click();
      await expect(owner.locator('#warning')).toBeVisible();
      committed();
      await owner.locator('#saveDraft').click();
      await expect(owner.locator('.detail aside')).toContainText('第 2 次保存');
      await reopen(app,owner,signer,'draft');
      await checkComplaint(owner,corrected);
      await owner.locator('#revise').click();
      await expect(owner.locator('#terms')).toHaveValue(corrected);
      await expect(owner.locator('#defendantIdCard')).toHaveValue('');
      await expect(owner.locator('#defendantPhone')).toHaveValue('');
      await expect(owner.locator('#evidence-1-source')).toHaveValue('');
      await expect(owner.locator('.extra-image img')).toHaveCount(1);
      expect(writes.every(path => ['/api/images','/api/complaint'].includes(path))).toBe(true);
    });
  });
}
