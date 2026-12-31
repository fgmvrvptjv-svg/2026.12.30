import { $, app, api, esc, field, phoneField, icon, screen, time, toast, unavailable, validate, warn } from './ui.js';
import { badge, paper, resultPanel, showInk } from './paper.js';

const sample = {
  partyA: '青屿设计工作室（虚构）', contact: '林小样', phone: '10000000000',
  title: '品牌插画设计服务合同', amount: '6800.00', startDate: '2027-01-01', endDate: '2027-03-31',
};
const template = `一、服务内容
乙方按照甲方确认的需求提供服务，具体交付内容和进度由双方书面确认。

二、交付与验收
乙方应在合同期限内提交成果。甲方应在收到成果后五个工作日内完成验收，并集中反馈修改意见。

三、费用与支付
甲方应在验收通过后十个工作日内，按本合同约定的金额向乙方支付费用。`;

const steps = [
  ['填写信息', '录入甲方信息与合同要素'],
  ['编辑草稿', '根据需要调整合同条款'],
  ['预览发起', '确认全文，生成乙方专用链接'],
];
function guide(index) {
  return `<aside class="card guide"><img src="/contract.svg" alt="">
    <div><h2>发起流程</h2><ol>${steps.map(([title, note], i) =>
      `<li class="${i < index ? 'done' : i === index ? 'current' : ''}">
        <span>${i < index ? icon('check') : i + 1}</span><div><strong>${title}</strong><p>${note}</p></div>
      </li>`).join('')}</ol></div></aside>`;
}

let draft = {};
function details() {
  const d = draft;
  screen(d.previousId ? '重新发起' : '发起合同',
    d.previousId ? '确认后将生成新版本和专用链接，原版本及链接不受影响。' : '填写以下信息，生成可编辑的合同草稿。',
    `<div class="layout">
      <form class="card details" autocomplete="off" novalidate>
        <section>
          <h2>${icon('person')}甲方信息<button class="text" type="button" id="sample">${icon('wand')}填入示例</button></h2>
          <div class="fields">
            ${field('partyA', '甲方名称', d.partyA, '请输入个人或单位全称', 'maxlength="80"', true)}
            ${field('contact', '联系人', d.contact, '请输入联系人姓名', 'maxlength="40"')}
            ${phoneField(d.phone)}
          </div>
        </section>
        <section>
          <h2>${icon('file')}合同要素</h2>
          <div class="fields">
            ${field('title', '合同名称', d.title, '如：设计服务合同', 'maxlength="80"')}
            ${field('amount', '合同金额（元）', d.amount, '0.00',
              'inputmode="decimal" maxlength="13" pattern="(0|[1-9][0-9]{0,9})([.][0-9]{1,2})?" title="整数最多 10 位，小数最多 2 位"')}
            ${field('startDate', '开始日期', d.startDate, '', 'type="date" min="1000-01-01" max="9999-12-31"')}
            ${field('endDate', '结束日期', d.endDate, '', 'type="date" min="1000-01-01" max="9999-12-31"')}
          </div>
        </section>
        <label class="switch">${icon('shield')}<span><b>要求乙方人脸核验</b>
          <small>仅模拟核验流程，不采集真实人脸</small></span>
          <input id="requireFace" type="checkbox" role="switch" ${d.requireFace ? 'checked' : ''}>
        </label>
        <div class="actions"><button class="primary" id="draft">生成草稿 ${icon('arrow')}</button></div>
      </form>${guide(0)}
    </div>`);
  const form = $('form');
  function collect() {
    for (const [key, value] of new FormData(form)) d[key] = value.trim();
    d.requireFace = $('#requireFace').checked;
  }
  form.oninput = collect;
  $('#sample').onclick = () => {
    for (const [key, value] of Object.entries(sample)) {
      if (!form.elements[key].value.trim()) form.elements[key].value = value;
    }
    collect();
    toast('已用虚构示例补全空白字段');
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!validate(form)) return;
    collect();
    d.terms ??= template;
    compose(true);
  };
}

