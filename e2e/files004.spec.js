import { fileTask } from '../server/file-task.js';
import { test, expect, fits, portrait, landscape } from './fixtures.js';
import { issue, invitation, fill, sign, record, action } from './desk004-helpers.js';
import { PDFiumLibrary } from '@hyzyla/pdfium';
import { readFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { jpegPdf } from '../public/file-pdf.js';

test.use({options:{legacyHome:false,faceMode:'off'}});

function picture(width,height,red) {
  const data=Buffer.alloc(width*height*4,255);
  for(let y=22;y<90;y+=12)for(let x=20;x<width-20;x++) {
    const k=(y*width+x)*4;
    data[k]=red; data[k+1]=130; data[k+2]=147;
  }
  return {width,height,data};
}
const first=picture(270,190,150), second=picture(220,245,20);
const photos=[
  {name:'示意图甲.png',mimeType:'image/png',buffer:PNG.sync.write(first)},
  {name:'示意图乙.jpg',mimeType:'image/jpeg',buffer:jpeg.encode(second).data},
];
const pdf={name:'本地两页演示.pdf',mimeType:'application/pdf',
  buffer:Buffer.from(jpegPdf([first,second].map(p=>({...p,data:jpeg.encode(p).data.toString('base64')}))))};

async function start(page,app,type,count) {
  await page.goto(app.url+'/#create/'+type);
  await page.locator('#file-count').selectOption(String(count));
  await page.locator('#samplePeople').click();
  await page.locator('#file-title').fill('示意色板 · 本机演示');
  await fits(page);
}

async function move(page,mobile) {
  const zone=page.locator('[data-zone="0"]');
  await zone.scrollIntoViewIfNeeded();
  const rect=await zone.boundingBox();
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  const initial=await zone.evaluate(el=>parseFloat(el.style.left));
  if(mobile) {
    const cdp=await page.context().newCDPSession(page);
    const dispatch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    await dispatch('touchStart',{x,y});
    await dispatch('touchMove',{x:x+24,y:y-3});
    await dispatch('touchEnd');
    await cdp.detach();
  } else {
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+40,y-5,{steps:4});await page.mouse.up();
  }
  await expect.poll(()=>zone.evaluate(el=>parseFloat(el.style.left))).toBeGreaterThan(initial+1);
  return zone.evaluate(el=>el.style.left);
}

async function checkPdf(page,count) {
  const [d]=await Promise.all([page.waitForEvent('download'),page.locator('[data-file=pdf]').click()]);
  const binary=await readFile(await d.path());
  await d.delete();
  const lib=await PDFiumLibrary.init();
  const doc=await lib.loadDocument(binary);
  try {
    expect(doc.getPageCount()).toBe(2);
    let text='';
    for (const p of doc.pages()) {
      text+=p.getText();
      p.close();
    }
    expect(text).toContain('HEQIAN / LOCAL DEMO');
    for(let i=1;i<=count;i++) expect(text).toContain('#'+i);
  } finally {
    doc.destroy();
    lib.destroy();
  }
}

test('004 · 电脑两页 PDF 拖动缩放、三方独立补填与签署，下载、重启后签名不漂移',async({app,user})=>{
  const page=await user(), b=await user(), c=await user();
  await start(page,app,'file',3);
  const picker=page.locator('[data-import=picker]');
  await picker.setInputFiles({...pdf,buffer:Buffer.from('%PDF-1.4')});
  await expect(page.locator('.file-progress')).toContainText('无法读取');
  await picker.setInputFiles(pdf);
  await expect(page.locator('.file-sheet')).toHaveCount(2);
  await expect(page.locator('.file-zone')).toHaveCount(3);
  await page.locator('[data-file=delete]').click();
  await expect(page.locator('.file-zone')).toHaveCount(2);
  await page.locator('[data-file=add-0]').click();
  await page.locator('[data-target]').selectOption('0');
  await expect(page.locator('.file-sheet').first().locator('[data-role="0"]')).toHaveCount(1);
  // 新增的发起人排在最后，最初的签署方 2 仍在第二页。
  await page.locator('[data-file=plus]').click();
  const x=await move(page,false);
  await page.locator('[data-file=minus]').click();
  await expect(page.locator('[data-zone="0"]')).toHaveAttribute('data-role','1');
  await page.locator('#file-consent').check();
  await page.locator('#next').click();
  const id=await issue(page);
  const urlB=await invitation(page,1), urlC=await invitation(page,2);
  // 第一人的模拟剪贴板写入被挂起，换人后只保留第二人的结果。
  await page.evaluate(()=>{
    const gate=Promise.withResolvers();
    window.releaseCopy=gate.resolve;
    window.copyCalls=0;
    navigator.clipboard.writeText=async text=>{
      if(++window.copyCalls===1)await gate.promise;
      window.copied=text;
    };
  });
  const one=page.locator('#invite-1'), two=page.locator('#invite-2');
  await one.locator('.copy').click();
  await expect.poll(()=>page.evaluate(()=>window.copyCalls)).toBe(1);
  await two.locator('.copy').click();
  await expect(one).not.toContainText('正在复制');
  expect(await page.evaluate(()=>window.copyCalls)).toBe(1);
  await page.evaluate(()=>window.releaseCopy());
  await expect(two).toContainText('已复制');
  await expect(one).not.toContainText('已复制');
  expect(await page.evaluate(()=>window.copied)===urlC).toBe(true);
  await page.evaluate(()=>{navigator.clipboard.writeText=()=>Promise.reject(new Error('模拟拒绝'));});
  await one.locator('.copy').click();
  await expect(one).toContainText('手动复制');
  await expect(two).not.toContainText('已复制');
  expect(await one.locator('input').inputValue()===urlB).toBe(true);
  await fill(b,urlB);
  await expect(page.locator('#sign')).toHaveCount(0);
  await fill(c,urlC);
  await page.reload();
  await page.locator('[data-file=mine]').click();
  await sign(page,{check:true});
  await b.reload();
  const signed=await sign(b);
  expect(signed.status).toBe('pending');
  expect(signed.parties.filter(p=>p.signature).length).toBe(2);
  await c.reload();
  const completed=await sign(c);
  expect(completed.status).toBe('signed');
  expect(completed.actions).not.toContain('terminate');
  await expect(c.locator('[data-zone="0"]').first()).toHaveClass(/ink/);
  await checkPdf(c,3);
  await app.restart();
  for(const who of [page,b,c]) {
    await who.reload();
    await expect(who.locator('.file-zone.ink')).toHaveCount(3);
    expect(await who.locator('[data-zone="0"]').evaluate(el=>el.style.left)).toBe(x);
    const saved=await record(who,id);
    expect(saved.status).toBe('signed');
    expect(saved.content.zones.map(z=>[z.role,z.page])).toEqual([[1,1],[2,1],[0,0]]);
    expect(saved.content.sources.length).toBe(1);
    const source=Buffer.from(saved.content.sources[0].data.split(',')[1],'base64');
    expect(source.equals(pdf.buffer)).toBe(true);
  }
});

