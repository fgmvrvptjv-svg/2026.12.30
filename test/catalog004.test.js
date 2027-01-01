import assert from 'node:assert/strict';
import test from 'node:test';
import {
  catalog, newDocument, validateDocument, fillExample, roleNames, rentalArticles,
  summaryRows, totalEntries, displayValue, visible,
} from '../public/catalog.js';
import { documentPaper } from '../public/catalog-ui.js';
import { mask } from '../public/templates.js';

const people = [{ name:'虚构甲' },{ name:'虚构乙' }];

test('个人版 18 + 3 种模板各有角色、字段、正文、摘要和完成规则', () => {
  const fields = {
    loan:'plan', receipt:'reason', lease:'mortgage', sale:'goods', service:'output',
    accident:'facts', parttime:'hours', license:'works', cleaning:'checklist', shop:'equipment',
    goods:'items', parking:'bay', decoration:'installments', gift:'condition', statement:'entries',
    simple:'subject', pet:'care', pasture:'plot', general:'dutyA', custom:'terms', complaint:null,
  };
  assert.equal(catalog.length,21);
  assert.deepEqual(catalog.map(t => t.type).sort(),Object.keys(fields).sort());
  for (const { type,sections } of catalog) {
    const sample = newDocument(type,true);
    const html = documentPaper(sample,people);
    assert.doesNotMatch(html,/undefined|NaN/);
    if (type === 'complaint') {
      assert.match(html,/文书草稿，供核对/);
      assert.doesNotMatch(html,/签字|签名处/);
      assert.throws(() => validateDocument(sample),/模板/);
      continue;
    }
    assert.deepEqual(validateDocument(sample),sample);
    assert.deepEqual(validateDocument(fillExample(newDocument(type))).type,type);
    assert.throws(() => validateDocument(newDocument(type)),/请/);
    assert.ok(Object.hasOwn(sample.values,fields[type]));
    const [a,b] = roleNames(type);
    assert.ok(html.includes(a + '签字'));
    assert.equal(html.includes(b + '签字'),type !== 'receipt');
    assert.equal((html.match(/签名处/g) || []).length,type === 'receipt' ? 1 : 2);
    const rows = summaryRows(sample);
    for (const section of sections) {
      for (const field of section.fields) {
        const value = sample.values[field.key];
        if (visible(field,sample.values) && value) {
          assert.ok(rows.some(row => row.key === field.key && row.step === section.step
            && row.value === displayValue(field,value)),type + ' ' + field.key);
        }
        if (field.optional || !visible(field,sample.values)) continue;
        const missing = structuredClone(sample);
        delete missing.values[field.key];
        assert.throws(() => validateDocument(missing),error => error.field === field.key && error.step === section.step);
      }
    }
    sample.values.terms = '手动修改' + type + '。';
    assert.ok(documentPaper(validateDocument(sample)).includes(sample.values.terms));
  }
});

test('租赁三步、15 条正文和独立计价及支付周期，费用与手改内容不被示例覆盖', () => {
  const d = newDocument('lease',true);
  Object.assign(d.values,{ terms:'交还物品时核对清单。',paymentPeriod:'year',room:'演示 6 室',waterFee:'房东',gasFee:'租客' });
  for (const [period,value,word] of [['month','3500','月'],['quarter','10200','季度'],['year','39000','年'],['month','3500','月']]) {
    Object.assign(d.values,{ period,amount:'' });
    fillExample(d);
    assert.equal(d.values.amount,value);
    assert.equal(d.values.deposit,'3500');
    assert.equal(d.values.paymentPeriod,'year');
    const articles = rentalArticles(validateDocument(d).values);
    assert.equal(articles.length,15);
    assert.ok(articles[2].parts[0].startsWith('每' + word + '租金'));
    const html = documentPaper(d,people);
    assert.match(html,/第十五条/);
    assert.match(html,/按年支付/);
    assert.match(html,/交还物品时核对清单/);
    assert.match(html,/水费由房东承担.*燃气费由租客承担/);
    assert.match(html,/演示 6 室/);
  }
  for (const [key,value,step] of [['area','-2',0],['period','day',1],['paymentPeriod','other',1],
    ['endDate','2027-02-29',1],['returnDate','2026-01-01',1],['allowSublet','未知约定',2]]) {
    const copy = structuredClone(d);
    copy.values[key] = value;
    assert.throws(() => validateDocument(copy),error => error.field === key && error.step === step);
  }
});

