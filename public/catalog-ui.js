import {
  template, visible, emptyEntry, totalEntries, entryLimit, validateStep, displayValue, rentalArticles,
} from './catalog.js';
import { payments, periods, upperMoney, money, mask } from './templates.js';

const entities = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
const esc = value => String(value ?? '').replace(/[&<>"']/g,c => entities[c]);
const show = value => esc(value || '________');
const upper = value => upperMoney(value) || '________';
const titleField = { key:'title',kind:'text',label:'文书标题',placeholder:'请填写合同或文书名称' };

function row(field,value) {
  const { key,kind,label,optional,choices,unit,placeholder } = field;
  const shared = `id="doc-${key}" aria-describedby="err-${key}" name="${key}" ${optional ? '' : 'required'}`;
  const hint = `placeholder="${esc(placeholder || (optional ? '选填' : '请填写'))}"`;
  let control;
  if (kind === 'select') {
    const options = Array.isArray(choices) ? choices.map(name => [name,name]) : Object.entries(choices);
    control = `<select ${shared}><option value="" disabled ${value ? '' : 'selected'}>请选择</option>
      ${options.map(([id,name]) => `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(name)}</option>`).join('')}
      </select>`;
  } else if (kind === 'switch') {
    control = `<input name="${key}" id="doc-${key}" type="checkbox" role="switch" ${value === '是' ? 'checked' : ''}>`;
  } else if (kind === 'paragraph') {
    control = `<textarea ${shared} ${hint} rows="${key === 'terms' ? 5 : 2}"></textarea>`;
  } else {
    const attrs = kind === 'date' ? 'type="date"' : ['area','money','rate'].includes(kind) ? 'inputmode="decimal"' : '';
    control = `<input ${shared} ${hint} ${attrs} value="${esc(value)}">`;
  }
  return `<div class="cat-unit" data-unit="${key}">
    <div class="cat-row cat-${kind}"><label for="doc-${key}">${label}</label>${control}${unit ? `<span>${unit}</span>` : ''}</div>
    <small id="err-${key}" class="cat-error" role="alert" hidden></small>
    ${kind === 'paragraph' && field.limit ? `<small class="cat-count" data-for="${key}"></small>` : ''}
    ${key === 'amount' ? '<small data-cash aria-live="polite"></small>' : ''}
    ${key === 'period' ? '<small data-period aria-live="polite"></small>' : ''}
  </div>`;
}

function renderEntries(root,values) {
  const host = root.querySelector('[data-unit="entries"]');
  if (!host) return;
  host.innerHTML = `${values.entries.map(({date,item,amount},i) =>
    `<section class="cat-entry">
      <div><b>明细 ${i+1}</b><button type="button" data-delete="${i}" aria-label="删除明细 ${i+1}">删除</button></div>
      ${row({ key:`entries-${i}-date`,kind:'date',label:'发生日期' },date)}
      ${row({ key:`entries-${i}-item`,kind:'text',label:'明细事项' },item)}
      ${row({ key:`entries-${i}-amount`,kind:'money',label:'金额',unit:'元' },amount)}
    </section>`).join('')}
    <small id="err-entries" class="cat-error" role="alert" hidden></small>
    <div class="cat-total"><button type="button" id="doc-entries" data-add>＋ 添加明细</button>
    <span>合计 <b data-total></b></span></div>
    <small>请核对明细合计与${values.itemized ? '收款金额' : '确认合计'}，两项金额应相同。</small>`;
}

export function mountFields(element,content,step = 0,onChange = () => {}) {
  const { type,values } = content;
  const sections = template(type).sections.filter(section => section.step === step);
  const fields = sections.flatMap(section => section.fields);
  const risks = {
    loan:'合签只记录约定，不提供借款服务。请核对借还方向及实际到账情况，签字不代表已放款或结清。',
    receipt:'请核对实际付款情况。仅收款人签名，付款人确认领取无需签字。',
  };
  element.innerHTML = `<div class="catalog-fields">
    ${risks[type] ? `<p class="cat-risk">${risks[type]}</p>` : ''}
    ${sections.map(({title,fields},i) => `<section class="cat-section">
      <h3>${title}</h3>
      ${!step && !i ? row(titleField,content.title) : ''}
      ${fields.map(field => field.kind === 'entries' ? '<div class="cat-unit" data-unit="entries"></div>'
        : row(field,values[field.key])).join('')}
    </section>`).join('')}
    <p class="cat-risk" role="status" data-review hidden>已保留手改条款，请核对其中的金额、时间和其他约定。</p>
  </div>`;
  const root = element.firstElementChild;
  const control = key => root.querySelector('#doc-' + key);
  for (const field of fields) {
    if (field.kind === 'paragraph') control(field.key).value = values[field.key];
  }
  function focus(key) {
    const input = control(key);
    if (!input) return;
    input.focus({ preventScroll:true });
    input.scrollIntoView({ block:'center' });
  }
  function errorAt(key,message) {
    const hint = root.querySelector('#err-' + key);
    if (!hint) return;
    hint.hidden = !message;
    hint.textContent = message;
    if (message) control(key).setAttribute('aria-invalid','true');
    else control(key).removeAttribute('aria-invalid');
  }
  function update(key = '') {
    for (const field of fields) {
      if (field.when) root.querySelector('[data-unit="' + field.key + '"]').hidden = !visible(field,values);
    }
    for (const count of root.querySelectorAll('[data-for]')) {
      const field = fields.find(f => f.key === count.dataset.for);
      count.textContent = values[field.key].length + ' / ' + field.limit;
    }
    const total = root.querySelector('[data-total]');
    if (total) total.textContent = (totalEntries(values.entries) || '待填写') + ' 元';
    const upperText = root.querySelector('[data-cash]');
    if (upperText) {
      const valid = upperMoney(values.amount) && Number(values.amount) > 0;
      upperText.hidden = !['loan','receipt','statement','simple'].includes(type);
      upperText.classList.toggle('cat-error',Boolean(values.amount && !valid));
      upperText.textContent = !values.amount ? '填写金额后自动生成大写' :
        valid ? '人民币大写　' + upperMoney(values.amount) : '金额须大于零，整数最多 10 位，小数最多 2 位。';
    }
    const rent = root.querySelector('[data-period]');
    if (rent) {
      rent.textContent = values.amount
        ? `${periods[values.period][0]} ${money(values.amount)} 元，${payments[values.paymentPeriod]}。`
        : '各计价单位独立填写，切换后请重新输入整期租金。';
    }
    if (['period','paymentPeriod','amount','deposit','startDate','endDate','rate','receiptDate','extended',
      'renovationAllowed','allowSublet','paymentMethod','paymentTime','furnished','deliveryDate','returnDate'].includes(key)
      && Object.values(values).some(value => typeof value === 'string' && value.length > 12)) {
      root.querySelector('[data-review]').hidden = false;
    }
    if (key) onChange(key);
  }
  renderEntries(root,values);
  root.oninput = ({target}) => {
    const { name:key } = target;
    if (!key) return;
    const value = target.type === 'checkbox' ? (target.checked ? '是' : '否') : target.value;
    errorAt(key,'');
    if (key.startsWith('entries-')) {
      const [,index,part] = key.split('-');
      values.entries[index][part] = value;
      errorAt('amount','');
    } else if (key === 'title') content.title = value;
    else {
      if (key === 'period' && values.period !== value) {
        values.amount = control('amount').value = '';
        errorAt('amount','');
        focus('amount');
      }
      values[key] = value;
      if (key === 'itemized' && value === '是' && !values.entries.length) {
        values.entries = [emptyEntry()];
        renderEntries(root,values);
      }
    }
    update(key);
  };
  root.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const add = button.hasAttribute('data-add');
    if (add && values.entries.length >= entryLimit) return errorAt('entries','每份最多 40 行。');
    if (add) values.entries.push(emptyEntry());
    else if (button.hasAttribute('data-delete')) values.entries.splice(Number(button.dataset.delete),1);
    else return;
    renderEntries(root,values);
    errorAt('amount','');
    update('entries');
    if (add) focus('entries-' + (values.entries.length - 1) + '-date');
    else focus('entries');
  };
  update();
  return {
    focus,
    validate() {
      try { validateStep(content,step); return true; }
      catch (error) {
        if (!error.field || !control(error.field)) throw error;
        errorAt(error.field,error.message);
        focus(error.field);
        return false;
      }
    },
  };
}

