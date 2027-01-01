import { test, expect } from './fixtures.js';
import { submit } from './desk004-helpers.js';

test.use({ options:{legacyHome:false,faceMode:'off'} });

test('个人版 · 切换回第一个角色后刷新，保留旧角色草稿且不混入新页面',async({owner})=>{
  await owner.locator('.common a.lease').click();
  await owner.locator('#begin').click();
  await owner.locator('[data-role="1"]').click();
  await owner.locator('#samplePeople').click();
  const previous=owner.url();
  await owner.locator('[data-role="0"]').click();
  await owner.getByText('保留原稿',{exact:true}).click();
  await expect(owner.locator('[data-role="0"]')).toHaveAttribute('aria-pressed','true');
  expect(owner.url()!==previous).toBe(true);
  await owner.reload();
  await expect(owner.locator('[data-role="0"]')).toHaveAttribute('aria-pressed','true');
  await expect(owner.locator('[data-person="0"] [data-k="name"]')).toHaveValue('');
  await owner.goto(previous);
  await expect(owner.locator('[data-role="1"]')).toHaveAttribute('aria-pressed','true');
  await expect(owner.locator('[data-person="1"] [data-k="name"]')).not.toHaveValue('');
});

for (const stage of ['prepare','issue']) {
  test('个人版 · 新标签更正并发起后回执丢失，旧标签 '+stage+' 只打开已发原件',async({owner})=>{
    await owner.locator('.common a.sale').click();
    await owner.locator('#begin').click();
    await owner.locator('#samplePeople').click();
    await owner.locator('#demo').click();
    const name='[data-person="0"] [data-k="name"]';
    await owner.locator(name).fill('示例小雨');
    const address=owner.url();
    await owner.locator('#next').click();
    if(stage==='issue'){
      await submit(owner,'prepare',owner.locator('#preview'));
      await owner.locator('#read').check();
    }
    const other=await owner.context().newPage();
    await other.goto(address);
    await expect(other.locator(name)).toHaveValue('示例小雨');
    await other.locator(name).fill('示例小宇');
    await other.locator('#next').click();
    await submit(other,'prepare',other.locator('#preview'));
    let issued;
    await other.route('**/api/flow',async route=>{
      if(route.request().postDataJSON().op!=='issue')return route.continue();
      const response=await route.fetch();
      issued=(await response.json()).id;
      await route.abort();
    });
    await other.locator('#read').check();
    await other.locator('#issue').click();
    await expect(other.locator('#resolve')).toBeVisible();
    expect(Boolean(issued)).toBe(true);
    await owner.locator(stage==='issue'?'#issue':'#preview').click();
    for(const p of [owner,other]){
      await p.waitForURL(url=>url.hash==='#view/'+issued);
      await expect(p.locator('#original')).toContainText('示例小宇');
      await expect(p.locator('#work')).toHaveCount(0);
    }
    await owner.goto(address);
    await owner.waitForURL(url=>url.hash==='#view/'+issued);
    const count=await owner.evaluate(async()=>(await (await import('/desk-kit.js')).flow('list')).contracts.length);
    expect(count).toBe(1);
  });
}
