import { test, expect, fits, ink, write } from './fixtures.js';

test.use({ options:{legacyHome:false,faceMode:'off'} });
const open = async (page,key) => page.locator('[href="#me/' + key + '"]').first().click();
const confirm = page => page.getByRole('button',{ name:'确认保存' }).click();

async function change(page,key,value) {
  await open(page,key);
  const input = page.locator('#profile-value');
  if (value) await input.fill(value);
  else await page.locator('#profile-sample').click();
  await page.locator('#review-profile').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await confirm(page);
  await expect(page.locator('#top h1')).toHaveText('个人信息');
}

for (const mobile of [true,false]) {
  test.describe(mobile ? '手机模拟' : '电脑',()=>{
    test.use({mobile});
    test('个人中心 · 资料核对、签名管理、更名停用样式、隔离、重开与模拟注销', async({owner,signer,app})=>{
      const me=()=>owner.locator('#tabs [href="#me"]').click();
      await me();
      await expect(owner.locator('.profile-hero')).toContainText('本地用户');
      await fits(owner);
      await open(owner,'info');
      await change(owner,'name','示例小雨');
      await open(owner,'phone');
      await owner.locator('#profile-value').fill('123');
      await owner.locator('#review-profile').click();
      await expect(owner.locator('#profile-error')).toContainText('11 位');
      await owner.locator('#profile-sample').click();
      await owner.locator('#review-profile').click();
      await expect(owner.getByRole('dialog')).toContainText('****');
      await owner.getByRole('button',{name:'取消'}).click();
      await expect(owner.getByRole('dialog')).toHaveCount(0);
      await owner.locator('#return').click();
      await expect(owner.locator('[href="#me/phone"]')).toContainText('未设置');
      await change(owner,'phone');
      await change(owner,'email');
      await expect(owner.locator('[href="#me/email"]')).toContainText('d***@example.invalid');
      await owner.locator('#return').click();
      await open(owner,'signature');
      await write(owner,{rotate:mobile});
      await ink(owner.locator('#my-ink'));
      await owner.reload();
      await ink(owner.locator('#my-ink'));
      await owner.locator('#return').click();
      await open(owner,'info');
      await change(owner,'name','示例小宇');
      await owner.locator('#return').click();
      await open(owner,'signature');
      await expect(owner.locator('#my-ink')).toHaveCount(0);
      await expect(owner.locator('.profile-no-ink')).toContainText('姓名已更改');
      await owner.locator('#return').click();
      await open(owner,'account');
      await open(owner,'cancel');
      await owner.locator('#simulate').click();
      await owner.getByRole('button',{name:'确认模拟'}).click();
      await expect(owner.getByRole('dialog').getByRole('alert')).toContainText('请先勾选');
      await owner.getByRole('checkbox').check();
      await owner.getByRole('button',{name:'确认模拟'}).click();
      await expect(owner.locator('#app')).toContainText('没有实际注销');
      await owner.getByRole('link',{name:'返回个人中心'}).click();
      await owner.reload();
      await expect(owner.locator('.profile-hero')).toContainText('示例小宇');
      await expect(owner.locator('.profile-hero')).toContainText('****');
      await signer.goto(app.url + '/#me');
      await expect(signer.locator('.profile-hero')).toContainText('本地用户');
      await expect(signer.locator('.profile-hero')).not.toContainText('示例小宇');
      await fits(owner);
    });
  });
}

test('个人中心 · 更新冲突、提醒偏好、认证预留、取消与帮助',async({owner,app})=>{
  const other=await owner.context().newPage();
  await other.goto(app.url + '/#me/name');
  await other.locator('#profile-value').fill('旧页面');
  await other.locator('#review-profile').click();
  await owner.locator('#tabs [href="#me"]').click();
  await open(owner,'notify');
  const checkbox=owner.locator('#home-reminder');
  await expect(checkbox).toHaveAttribute('aria-checked','true');
  await checkbox.click();
  await expect(checkbox).toHaveAttribute('aria-checked','false');
  await owner.reload();
  await expect(checkbox).toHaveAttribute('aria-checked','false');
  await confirm(other);
  await expect(other.getByRole('dialog').getByRole('alert')).toContainText('重新核对');
  await other.close();
  await owner.locator('#return').click();
  await open(owner,'verify');
  for(const label of ['人脸识别','面容 ID','指纹验证','签署密码']) {
    await owner.getByRole('button',{name:new RegExp(label)}).click();
    await expect(owner.getByRole('dialog')).toContainText('未接入');
    await owner.getByRole('dialog').getByRole('button',{name:'返回'}).click();
  }
  await owner.locator('#return').click();
  await open(owner,'help');
  await owner.locator('summary').first().click();
  await expect(owner.locator('details[open]')).toContainText('独立浏览器');
  await owner.getByRole('link',{name:'查看合同模板'}).click();
  await expect(owner.locator('.tile-grid a')).toHaveCount(21);
});
