import { $, esc, icon, toast } from './ui.js';
import { groups, loanRole, periods, payments, upperMoney, validateTemplate, listLimit } from './templates.js';
import { rentClause } from './paper.js';

function selectField({ key,label,choices,optional },value) {
  const entries = Array.isArray(choices) ? choices.map(name => [name,name]) : Object.entries(choices);
  return `<label class="field">${label}
    <select id="${key}" ${optional ? '' : 'required'}>
      ${value ? '' : '<option value="">请选择</option>'}
      ${entries.map(([id,name]) => `<option value="${esc(id)}" ${value === id ? 'selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>`;
}

export function roleField(d) {
  return d.type === 'loan' ? selectField(loanRole,d.ownerRole) : '';
}

function rentFields(d) {
  return `<div class="rent">
    <button type="button" id="period" aria-expanded="false" aria-controls="choices">
      ${periods[d.period][0]} ${icon('down')}</button>
    <div id="choices" hidden>${Object.entries(periods).map(([key,[label]]) =>
      `<button type="button" data-period="${key}" aria-pressed="${key === d.period}">${label}
      ${key === d.period ? icon('check') : ''}</button>`).join('')}</div>
    <div class="unit"><input id="amount" required inputmode="decimal" aria-label="每期租金"
      value="${esc(d.amount)}" placeholder="整期金额">元</div>
  </div>`;
}

function choosePeriod(d,changed) {
  const choices = $('#choices');
  function toggle(show) {
    choices.hidden = !show;
    $('#period').setAttribute('aria-expanded',String(show));
  }
  $('#period').onclick = () => toggle(choices.hidden);
  choices.onclick = event => {
    const key = event.target.closest('[data-period]')?.dataset.period;
    toggle(false);
    if (!key || key === d.period) return;
    const hadAmount = Boolean(d.amount);
    d.period = key;
    d.amount = $('#amount').value = '';
    $('#period').innerHTML = periods[key][0] + icon('down');
    for (const option of choices.children) {
      const selected = option.dataset.period === key;
      option.setAttribute('aria-pressed',String(selected));
      option.innerHTML = periods[option.dataset.period][0] + (selected ? icon('check') : '');
    }
    if (hadAmount) toast('已切换周期，请重新填写本期完整租金');
    changed('period');
    $('#amount').focus();
  };
  $('.rent').onkeydown = event => { if (event.key === 'Escape') toggle(false); };
  $('.rent').onfocusout = event => { if (!$('.rent').contains(event.relatedTarget)) toggle(false); };
}

function listField({ key,label }) {
  const id = key === 'requests' ? 'addRequest' : 'addEvidence';
  return `<div id="${key}" class="list-fields"></div>
    <button type="button" class="text add-row" data-add="${key}" id="${id}">＋ 添加${label}</button>`;
}

function renderList(key,items) {
  const requests = key === 'requests';
  const host = $('#' + key);
  host.innerHTML = items.map((_,index) => `<div class="repeat-item">
    <div class="row"><b>${requests ? '请求' : '证据'} ${index + 1}</b>
      <button class="text" type="button" data-remove="${key}" data-index="${index}">删除</button></div>
    <textarea rows="2" id="${key}-${index}${requests ? '' : '-item'}" aria-label="${requests ? '诉讼请求' : '证据内容'} ${index + 1}"
      placeholder="${requests ? '列明具体请求及涉及的金额等' : '名称与证明事项'}"></textarea>
    ${requests ? '' : `<label class="field">来源<input id="evidence-${index}-source" placeholder="不详可留空"></label>`}
  </div>`).join('');
  items.forEach((item,i) => {
    if (requests) $('#requests-' + i).value = item;
    else {
      $('#evidence-' + i + '-item').value = item.item;
      $('#evidence-' + i + '-source').value = item.source;
    }
  });
}

function control(d,item) {
  const { key,kind,optional } = item;
  const label = key === 'title' && ['receipt','loan','complaint'].includes(d.type) ? '文书标题' : item.label;
  if (kind === 'select') return selectField(item,d[key]);
  if (kind === 'list') return listField(item);
  const hint = item.placeholder ?? (optional ? '选填' : '请填写' + label);
  const common = `id="${key}" name="${key}" placeholder="${esc(hint)}" ${optional ? '' : 'required'}`;
  const attrs = { date:'type="date"', phone:'type="tel" inputmode="numeric"', card:'autocapitalize="characters"',
    area:'inputmode="decimal"',money:'inputmode="decimal"',rate:'inputmode="decimal"' }[kind] || '';
  const input = kind === 'paragraph'
    ? `<textarea ${common} rows="${key === 'terms' ? 6 : 2}" spellcheck="false"></textarea>`
    : `<input ${common} ${attrs} value="${esc(d[key])}">`;
  return `<label class="field">${label}${input}</label>` +
    (key === 'terms' ? '<p class="counter" id="count"></p>' : '') +
    (key === 'amount' && ['loan','receipt'].includes(d.type) ? '<p id="upperMoney" aria-live="polite"></p>' : '');
}

function groupFields(d,items) {
  let html = '';
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.key === 'ownerRole' || item.key === 'period') continue;
    if (item.key === 'amount' && d.type === 'lease') {
      html += `<div class="pair">${rentFields(d)}${control(d,items[++i])}</div><p id="rentHint"></p>`;
    } else if (['startDate','deliveryDate','waterFee','gasFee'].includes(item.key)) {
      html += `<div class="pair">${control(d,item)}${control(d,items[++i])}</div>`;
    } else html += control(d,item);
  }
  return html;
}