function identity(label,person) {
  const id = person?.idCard?.toUpperCase();
  return `<div class="cat-person"><strong>${label}</strong><div>${show(person?.name)}
    <small>${person ? '手机　' + show(mask(person.phone)) + '　' + esc(person.idType || '证件号') + '　' + show(mask(id))
      : '待本人补充'}</small></div></div>`;
}

function entries(values) {
  return `<div class="cat-ledger">
    <div><b>日期</b><b>明细事项</b><b>金额（元）</b></div>
    ${values.entries.map(item => `<div><span>${show(item.date)}</span><span>${show(item.item)}</span>
      <span>${esc(money(item.amount))}</span></div>`).join('')}
    <div><b>合计</b><span></span><b>${esc(money(totalEntries(values.entries)))}</b></div></div>`;
}

function receipt(d,parties) {
  const facts = list => `<dl>${list.map(([k,v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  function person(label,p) {
    return `<h3>${label}</h3>${facts([
      ['姓名',show(p?.name)],['证件类型',show(p?.idType)],['证件号',show(mask(p?.idCard?.toUpperCase()))],
      ['手机号',show(mask(p?.phone))],
    ])}`;
  }
  return `${person('付款人',parties[1])}${person('收款人',parties[0])}
    <h3>收款信息</h3>${facts([
      ['收款事由',show(d.reason)],['收款日期',show(d.receiptDate)],
      ['金额（小写）','<strong>￥' + esc(money(d.amount)) + '</strong>'],
      ['金额（大写）','<strong>人民币 ' + upper(d.amount) + '</strong>'],
      ['款项说明',esc(d.terms || '无')],
    ])}${d.itemized === '是' ? entries(d) : ''}`;
}

function loan(d,parties) {
  const lender = show(parties[0]?.name), borrower = show(parties[1]?.name);
  return `<div class="cat-loan">
    <p>借款人 <strong>${borrower}</strong> 因${show(d.purpose)}，向出借人 <strong>${lender}</strong> 借款人民币 <strong>${esc(money(d.amount))} 元</strong>（大写　<strong>${upper(d.amount)}</strong>），年利率为 ${show(d.rate)}%。</p>
    <p>双方约定，出借人于 <strong>${show(d.startDate)}</strong> 以${show(d.paymentMethod)}方式交付上述借款。到期日为 <strong>${show(d.endDate)}</strong>。</p>
    <p>借款人 <strong>${borrower}</strong> 以${show(d.repayment)}方式向出借人 <strong>${lender}</strong> 偿还借款。</p>
    <p>还款计划　${show(d.plan)}</p>
    ${d.extended === '是' && d.lateRate ? `<p>逾期年利率为 ${show(d.lateRate)}%。</p>` : ''}
    ${d.extended === '是' && d.overdue ? `<p>逾期处理　${show(d.overdue)}</p>` : ''}
    <p>争议解决　${show(d.dispute)}</p>
    ${d.terms ? `<p>补充约定　${show(d.terms)}</p>` : ''}
    <small>签字不代表款项已交付或还清，请另行核对交易记录。</small>
  </div>`;
}

function articles(type,d) {
  if (type === 'lease') {
    return rentalArticles(d).map(({heading,parts},i) => `<section>
      <h3>${esc(heading)}</h3>
      ${parts.map((part,j) => `<p>${i+1}.${j+1}　${show(part)}</p>`).join('')}
    </section>`).join('');
  }
  if (type === 'custom') return `<div class="cat-copy">${show(d.terms)}</div>`;
  return template(type).sections.map(({title,fields},i) => `<section>
    <h3>第${'一二三四五六'[i]}条　${title}</h3>
    ${fields.map(field => {
      if (field.kind === 'entries') return entries(d);
      const value = displayValue(field,d[field.key]);
      const extra = field.key === 'amount' && ['statement','simple'].includes(type)
        ? '（大写　' + upper(d.amount) + '）' : '';
      return `<p>${field.key === 'terms' ? '' : field.label + '　'}${show(value)}${extra}</p>`;
    }).join('')}
  </section>`).join('');
}

function complaintPreview() {
  return `<small>文书草稿，供核对</small>
    <h3>原告</h3><p>姓名、身份资料及联系地址　________</p>
    <h3>被告</h3><p>姓名、身份资料及联系地址　________（不详可留空）</p>
    <h3>诉讼请求</h3><p>1. ________</p>
    <h3>事实与理由</h3><p>________</p>
    <h3>证据和来源</h3><p>1. ________　来源　________</p>
    <p>此致<br>________ 人民法院</p><p class="cat-declarant">具状人　________<br>日期　________</p>`;
}

// parties、signatures 均按业务角色下标排列。签名参数只供调用方插入自建画布标记。
export function documentPaper(content,parties = [],options = {}) {
  const { type,title,values:d,notes,images } = content;
  const { name,roles } = template(type);
  let body;
  if (type === 'complaint') body = complaintPreview();
  else {
    const one = type === 'receipt';
    const identityBlock = roles.map((role,i) => identity(role,parties[i])).join('');
    const main = one ? receipt(d,parties) : identityBlock + (type === 'loan' ? loan(d,parties) : articles(type,d));
    const attachments = images.length ? `<h3>图片附件</h3><div class="cat-pictures">
      ${images.map((url,i) => `<button class="extra-view" type="button" aria-label="放大图片 ${i+1}">
        <img src="${esc(url)}" alt="合同附件 ${i+1}"></button>`).join('')}</div>` : '';
    const signatures = (one ? roles.slice(0,1) : roles).map((role,i) =>
      `<div><b>${role}签字</b><div>${options.signatures?.[i] || '<span>签名处</span>'}</div></div>`).join('');
    body = `${main}
      ${notes || one ? '<h3>备注</h3><p>' + esc(notes || '无') + '</p>' : ''}
      ${attachments}
      <div class="cat-signatures">${signatures}</div>`;
  }
  return `<article class="catalog-paper" data-type="${type}"><h2>${esc(title || name)}</h2>${body}</article>`;
}
