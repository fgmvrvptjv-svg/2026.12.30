import assert from 'node:assert/strict';
import test from 'node:test';
import { aiSuggest } from '../server/extras.js';

const samples = [
  ['2027.01.01-2027.12.31', '39000元/年'],
  ['2027-01-01 - 2027-12-31', '3500元/月'],
  ['2027.01.01至2027.12.31', '39000元/年'],
];

test('F03 · 租期后独立租金的九种写法在描述和候选中保留原文，默认仍关闭', async () => {
  for (const [dates, rent] of samples) {
    for (const gap of [' ', '   ', '\n']) {
      const description = '租期' + dates + gap + rent;
      const { fields } = await aiSuggest({ description }, 'stub');
      assert.ok(fields.terms.includes(description));
      const candidate = { title: description, notes: description, terms: description };
      const result = await aiSuggest({ description: '虚构租约' }, () => ({ fields: candidate, missing: [] }));
      assert.deepEqual(result.fields, candidate);
      await assert.rejects(aiSuggest({ description }), { code: 'AI_OFF' });
    }
  }
});

test('F03 · 日期和租金不豁免无效日期、异常数字、夹带敏感资料的描述或候选', async () => {
  const dates = samples[0][0];
  const normal = dates + ' 39000元/年';
  const invalid = [
    '2027.01.01-2027.02.29 39000元/年', '2027.13.01至2027.12.31 3500元/月',
    dates + '39000元/年', dates + ' ' + '1'.repeat(11) + '元/月',
    dates + '\n' + '0'.repeat(17) + 'X', dates + ' 100 0000 0000元/年',
    dates + '   100-0000-0000元/月', dates + ' １００ ００００ ００００元/月',
    ...['0'.repeat(18), '1'.repeat(11), '证件号', '手机号', '人脸', '签名',
      'data:image/png;base64,AAAA'].map(value => normal + '\n' + value),
  ];
  for (const description of invalid) {
    await assert.rejects(aiSuggest({ description }, 'stub'), { code: 'AI_INPUT' });
    const provider = () => ({ fields: { notes: description }, missing: [] });
    await assert.rejects(aiSuggest({ description: normal }, provider), { code: 'AI_RESULT' });
  }
});
