import { expect, fits, write } from './fixtures.js';

// 所有办理动作都由页面点击触发，按本次操作等回执，不把轮询当作签字成功。
export async function submit(page, op, button) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/flow') && r.request().postDataJSON()?.op === op),
    button.click(),
  ]);
  const data = await response.json();
  expect(response.status(), op + ' ' + (data.code || '')).toBe(200);
  return data;
}

export async function issue(page) {
  await submit(page,'prepare',page.locator('#preview'));
  return confirmIssue(page);
}

export async function confirmIssue(page) {
  await expect(page.locator('#original')).toBeVisible();
  await fits(page);
  await page.locator('#read').check();
  const { id,parties,status } = await submit(page,'issue',page.locator('#issue'));
  expect(status).toBe('pending');
  expect(parties.every(p => !p.signedAt && !p.signature)).toBe(true);
  await page.waitForURL(url => url.hash === '#view/' + id);
  await expect(page.locator('.status').first()).toBeVisible();
  await fits(page);
  return id;
}

export async function invitation(page,index) {
  const field = page.locator('[data-link="' + index + '"]');
  await expect(field).toBeVisible();
  const url = await field.inputValue();
  expect(url.startsWith(new URL(page.url()).origin + '/#join/') && new URL(url).hash.length === 49).toBe(true);
  return url;
}

export async function fill(page,url,{ prefilled = false } = {}) {
  await page.goto(url);
  await expect(page.locator('#confirmFill')).toBeVisible();
  await fits(page);
  if (!prefilled) await page.locator('.use-sample').click();
  const data = await submit(page,'fill',page.locator('#confirmFill'));
  expect(data.parties[data.me].confirmed).toBe(true);
  await expect(page.locator('#original')).toBeVisible();
  await fits(page);
  return data;
}

export async function sign(page,options = {}) {
  await page.locator('#agree').check();
  await write(page,options);
  const signed = await submit(page,'sign',page.locator('#sign'));
  expect(Boolean(signed.parties[signed.me].signature)).toBe(true);
  await expect(page.locator('#sign')).toHaveCount(0);
  await fits(page);
  return signed;
}

export async function action(page,op,reason = '') {
  await page.locator('[data-op="' + op + '"]').click();
  const panel = page.locator('dialog[open]');
  await expect(panel).toBeVisible();
  if (reason) await panel.locator('[name="reason"]').fill(reason);
  const data = await submit(page,op,panel.locator('.solid'));
  await expect(panel).toHaveCount(0);
  await fits(page);
  return data;
}

export async function refresh(page) {
  return submit(page,'get',page.locator('#refresh'));
}

// 补查本人的持久化结果。只读，不在错误输出中打印邀请、签名或完整身份。
export async function record(page,id) {
  return page.evaluate(async id => (await import('/ui.js')).api('flow',{ op:'get',id }),id);
}