test('借条、收据分别使用业务角色，两位小数、零利率与收款人唯一落款', () => {
  assert.deepEqual(roleNames('loan'),['出借人','借款人']);
  assert.deepEqual(roleNames('receipt'),['收款人','付款人']);
  for (const type of ['loan','receipt']) {
    const d = newDocument(type,true);
    const html = documentPaper(d,people,{ signatures:['示例笔迹甲','示例笔迹乙'] });
    assert.match(html,/10,000\.35/);
    assert.match(html,/壹万元叁角伍分/);
    assert.match(html,/示例笔迹甲/);
    if (type === 'loan') {
      assert.match(html,/借款人 <strong>虚构乙.*向出借人 <strong>虚构甲/);
      assert.match(html,/年利率为 0%/);
      assert.match(html,/示例笔迹乙/);
    } else {
      assert.match(html,/付款人.*虚构乙.*收款人.*虚构甲/s);
      assert.doesNotMatch(html,/付款人签字|示例笔迹乙/);
    }
    d.values.amount = '0.03';
    assert.match(documentPaper(validateDocument(d)),/零元叁分/);
    for (const value of ['0','-1','0.001','12.','1e3','12345678901']) {
      d.values.amount = value;
      assert.throws(() => validateDocument(d),error => error.field === 'amount');
    }
  }
});

test('明细逐行核对日期、事项、金额与合计，收据可选明细，简易对账单禁用明细', () => {
  const d = newDocument('statement',true);
  assert.equal(totalEntries(d.values.entries),'196.25');
  const [first,second] = d.values.entries;
  first.amount = '0.10';
  second.amount = '0.20';
  assert.equal(totalEntries(d.values.entries),'0.30');
  assert.throws(() => validateDocument(d),/合计不一致/);
  d.values.amount = '0.3';
  assert.match(documentPaper(validateDocument(d)),/叁角整/);
  assert.throws(() => validateDocument({ ...d,type:'simple' }),/字段/);
  const receipt = newDocument('receipt',true);
  Object.assign(receipt.values,{ itemized:'是',entries:d.values.entries,amount:'0.30' });
  assert.ok(documentPaper(validateDocument(receipt)).includes(first.item));
  for (const [key,value] of [['date','2026-12-31'],['item',' '],['amount','-1'],['amount','1.001']]) {
    const copy = structuredClone(d);
    copy.values.entries[1][key] = value;
    assert.throws(() => validateDocument(copy),err => err.field === 'entries-1-' + key);
  }
  first.amount = '9999999999.99';
  assert.throws(() => validateDocument(d),/合计超出/);
  d.values.entries = [];
  assert.throws(() => validateDocument(d),/明细/);
});

test('关闭可选信息后编辑值仍可恢复，签发快照、确认信息与正文只保留展示项', () => {
  for (const [type,toggle,key] of [['lease','furnished','facilities'],['lease','renovationAllowed','ownership'],['loan','extended','overdue']]) {
    const d = newDocument(type,true);
    const value = d.values[key];
    assert.ok(value);
    assert.ok(documentPaper(d).includes(value));
    d.values[toggle] = '否';
    const clean = validateDocument(d);
    assert.equal(clean.values[key],'');
    assert.equal(d.values[key],value);
    assert.equal(summaryRows(d).some(row => row.key === key),false);
    assert.equal(documentPaper(d),documentPaper(clean));
    assert.equal(documentPaper(clean).includes(value),false);
    d.values[toggle] = '是';
    assert.equal(validateDocument(d).values[key],value);
  }
});

test('空白合同仅正文和标题必填，脱敏、保留首尾换行、原样显示标签，禁止混入其他模板字段', () => {
  const d = newDocument('custom');
  assert.equal(d.title,'');
  assert.deepEqual(d.values,{ terms:'' });
  d.title = '演示自由起草';
  d.values.terms = '\n<示例标签>\n'.repeat(10);
  d.notes = '示例备注';
  const person = { name:'虚构演示',phone:'1' + '0'.repeat(10),idCard:'0'.repeat(17) + 'x' };
  const html = documentPaper(validateDocument(d),[person]);
  assert.ok(html.includes(mask(person.phone)) && !html.includes(person.phone));
  assert.ok(html.includes(mask(person.idCard.toUpperCase())) && !html.includes(person.idCard));
  assert.ok(html.includes('\n&lt;示例标签&gt;\n'));
  assert.ok(html.includes(d.notes));
  assert.throws(() => validateDocument({ ...d,edition:2 }),/版本/);
  assert.throws(() => validateDocument({ ...d,values:{ ...d.values,deposit:'1' } }),/字段/);
  d.values.terms = '长'.repeat(10001);
  assert.throws(() => validateDocument(d),/10000/);
});
