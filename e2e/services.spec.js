import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { test, expect, fits } from './fixtures.js';
import { draft, issue, notes, open, read, sign, terms } from './flow.js';

function photo(color) {
  const png = new PNG({ width: 64, height: 64 });
  for (let i = 0; i < png.data.length; i += 4) png.data.writeUInt32BE(color, i);
  return { name: '虚构样图.png', mimeType: 'image/png', buffer: PNG.sync.write(png) };
}
const blue = photo(0x155effff);
const green = photo(0x00bb77ff);

test.describe('手机附件及分享', () => {
  test.use({ mobile: true });

  test('多图超限、网络失败、重试、替换、删除、放大、双方归档和重启', async ({ owner, signer, app }) => {
    const title = '虚构色板与备注';
    await draft(owner, title);
    const files = owner.locator('#imageFiles');
    const items = owner.locator('.extra-image');
    await files.setInputFiles([blue, blue, blue, blue, blue]);
    await expect(owner.locator('.extra-warning')).toContainText('4 张');
    await expect(items).toHaveCount(0);
    await owner.locator('.extra-dismiss').click();
    await files.setInputFiles({ ...blue, buffer: Buffer.alloc(1024 * 1024 + 1) });
    await expect(owner.locator('.extra-warning')).toContainText('1 MiB');
    await items.locator('[data-action=remove]').click();
    await owner.route('**/api/images', route => route.abort(), { times: 1 });
    await files.setInputFiles([blue, blue, green]);
    await expect(items.locator('[data-action=retry]')).toHaveCount(1);
    await owner.locator('#preview').click();
    await expect(owner.locator('#toSign')).toHaveCount(0);
    await items.locator('[data-action=retry]').click();
    await expect(items.locator('img')).toHaveCount(3);
    await items.last().locator('[data-action=remove]').click();
    const chooser = owner.waitForEvent('filechooser');
    await items.last().locator('[data-action=replace]').click();
    await (await chooser).setFiles(green);
    await expect(items.last().locator('img')).toBeVisible();
    const link = await issue(owner);
    await read(signer, link);
    const images = signer.locator('.document .extra-view img');
    await expect(images).toHaveCount(2);
    await images.first().click();
    await expect(signer.locator('.extra-zoom img')).toBeVisible();
    await signer.locator('.extra-zoom [aria-label=关闭]').click();
    await sign(signer, link);
    await app.restart();
    for (const [page, tab] of [[owner, '#owned'], [signer, '#signed']]) {
      await page.goto(app.url);
      await open(page, tab, title);
      await expect(page.locator('.document')).toContainText(notes);
      const urls = await page.locator('.document .extra-view img').evaluateAll(imgs => imgs.map(img => img.src));
      expect(urls.map(url => url.split(',')[1])).toEqual([blue, green].map(file => file.buffer.toString('base64')));
      await fits(page);
    }
  });

  test('本机模式不展示跨设备码，微信不可用时只复制签署邀请', async ({ owner }) => {
    await draft(owner, '虚构分享');
    const link = await issue(owner);
    await expect(owner.locator('body')).toContainText('本机');
    await expect(owner.locator('#qr')).not.toBeVisible();
    await owner.locator('#wechat').click();
    await owner.locator('#copy').click();
    expect(await owner.evaluate(() => window.copied) === link).toBe(true);
    await expect(owner.locator('.completed')).toHaveCount(0);
  });
});

test.describe('局域网邀请格式', () => {
  // 只覆盖生成邀请时的主机，服务仍监听 127.0.0.1。不会访问示例私网地址。
  test.use({ options: { lanHost: '192.168.56.2' } });

  test('扫码解码、系统分享取消及复制内容均为同一专用链接', async ({ owner }) => {
    await draft(owner, '虚构二维码');
    const link = await issue(owner);
    expect(new URL(link).hostname).toBe('192.168.56.2');
    expect(new URL(link).pathname).toBe('/sign');
    await owner.locator('#qr').click();
    const img = owner.locator('.extra-qr img');
    await expect(img).toBeVisible();
    const png = PNG.sync.read(Buffer.from((await img.getAttribute('src')).split(',')[1], 'base64'));
    const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    expect(result?.data === link).toBe(true);
    await owner.locator('.extra-qr [aria-label=关闭]').click();
    await owner.locator('#wechat').click();
    await expect(owner.locator('#shareHint')).toContainText('复制签署链接');
    await owner.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      Object.defineProperty(navigator, 'share', { value: async data => {
        window.target = data.url;
        throw new DOMException('用户取消', 'AbortError');
      } });
    });
    await owner.locator('#wechat').click();
    expect(await owner.evaluate(() => window.target) === link).toBe(true);
    await expect(owner.locator('#shareHint')).toContainText('取消');
    await expect(owner.locator('.completed')).toHaveCount(0);
    await owner.locator('#copy').click();
    expect(await owner.evaluate(() => window.copied) === link).toBe(true);
  });
});

test('AI 默认关闭不影响签约，本地替身须确认才填空白项', async ({ owner, app }) => {
  const title = '虚构候选';
  await draft(owner, title);
  await owner.locator('#notes').clear();
  await owner.locator('#ai').click();
  await owner.locator('#description').fill('制作一份蓝色样稿');
  await owner.locator('#suggest').click();
  await expect(owner.locator('.extra-ai [role=alert]')).toContainText('待接入');
  await app.restart({ aiMode: 'stub' });
  await owner.locator('#suggest').click();
  await expect(owner.locator('#suggestions')).toBeVisible();
  await expect(owner.locator('#notes')).toHaveValue('');
  await owner.locator('#applySuggestions').click();
  await expect(owner.locator('#title')).toHaveValue(title);
  await expect(owner.locator('#terms')).toHaveValue(terms);
  await expect(owner.locator('#notes')).not.toHaveValue('');
  await app.restart({ aiMode: 'off' });
  await issue(owner);
});