export function fields(d) {
  const notes = {
    lease:'各条约定可直接修改。更改计价单位后请重新填写租金，实际付款周期单独选择。',
    loan:'请核对借款方向。双方签字不代表已放款。',
    receipt:'付款人资料由开具人填写，未经核验。只需收款人签字。',
    complaint:'文书草稿，供核对。未知资料可留空，具状人引用原告姓名。',
  };
  return `<div id="businessFields">
    ${notes[d.type] ? `<p class="field-note">${notes[d.type]}</p>` : ''}
    ${groups[d.type].map(([title,items]) =>
      `${title ? `<h3>${title}</h3>` : ''}${groupFields(d,items)}`).join('')}
    <p id="reviewChanges" role="status" hidden>已保留手动编辑的内容，请核对其中的日期、金额和其他约定是否与填写项一致。</p>
  </div>`;
}

export function bindFields(d,changed) {
  const form = $('#businessFields');
  // 直接恢复 textarea.value，避免 HTML 解析器吞掉开头的换行。
  for (const field of form.querySelectorAll('textarea')) field.value = d[field.id];
  const uppercase = $('#upperMoney');
  function refresh() {
    $('#count').textContent = d.terms.length + ' / 10000';
    if (d.type === 'lease') $('#rentHint').textContent = rentClause(d) + '租金' + payments[d.paymentPeriod] + '。';
    if (uppercase) {
      const upper = upperMoney(d.amount);
      const invalid = d.amount && (!upper || !Number(d.amount));
      uppercase.classList.toggle('invalid',Boolean(invalid));
      uppercase.textContent = invalid ? '金额应大于零，整数最多 10 位，小数最多 2 位。' :
        '人民币大写　' + (upper || '填写金额后自动生成');
    }
  }
  function update(key) {
    if (['amount','period','deposit','paymentPeriod','paymentMethod','paymentTime','startDate','endDate',
      'deliveryDate','returnDate','rate','receiptDate'].includes(key) &&
        (d.terms.trim() || d.repayment?.trim() || d.extraFees?.trim())) $('#reviewChanges').hidden = false;
    refresh();
    changed();
  }
  if (d.type === 'lease') choosePeriod(d,update);
  if (d.type === 'complaint') {
    renderList('requests',d.requests);
    renderList('evidence',d.evidence);
    form.addEventListener('click', event => {
      const { add,remove,index } = event.target.dataset;
      const key = add || remove;
      if (!key) return;
      if (remove) d[key].splice(Number(index),1);
      else if (d[key].length >= listLimit) return toast('每组最多 ' + listLimit + ' 项');
      else d[key].push(key === 'requests' ? '' : { item:'',source:'' });
      renderList(key,d[key]);
      if (add) $('#' + key + ' .repeat-item:last-child textarea').focus();
      update(key);
    });
  }
  form.addEventListener('input',({ target }) => {
    const [key,index,part] = target.id.split('-');
    target.setCustomValidity('');
    if (part) d[key][index][part] = target.value;
    else if (index) d[key][index] = target.value;
    else d[key] = target.value;
    update(key);
  });
  refresh();
  return {
    refresh,
    apply(values) {
      let count = 0;
      for (const [key,value] of Object.entries(values)) {
        if (!Object.hasOwn(d,key) || key === 'ownerRole') continue;
        if (key === 'requests' && Array.isArray(value) && d.requests.length === 1 && !d.requests[0]) {
          d.requests = [...value];
          renderList(key,d[key]);
        } else {
          const field = form.querySelector('#' + key);
          if (!field || d[key] || typeof value !== 'string') continue;
          field.value = d[key] = value;
          field.setCustomValidity('');
        }
        count++;
      }
      if (count) update('example');
      return count;
    },
    validate() {
      for (const field of form.querySelectorAll('input:invalid,textarea:invalid,select:invalid')) field.setCustomValidity('');
      const error = validateTemplate(d);
      if (!error) return true;
      const field = document.getElementById(error.field);
      if (field?.setCustomValidity) {
        field.setCustomValidity(error.message);
        field.focus();
        field.reportValidity();
      } else toast(error.message);
      return false;
    },
  };
}
