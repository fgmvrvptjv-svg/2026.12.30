import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import jsQR from 'jsqr';
import { aiSuggest } from '../server/extras.js';
import { createApp } from '../server.js';

async function launch(t, options = {}) {
  const server = createApp({ dbPath: ':memory:', lanHost: '', aiMode: 'off', ...options });
  // 不对局域网监听。只按配置生成邀请地址，二维码解码不打开该地址。
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const owner = randomBytes(32).toString('base64url');
  return async (path, body, status = 200, actor = owner) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Actor': actor },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, path + ' ' + (result.code || ''));
    return result;
  };
}

const image = (type, bytes) => 'data:image/' + type + ';base64,' + bytes.toString('base64');

test('图片上传接口校验 PNG/JPEG 内容、类型、数量和大小', async t => {
  const post = await launch(t);
  const square = { width: 8, height: 8, data: Buffer.alloc(8 * 8 * 4, 255) };
  const png = image('png', PNG.sync.write(square));
  const jpg = image('jpeg', jpeg.encode(square).data);
  const result = await post('images', { images: [png, jpg, png, jpg] });
  assert.equal(result.ok, true);
  const invalid = [null, [null], [png, jpg, png, jpg, png], [png.replace('png', 'jpeg')],
    [image('gif', Buffer.from('GIF'))], [image('png', Buffer.alloc(1024 * 1024 + 1))],
    [image('jpeg', Buffer.from('invalid image'))], [png.slice(0, -8)], [jpg + '!']];
  for (const images of invalid) {
    const result = await post('images', { images }, 400);
    assert.equal(result.code, 'INVALID_IMAGE');
  }
});

test('默认关闭 AI 和跨设备制码，拒绝无关字段、敏感描述和超长输入', async t => {
  const post = await launch(t);
  assert.equal((await post('qr', { url: '' }, 400)).code, 'NO_LAN');
  const description = '虚构包装项目，分两期交付';
  assert.equal((await post('ai', { description }, 503)).code, 'AI_OFF');
  for (const body of [{ description, images: [] }, { description, name: '虚构示例' },
    { description: '请读取签名' }, { description: '１ ０００ ０００ ００００' },
    { description: ' ' }, { description: '甲'.repeat(1001) }]) {
    assert.equal((await post('ai', body, 400)).code, 'AI_INPUT');
  }
});

test('AI 本地替身只返回候选，提供方异常、超时与不合规结果均明确失败', async t => {
  const post = await launch(t, { aiMode: 'stub' });
  const body = { description: '虚构服务说明' };
  const { fields, missing } = await post('ai', body);
  assert.deepEqual(Object.keys(fields).sort(), ['notes', 'terms', 'title']);
  assert.ok(fields.terms.includes(body.description));
  assert.deepEqual(missing, ['amount', 'startDate', 'endDate']);
  await assert.rejects(aiSuggest(body, () => { throw new Error('failure'); }), { code: 'AI_FAILED' });
  await assert.rejects(aiSuggest(body, () => new Promise(() => {}), 10), { code: 'AI_TIMEOUT' });
  for (const invalid of [{ phone: '不可生成' }, { notes: '请上传人脸' }]) {
    await assert.rejects(aiSuggest(body, () => ({ fields: invalid, missing: [] })), { code: 'AI_RESULT' });
  }
});

test('局域网演示的已锁定邀请在本地制码，解码结果一致，非发起人和过期邀请不能制码', async t => {
  let now = Date.now();
  const post = await launch(t, { lanHost: '192.168.50.1', now: () => now, linkTtlSeconds: 10 });
  const draftId = 'qr-test-draft';
  const identity = { name: '虚构甲方', phone: '1' + '0'.repeat(10), idCard: '0'.repeat(17) + 'X' };
  await post('draft', { draftId, identity, requireFace: false });
  const content = { type: 'general', title: '演示合同', startDate: '2027-01-01', endDate: '2027-02-01',
    amount: '100', terms: '虚构示例', notes: '', images: [] };
  const { previewId } = await post('preview', { draftId, content });
  const { url } = await post('issue', { draftId, previewId, signature: [[[0, 0], [0.5, 0.5]]] });
  assert.ok(url.startsWith('http://192.168.50.1:'));
  const { image } = await post('qr', { url });
  const png = PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'));
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(decoded?.data === url, '解码结果须与邀请完全相同');
  await post('qr', { url }, 404, randomBytes(32).toString('base64url'));
  now += 10_000;
  await post('qr', { url }, 410);
});