function compose(edit) {
  screen(edit ? '编辑草稿' : '预览合同',
    edit ? '可直接修改下方合同条款，其他信息可返回上一步调整。' : '确认后锁定本版内容。乙方仅可填写自己的资料并签署。',
    `<div class="layout"><div>
      ${paper(draft, { edit })}
      <div class="actions"><button id="back">${edit ? '返回填写' : '返回修改'}</button>
        ${edit ? `<button class="primary" id="preview">预览全文 ${icon('arrow')}</button>` :
          `<button class="primary" id="issue">确认发起 ${icon('arrow')}</button>`}
      </div></div>${guide(edit ? 1 : 2)}</div>`);
  $('#back').onclick = () => edit ? details() : compose(true);
  if (edit) {
    $('#terms').oninput = event => { draft.terms = event.target.value; };
    $('#preview').onclick = () => {
      if (!validate(app)) return;
      draft.terms = $('#terms').value.trim();
      compose(false);
    };
  } else {
    $('#issue').onclick = async event => {
      const button = event.currentTarget;
      $('#back').disabled = button.disabled = true;
      try {
        const c = await api('contracts', draft);
        if (!button.isConnected) return;
        draft = {};
        location.hash = 'contract/' + c.id;
      } catch (error) {
        if (!button.isConnected) return;
        $('#back').disabled = button.disabled = false;
        warn(error.message + ' 如发起结果不明确，请先查看合同记录。');
      }
    };
  }
}

function list(contracts) {
  screen('合同记录', '仅展示当前浏览器会话发起的合同。选择一份查看详情。',
    contracts.length ? `<section class="card">${contracts.map(c =>
      `<a class="record" href="#contract/${c.id}">
        ${icon('file')}<div><strong>${esc(c.title)} · V${c.version}</strong>
        <p>${esc(c.partyA)} · ${time(c.createdAt)}</p></div>${badge(c)}${icon('arrow')}</a>`).join('')}</section>`
      : '<div class="card empty"><h2>还没有发起合同</h2><a href="#new">去发起第一份合同</a></div>',
    '<button id="refresh">刷新</button>');
  $('#refresh').onclick = route;
}

function linkPanel(c) {
  if (c.status === 'expired') {
    return '<section class="card panel"><h2>链接已过期</h2><p>如需继续签署，请重新发起。</p></section>';
  }
  return `<section class="card panel">
    <h2>${icon('copy')}乙方专用链接</h2>
    <p>复制后在本机的隐私窗口打开。持有链接即可签署，请勿公开。</p>
    <input id="link" readonly aria-label="乙方专用链接" value="${esc(location.origin)}/sign#${esc(c.token)}">
    <button class="primary" id="copy">${icon('copy')}复制链接</button>
    <p>有效至 ${time(c.expiresAt)}</p>
    <p>等待乙方签署中，结果将自动更新。</p>
  </section>`;
}

let poll;
function detail(c) {
  screen(c.result ? '签署完成' : '合同详情', `V${c.version} · 发起于 ${time(c.createdAt)}`,
    `<div class="layout detail">${paper(c)}<aside>
      ${c.result ? resultPanel(c) : linkPanel(c)}
      <button id="revise">${icon('pen')}修改并重新发起</button>
    </aside></div>`, badge(c));
  if (c.result) showInk(c.result.signature);
  $('#revise').onclick = () => {
    draft = { previousId: c.id, terms: c.terms, requireFace: c.requireFace };
    for (const key of Object.keys(sample)) draft[key] = c[key];
    location.hash = 'new';
  };
  const copy = $('#copy');
  if (!copy) return;
  copy.onclick = async () => {
    const link = $('#link');
    link.select();
    try {
      await navigator.clipboard.writeText(link.value);
      toast('已复制乙方专用链接');
    } catch {
      toast('请手动复制已选中的链接');
    }
  };
  async function refresh() {
    try {
      const { contracts } = await api('contracts');
      if (!copy.isConnected) return;
      const current = contracts.find(item => item.id === c.id);
      if (!current) return unavailable('当前会话中未找到合同。');
      if (current.status !== 'pending') return detail(current);
      $('#warning').hidden = true;
    } catch {
      if (!copy.isConnected) return;
      warn('暂时无法获取最新签署状态，正在重试。');
    }
    poll = setTimeout(refresh, 4000);
  }
  poll = setTimeout(refresh, 4000);
}

export async function route() {
  clearTimeout(poll);
  const hash = location.hash;
  const records = hash === '#records' || hash.startsWith('#contract/');
  $('nav').hidden = false;
  $('#new').classList.toggle('active', !records);
  $('#records').classList.toggle('active', records);
  if (!records) return details();
  app.textContent = '正在读取合同…';
  try {
    const { contracts } = await api('contracts');
    if (location.hash !== hash) return;
    if (hash === '#records') return list(contracts);
    const contract = contracts.find(c => '#contract/' + c.id === hash);
    if (contract) detail(contract);
    else unavailable('当前会话中未找到合同，请检查浏览器和访问地址。');
  } catch (error) {
    if (location.hash === hash) unavailable(error.message);
  }
}
