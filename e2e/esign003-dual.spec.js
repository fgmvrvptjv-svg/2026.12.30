import { PNG } from 'pngjs';
import { test, expect, fits, write, portrait, landscape } from './fixtures.js';
import { completed, issue, open, preview, read, review, sign, toSign, verify } from './flow.js';

const types = ['lease','loan','receipt','complaint','general','custom'];
const click = (page,id) => page.locator('#' + id).click();
const fill = (page,id,text) => page.locator('#' + id).fill(text);

async function attach(page) {
  const png = new PNG({ width:4, height:4 });
  png.data.fill(180);
  await page.locator('#imageFiles').setInputFiles({ name:'色块.png', mimeType:'image/png', buffer:PNG.sync.write(png) });
  await expect(page.locator('.extra-image img')).toHaveCount(1);
}

for (const mobile of [true,false]) {
  test.describe(mobile ? '手机同页' : '电脑同页', () => {
    test.use({ mobile });

    test('六种入口、身份与正文同页、内容优先、缺项定位、切换保留或放弃', async ({ owner }) => {
      await expect(owner.locator('#name,#requireFace,#verify')).toHaveCount(0);
      expect(await owner.locator('[data-template]').evaluateAll(nodes => nodes.map(n => n.id))).toEqual(types);
      await fits(owner);
      for (const type of types) {
        await click(owner,type);
        for (const field of ['name','phone','idCard','terms','notes','images','preview']) {
          await expect(owner.locator('.edit #' + field)).toBeVisible();
        }
        await expect(owner.locator('.live')).toBeVisible({ visible:!mobile });
        await expect(owner.locator('#terms')).toBeEnabled();
        await fits(owner);
        if (mobile) {
          await owner.setViewportSize(landscape);
          await fits(owner);
          await owner.setViewportSize(portrait);
        }
        await click(owner,'new');
      }
      await click(owner,'custom');
      await expect(owner.locator('#title')).toHaveValue('');
      await expect(owner.locator('#terms')).toHaveValue('');
      await expect(owner.locator('#amount,#period,#startDate,#deposit,#rate')).toHaveCount(0);
      await fill(owner,'terms','自拟正文\n第二段独立保留');
      await fill(owner,'title','空白自拟示例');
      await attach(owner);
      await click(owner,'preview');
      await expect(owner.locator('#name')).toBeFocused();
      await click(owner,'sample');
      await click(owner,'changeTemplate');
      await click(owner,'cancelChange');
      await expect(owner.locator('#terms')).toHaveValue(/第二段独立保留/);
      await click(owner,'changeTemplate');
      await click(owner,'keep');
      await click(owner,'general');
      await expect(owner.locator('#name')).toHaveValue('');
      await expect(owner.locator('#terms')).toHaveValue(/交付与验收/);
      await expect(owner.locator('#amount')).toHaveValue('');
      await expect(owner.locator('.extra-image')).toHaveCount(0);
      await click(owner,'example');
      await click(owner,'changeTemplate');
      await click(owner,'discard');
      await expect(owner.locator('[data-resume]')).toHaveCount(1);
      await click(owner,'continue');
      await expect(owner.locator('#name')).toHaveValue('林小样');
      await expect(owner.locator('#terms')).toHaveValue(/第二段独立保留/);
      await expect(owner.locator('.extra-image img')).toHaveCount(1);
      await preview(owner);
      await expect(owner.locator('.document')).toContainText('自拟正文');
      await expect(owner.locator('.document')).not.toContainText(/履行期限|押金|租金|借款/);
    });

    test('自定义全文双签、独立归档、重启后原文与附件不变', async ({ owner, signer, app }) => {
      await click(owner,'custom');
      await click(owner,'sample');
      await fill(owner,'title','虚构交换协议');
      const text = '\n虚构交换约定\n下一行 <样例> & 末尾。';
      await fill(owner,'terms',text);
      await attach(owner);
      if (mobile) {
        await owner.locator('#requireFace').check();
        await expect(owner.locator('#terms')).toBeDisabled();
        await click(owner,'start');
        await verify(owner);
      }
      const url = await issue(owner,{ rotate:mobile });
      await review(signer,url);
      await write(signer);
      if (mobile) await verify(signer,'pass','#submit');
      else await click(signer,'submit');
      await completed(signer);
      await completed(owner);
      await app.restart();
      for (const [page,tab] of [[owner,'#owned'],[signer,'#signed']]) {
        await open(page,tab,'虚构交换协议');
        await completed(page);
        expect(await page.locator('.document .terms').first().textContent()).toBe(text);
        await expect(page.locator('.document .extra-view img')).toHaveCount(1);
      }
    });

    test('十五条实填、月价年付与分别交退、修改资料保留内容、签前重新核对', async ({ owner, signer, app }) => {
      await click(owner,'lease');
      await click(owner,'example');
      await fill(owner,'deliveryDate','2026-12-30');
      await fill(owner,'returnDate','2028-01-02');
      await fill(owner,'breach','虚构协议另行商定违约责任');
      await fill(owner,'terms','示例补充保留至归档');
      await owner.locator('#paymentPeriod').selectOption('year');
      await owner.locator('#waterFee').selectOption('出租方');
      await owner.locator('#gasFee').selectOption('双方分担');
      await fill(owner,'extraFees','燃气各承担一半');
      await expect(owner.locator('#amount')).toHaveValue('3500');
      await expect(owner.locator('#deposit')).toHaveValue('3500');
      await expect(owner.locator('#reviewChanges')).toBeVisible();
      await click(owner,'sample');
      await preview(owner);
      const check = async page => {
        const doc = page.locator('.document');
        await expect(doc.locator('.article')).toHaveCount(15);
        const text = (await doc.innerText()).replace(/[,\s]/g,'');
        for (const part of ['第一条房屋基本情况','1.1','15.1','每月租金为人民币3500元','租金按年支付',
          '押金为人民币3500元','2026-12-30','2027-01-01','2027-12-31','2028-01-02','燃气各承担一半',
          '水费由出租方承担','虚构协议另行商定违约责任','示例补充保留至归档']) expect(text.includes(part),part).toBe(true);
        await fits(page);
      };
      await check(owner);
      await toSign(owner);
      await click(owner,'back');
      await click(owner,'back');
      await fill(owner,'paymentTime','每年首次付款前确认');
      await preview(owner);
      await click(owner,'toSign');
      await expect(owner.locator('#issue')).toBeDisabled();
      await click(owner,'back');
      await click(owner,'back');
      await fill(owner,'name','示例小宇');
      await owner.locator('#requireFace').check();
      await expect(owner.locator('#terms')).toBeDisabled();
      await owner.locator('#requireFace').uncheck();
      await expect(owner.locator('#terms')).toBeEnabled();
      const link = await issue(owner);
      await read(signer,link);
      await check(signer);
      await sign(signer,link);
      await completed(owner);
      await app.restart();
      for (const [p,tab] of [[owner,'#owned'],[signer,'#signed']]) {
        await open(p,tab,'房屋租赁合同');
        await check(p);
        await expect(p.locator('.document')).toContainText('每年首次付款前确认');
        await expect(p.locator('.document')).toContainText('示例小宇');
      }
    });
  });
}

