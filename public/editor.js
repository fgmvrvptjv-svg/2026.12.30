import { $, bind, esc, field, icon, screen, toast, validate } from './ui.js';
import { paper, periods, rentClause } from './paper.js';
import { mountImages, openAI } from './extras.js';

const templates = {
  general: `一、服务内容
乙方按照甲方确认的需求提供服务，具体交付内容由双方书面确认。

二、交付与验收
乙方应在合同期限内提交成果，甲方应在五个工作日内反馈验收意见。

三、费用结算
甲方在验收通过后十个工作日内支付合同约定的费用。`,
  lease: `一、房屋交付
甲方按约定日期交付房屋，双方共同核对房屋现状及物品清单。

二、租金支付
乙方应于每个租金周期开始前支付当期租金，水电费用按实结算。

三、退租与押金
租期结束时双方共同验收，结清费用后退还剩余押金。`,
};
export function blank(type = 'general') {
  return { type, title:'', startDate:'', endDate:'', amount:'', terms:templates[type], notes:'', images:[],
    ...(type === 'lease' && { address:'', period:'month', deposit:'' }) };
}

const decimal = 'inputmode="decimal"';

// 在部分移动浏览器中，逐行插入上千段会长时间占用主线程。
// 对大量换行的纯文本一次性写入选区，仍交给同一套计数、预览和长度校验。
function bulkInput(event) {
  const el = event.target;
  if (!(el instanceof HTMLTextAreaElement) || event.isComposing || !event.cancelable) return;
  const text = event.clipboardData?.getData('text/plain') ?? event.data;
  if (!text || (text.match(/\n/g) || []).length < 200) return;
  event.preventDefault();
  el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
  el.dispatchEvent(new Event('input', { bubbles:true }));
}

function rentFields(d) {
  return `${field('address','房屋地址',d.address,'请输入房屋详细地址')}
    <div class="pair">
      <div class="rent">
        <button type="button" id="period" aria-expanded="false">${periods[d.period][0]} ${icon('down')}</button>
        <div id="choices" hidden>${Object.entries(periods).map(([key,[label]]) =>
          `<button type="button" data-period="${key}" aria-pressed="${key === d.period}">${label}
          ${key === d.period ? icon('check') : ''}</button>`).join('')}</div>
        <div class="unit"><input id="amount" required inputmode="decimal" aria-label="每期租金" value="${esc(d.amount)}" placeholder="整期金额">元</div>
      </div>
      <label class="field">押金<div class="unit"><input id="deposit" required inputmode="decimal" value="${esc(d.deposit)}" placeholder="请输入">元</div></label>
    </div>
    <p id="rentHint"></p>`;
}

function choosePeriod(d, refresh) {
  const choices = $('#choices');
  function toggle(show) {
    choices.hidden = !show;
    $('#period').setAttribute('aria-expanded', String(show));
  }
  bind('period', () => toggle(choices.hidden));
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
      option.setAttribute('aria-pressed', String(selected));
      option.innerHTML = periods[option.dataset.period][0] + (selected ? icon('check') : '');
    }
    if (hadAmount) toast('已切换周期，请重新填写本期完整租金');
    refresh();
    $('#amount').focus();
  };
  $('.rent').onkeydown = event => { if (event.key === 'Escape') toggle(false); };
  $('.rent').onfocusout = event => { if (!$('.rent').contains(event.relatedTarget)) toggle(false); };
}

export function editor(state, back, preview) {
  const d = state.content;
  const lease = d.type === 'lease';
  screen('起草合同',state.source || '填写合同信息，预览后再签字。',
    `<div class="editor">
      <section class="edit">
        <button id="ai">${icon('star')}AI 一键生成 <small>待接入</small>${icon('arrow')}</button>
        <div class="card form">
          <h2>合同模板<button class="text" type="button" id="example">填入示例</button></h2>
          <div class="tabs">
            <button id="general" aria-pressed="${!lease}">通用合同</button>
            <button id="lease" aria-pressed="${lease}">房屋租赁</button>
          </div>
          ${field('title','合同名称',d.title,'请输入合同名称')}
          ${lease ? rentFields(d) : field('amount','合同金额（元）',d.amount,'请输入金额',decimal)}
          <div class="pair">
            ${field('startDate',lease ? '起租日期':'开始日期',d.startDate,'','type="date"')}
            ${field('endDate',lease ? '退租日期':'结束日期',d.endDate,'','type="date"')}
          </div>
          <label class="field">合同正文<textarea id="terms" rows="7" spellcheck="false" required></textarea></label>
          <p class="counter" id="count"></p>
          <label class="field">合同备注 · 乙方可见<textarea id="notes" rows="3" placeholder="可选，最多 2,000 字"></textarea></label>
          <h3>图片附件 <small>乙方可见</small></h3><div id="images"></div>
        </div>
        <div class="actions"><button id="back">上一步</button><button id="preview" class="primary">预览合同 ${icon('arrow')}</button></div>
      </section>
      <section class="live" aria-label="实时白纸预览"></section>
    </div>`);
  // HTML 解析器会去掉 textarea 开头的换行，直接恢复值以保留用户原文。
  $('#terms').value = d.terms;
  $('#notes').value = d.notes;
  const ready = mountImages($('#images'), d.images);
  function refresh() {
    $('#count').textContent = d.terms.length + ' / 10000';
    if (lease) $('#rentHint').textContent = rentClause(d);
    $('.live').innerHTML = paper({ ...state, partyA:state.identity });
  }
  const form = $('.form');
  form.addEventListener('paste', bulkInput);
  form.addEventListener('beforeinput', bulkInput);
  form.oninput = event => {
    const input = event.target;
    if (!Object.hasOwn(d, input.id)) return;
    d[input.id] = input.value;
    input.setCustomValidity('');
    state.signature = null;
    refresh();
  };
  form.addEventListener('imageschange', () => {
    state.signature = null;
    if (form.isConnected) refresh();
  });
  if (lease) choosePeriod(d, () => { state.signature = null; refresh(); });
  refresh();
  function apply(fields) {
    let count = 0;
    for (const [key,value] of Object.entries(fields)) {
      if (Object.hasOwn(d,key) && !d[key] && typeof value === 'string' && $('#' + key)) {
        d[key] = $('#' + key).value = value;
        count++;
      }
    }
    if (count) state.signature = null;
    refresh();
    toast(count ? '已填入 ' + count + ' 个空白字段' : '已有内容已保留，没有可补充的空白字段');
  }
  bind('example', () => apply({
    title:lease ? '房屋租赁合同' : '品牌插画设计服务合同',
    amount:lease ? { month:'3500', quarter:'10200', year:'39000' }[d.period] : '6800',
    address:'示例市晴川路 8 号 301 室（虚构）', deposit:'3500',
    startDate:'2027-01-01', endDate:'2027-12-31',
  }));
  bind('ai', () => openAI(apply));
  for (const type of ['general','lease']) {
    bind(type, () => {
      if (type === d.type || !ready()) return;
      state.templates[d.type] = d;
      state.content = state.templates[type] || blank(type);
      state.signature = null;
      editor(state,back,preview);
    });
  }
  bind('back',back);
  bind('preview', () => {
    if (validate(form) && ready()) preview();
  });
}