test.describe('手机图片发起',()=>{
  test.use({mobile:true});
  test('004 · 多图排序、触摸拖动、旋转和草稿重开，双方确认后下载、协商解除',async({app,user})=>{
    const page=await user(), b=await user();
    await start(page,app,'photos',2);
    await expect(page.locator('[data-import=camera]')).toHaveAttribute('capture','environment');
    await page.locator('[data-import=picker]').setInputFiles(photos);
    await expect(page.locator('.file-sheet')).toHaveCount(2);
    await page.locator('[data-page="1"] [data-file=up]').click();
    await expect(page.locator('.file-sheet').first()).toContainText('示意图乙.jpg');
    await expect(page.locator('.file-sheet').first().locator('.file-zone')).toHaveCount(2);
    await page.locator('#file-consent').check();
    const x=await move(page,true);
    await expect(page.locator('#file-consent')).not.toBeChecked();
    await page.locator('[data-target]').selectOption('1');
    await page.locator('[data-file=plus]').click();
    await page.setViewportSize(landscape);
    await fits(page);
    await page.setViewportSize(portrait);
    await fits(page);
    const zone=page.locator('[data-zone="0"]');
    expect(await zone.evaluate(el=>el.style.left)).toBe(x);
    const path=page.url();
    await page.locator('#save').click();
    await page.waitForURL('**/#folder/draft');
    await page.goto(path);
    await expect(zone).toHaveCount(1);
    expect(await zone.evaluate(el=>el.style.left)).toBe(x);
    await page.locator('#file-consent').check();
    await page.locator('#next').click();
    const id=await issue(page);
    await fill(b,await invitation(page,1));
    await page.reload();
    const a=await sign(page,{rotate:true});
    expect(a.status).toBe('pending');
    await b.reload();
    await b.locator('[data-file=mine]').click();
    const signed=await sign(b);
    expect(signed.status).toBe('signed');
    expect(signed.content.zones.map(z=>[z.role,z.page])).toEqual([[0,1],[1,0]]);
    await expect(b.locator('.file-zone.ink')).toHaveCount(2);
    await checkPdf(b,2);
    await action(b,'terminate','双方协商结束演示');
    await page.reload();
    const ended=await action(page,'approve');
    expect(ended.status).toBe('terminated');
    await app.restart();
    const saved=await record(b,id);
    expect(saved.status).toBe('terminated');
    expect(saved.content.sources.map(s=>s.name)).toEqual(['示意图乙.jpg','示意图甲.png']);
    expect(JSON.stringify(saved.parties.map(p=>p.signature))===JSON.stringify(signed.parties.map(p=>p.signature))).toBe(true);
  });
});

test('004 · 通过本机文件选择器逐个替换 Word 和工作表，确认底稿与导出原件一致',async({app,user})=>{
  const page=await user();
  await start(page,app,'file',2);
  const samples=await fileTask(new URL('../test/file-office-example.js',import.meta.url),{});
  const picker=page.locator('[data-import=picker]');
  for (const ext of ['doc','docx','xlsx']) {
    const name='演示文书.'+ext, buffer=Buffer.from(samples[ext]);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api/convert'),{timeout:60000}),
      picker.setInputFiles({name,mimeType:'application/octet-stream',buffer}),
    ]);
    expect(response.status()).toBe(200);
    await expect(page.locator('.file-sheet header span')).toHaveText(name);
    await expect(page.locator('.file-zone')).toHaveCount(2);
    await expect(page.locator('#file-consent')).not.toBeChecked();
    await page.locator('#file-consent').check();
    const image=page.locator('.file-paper img');
    await expect.poll(()=>image.evaluate(el=>el.naturalWidth)).toBeGreaterThan(500);
  }
  await page.locator('#next').click();
  await page.locator('#preview').click();
  const section=page.locator('#original');
  await expect(section.locator('.file-sheet header span')).toHaveText('演示文书.xlsx');
  await section.locator('summary').click();
  const [download]=await Promise.all([page.waitForEvent('download'),section.locator('[data-file=source-0]').click()]);
  const data=await readFile(await download.path());
  await download.delete();
  expect(data.equals(Buffer.from(samples.xlsx))).toBe(true);
});