for (const [role,face] of [['lender',false],['borrower',true]]) {
  test.describe('借条 · ' + (face ? '借款人发起' : '出借人发起'), () => {
    test.use({ mobile:face });
    test('借贷和还款方向、大小写、角色及独立归档', async ({ owner, signer, app }) => {
      const a = face ? '借款人' : '出借人';
      const b = face ? '出借人' : '借款人';
      await click(owner,'loan');
      if (face) await owner.locator('#ownerRole').selectOption(role);
      await expect(owner.locator('#ownerRole')).toHaveValue(role);
      await click(owner,'sample');
      if (face) {
        await owner.locator('#requireFace').check();
        await click(owner,'start');
        await verify(owner);
      }
      await click(owner,'example');
      await expect(owner.locator('#upperMoney')).toContainText('壹万元叁角伍分');
      await fill(owner,'amount','10000.355');
      await click(owner,'preview');
      await expect(owner.locator('#amount')).toBeFocused();
      await expect(owner.locator('#amount')).toHaveValue('10000.355');
      await fill(owner,'amount','1020.05');
      await expect(owner.locator('#upperMoney')).toContainText('壹仟零贰拾元零伍分');
      await expect(owner.locator('#rate')).toHaveValue('0');
      const link = await issue(owner);
      await review(signer, link);
      const verifyPaper = async p => {
        const doc = p.locator('.document');
        const text = (await doc.locator('.loan-text').innerText()).replace(/\s/g,'');
        const lender = face ? '周小舟' : '林小样';
        const borrower = face ? '林小样' : '周小舟';
        expect(text).toContain('借款人' + borrower);
        expect(text).toContain('向出借人' + lender + '借款人民币');
        expect(text).toContain('向出借人' + lender + '偿还借款');
        expect(text).toContain('壹仟零贰拾元零伍分');
        expect(text).toContain('年利率为0%');
        await expect(doc).toContainText('不能证明已放款');
        await expect(doc.locator('.seals > div').first()).toContainText(a + '签字');
        await expect(doc.locator('.seals > div').last()).toContainText(b + '签字');
      };
      await verifyPaper(signer);
      await write(signer,{ rotate:face });
      if (face) await verify(signer,'pass','#submit');
      else await click(signer,'submit');
      await completed(signer);
      await completed(owner);
      await app.restart();
      for (const [page,tab] of [[owner,'#owned'],[signer,'#signed']]) {
        await open(page,tab,'个人借条');
        await completed(page);
        await verifyPaper(page);
      }
    });
  });
}

test('借条切换发起角色可取消或另建，身份、金额、核验和附件不串稿', async ({ owner }) => {
  await click(owner,'loan');
  await click(owner,'sample');
  await owner.locator('#requireFace').check();
  await click(owner,'start');
  await verify(owner);
  await click(owner,'example');
  await attach(owner);
  await preview(owner);
  await toSign(owner);
  await click(owner,'back');
  await click(owner,'back');
  await owner.locator('#ownerRole').selectOption('borrower');
  await click(owner,'cancelChange');
  await expect(owner.locator('#ownerRole')).toHaveValue('lender');
  await owner.locator('#ownerRole').selectOption('borrower');
  await click(owner,'keep');
  await expect(owner.locator('#ownerRole')).toHaveValue('borrower');
  await expect(owner.locator('#requireFace')).not.toBeChecked();
  await expect(owner.locator('#name')).toHaveValue('');
  await expect(owner.locator('#amount')).toHaveValue('');
  await expect(owner.locator('.extra-image')).toHaveCount(0);
  await click(owner,'new');
  await click(owner,'continue');
  await expect(owner.locator('#amount')).toHaveValue('10000.35');
  await expect(owner.locator('.extra-image img')).toHaveCount(1);
  await preview(owner);
  await click(owner,'toSign');
  await expect(owner.locator('#issue')).toBeDisabled();
});
