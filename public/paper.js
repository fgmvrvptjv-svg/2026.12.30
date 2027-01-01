import { $, esc, icon, time, identityFields } from './ui.js';
import { drawSignature, openPad } from './pad.js';
import { gallery } from './extras.js';
import { roles, upperMoney, money, mask, periods, leaseArticles } from './templates.js';
import { templateName } from './launch.js';

export const statusText = { pending:'待签署', signed:'已签署', expired:'已过期', issued:'已开具', draft:'文书草稿' };
export const badge = c => `<span class="badge" data-status="${c.status}">${statusText[c.status]}</span>`;

export function rentClause(d,format = money) {
  return `${periods[d.period]?.[1] || '租金'}为人民币 ${format(d.amount)} 元，押金为人民币 ${format(d.deposit)} 元。`;
}

// 页面只比对可见部分，完整资料（含被遮挡位）由服务端按资料版本核对。
export function matchesParty(person, saved) {
  return saved?.name === person.name && saved.phone === mask(person.phone) &&
    saved.idCard === mask(person.idCard.toUpperCase()) && saved.idType === person.idType;
}

const show = value => esc(value || '待填写');
function identity(label,person) {
  return `<div class="party"><b>${label}</b><div>${person ? `${show(person.name)}
    <small>手机号　${show(mask(person.phone))}${person.idCard ?
      '<br>身份证号　' + esc(mask(person.idCard.toUpperCase())) : ''}</small>` : '待乙方填写'}</div></div>`;
}

function signature(c,key,label,named = false) {
  const p = c[key];
  return `<div><b>${label}签字</b>${named ? `<div>${show(p?.name)}</div>` : ''}
    ${p?.signature ? `<canvas class="signature" data-ink="${key}" aria-label="${label}手写签字"></canvas>
      <small>${time(p.signedAt)}</small>` : `<p>${c.legacy ? '历史无记录' : '待签字'}</p>`}
    ${c.requireFace && p?.verifiedAt ? `<small>模拟核验通过 · ${time(p.verifiedAt)}</small>` : ''}
    </div>`;
}

function attachments(d) {
  return `<h3>图片附件（${d.images?.length || 0}）</h3>${gallery(d.images || [])}`;
}

function receiptPerson(label,person) {
  return `<h3>${label}资料</h3><dl class="fact-sheet">
    <dt>姓名</dt><dd>${show(person?.name)}</dd>
    <dt>证件类型</dt><dd>${show(person?.idType)}</dd>
    <dt>证件号</dt><dd>${esc(mask(person?.idCard?.toUpperCase()) || '未填写')}</dd>
    <dt>手机号</dt><dd>${esc(mask(person?.phone) || '未填写')}</dd></dl>`;
}

function receipt(c) {
  const d = c.content;
  return `${receiptPerson('付款人',{ name:d.payerName,phone:d.payerPhone,idCard:d.payerIdCard,idType:d.payerIdType })}
    <small>付款人资料由开具人填写，未经核验。</small>
    ${receiptPerson('收款人',c.partyA)}
    <h3>收款信息</h3><dl class="fact-sheet">
      <dt>收款事由</dt><dd>${show(d.terms)}</dd>
      <dt>收款日期</dt><dd>${show(d.receiptDate)}</dd>
      <dt>金额（小写）</dt><dd><strong>￥${esc(money(d.amount))}</strong></dd>
      <dt>金额（大写）</dt><dd><strong>${show(upperMoney(d.amount))}</strong></dd>
      <dt>备注</dt><dd>${esc(d.notes || '无')}</dd>
    </dl>${attachments(d)}
    <div class="seals single">${signature(c,'partyA','收款人',true)}</div>`;
}

function litigant(role,name,phone,card,address) {
  return `<h3>${role}</h3><div>${show(name)}　联系电话　${show(mask(phone))}</div>
    <div>身份证号　${show(mask(card.toUpperCase()))}</div><div>住所　${show(address)}</div>`;
}

function complaint(d) {
  return `${litigant('原告',d.name,d.phone,d.idCard,d.plaintiffAddress)}
    ${litigant('被告',d.defendantName,d.defendantPhone,d.defendantIdCard,d.defendantAddress)}
    <h3>诉讼请求</h3>
    ${d.requests.map((item,i) => `<div class="line">${i+1}. ${show(item)}</div>`).join('') || '待填写'}
    <h3>事实与理由</h3><div class="terms">${show(d.terms)}</div>
    <h3>证据和来源</h3>
    ${d.evidence.map(({ item,source },i) => `<div class="line">${i+1}. ${show(item)}　来源　${show(source)}</div>`).join('') || '待填写'}
    <div class="clause">此致<br>${esc(d.court || '受诉法院待填写')}</div>
    <div class="declarant">具状人　${show(d.name)}<br>${esc(d.fileDate || '日期待填写')}</div>
    <h3>备注</h3><div class="terms">${esc(d.notes || '无')}</div>${attachments(d)}`;
}

function loan(c) {
  const d = c.content;
  const lenderFirst = d.ownerRole === 'lender';
  const lender = show((lenderFirst ? c.partyA : c.partyB)?.name);
  const borrower = show((lenderFirst ? c.partyB : c.partyA)?.name);
  return `<div class="loan-text">
    <div>借款人 <strong>${borrower}</strong> 因${show(d.purpose)}，向出借人 <strong>${lender}</strong>
    借款人民币 <strong>${esc(money(d.amount))} 元（大写　${show(upperMoney(d.amount))}）</strong>，
    年利率为 ${show(d.rate)}%。</div>
    <div>约定出借日为 <strong>${show(d.startDate)}</strong>，由出借人以${show(d.paymentMethod)}方式支付。</div>
    <div>到期日为 <strong>${show(d.endDate)}</strong>。借款人 <strong>${borrower}</strong> 向出借人
      <strong>${lender}</strong> 偿还借款，约定的还款方式为<span class="line">${show(d.repayment)}</span>。</div>
    <div>争议解决　<span class="line">${show(d.dispute)}</span></div>
    <div>补充约定　<span class="line">${esc(d.terms || '无')}</span></div>
    </div><small>签署状态不能证明已放款，请另行核对实际交付情况。</small>`;
}

function body(c) {
  const d = c.content;
  if (d.type === 'loan') return loan(c);
  if (d.type === 'lease') {
    // 预览、归档优先使用服务端锁定的分条原文，实时编辑才生成。
    return `<div class="key-rent">${esc(rentClause(d))}</div>` +
      (d.articles || leaseArticles(d)).map(({ heading,parts },i) =>
        `<section class="article"><h3>${esc(heading)}</h3>${parts.map((part,j) =>
          `<div class="line"><b>${i+1}.${j+1}</b>　${esc(part)}</div>`).join('')}</section>`).join('');
  }
  const general = d.type === 'general' ? `<div>事项　${show(d.subject)}</div>
    <div>合同金额　人民币 ${esc(money(d.amount))} 元</div>
    <div>履行期限　${show(d.startDate)} 至 ${show(d.endDate)}</div>
    <h3>甲方权利与义务</h3><div class="line">${show(d.dutyA)}</div>
    <h3>乙方权利与义务</h3><div class="line">${show(d.dutyB)}</div>` : '';
  return general + `<div class="terms">${esc(d.terms || '待填写合同正文')}</div>`;
}

function bilateral(c,fill) {
  const d = c.content;
  const [a,b] = roles(d);
  const labelA = a === '甲方' ? a : a + '（甲）';
  const labelB = b === '乙方' ? b : b + '（乙）';
  return `${identity(labelA,c.partyA)}
    ${fill ? `<section class="insert" id="fill">
      <h3>${b}信息<button id="sample" class="text" type="button">虚构示例</button></h3>
      ${identityFields(c.partyB)}<p id="remaining" aria-live="polite"></p></section>` : identity(labelB,c.partyB)}
    <div class="clause">签署要求　双方手写签字${c.requireFace ? '、双方人脸核验（模拟）' : '，无需人脸核验'}</div>
    ${body(c)}
    <h3>合同备注</h3><div class="terms">${esc(d.notes || '无')}</div>${attachments(d)}
    <div class="seals">${signature(c,'partyA',a,true)}${signature(c,'partyB',b,true)}</div>`;
}

export function paper(c,fill = false) {
  const d = c.content;
  if (c.legacy || (d.type === 'lease' && !Object.hasOwn(d,'paymentPeriod'))
      || (d.type === 'general' && !Object.hasOwn(d,'subject'))) return historicalPaper(c,fill);
  const current = { ...c,partyA:c.partyA || c.identity };
  const meta = d.type === 'complaint' ? '文书草稿，供核对' : c.number
    ? `编号 ${esc(c.number)}<b>V${esc(c.version)}</b>` : '起草中';
  return `<article class="card document modern" data-type="${esc(d.type)}">
    <div class="meta">${meta}</div>
    <h2>${esc(d.title || templateName(d.type))}</h2>
    ${d.type === 'complaint' ? complaint(d) : d.type === 'receipt' ? receipt(current) : bilateral(current,fill)}
  </article>`;
}

// 基线模板保持原版式和金额格式，不补写新版条款。
function historicalPaper(c,fill) {
  function oldMoney(amount) {
    if (!amount) return '____';
    return /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(amount)
      ? Number(amount).toLocaleString('zh-CN', { maximumFractionDigits:2 }) : esc(amount);
  }
  const d = c.content;
  const lease = d.type === 'lease';
  return `<article class="card document">
    <div class="meta">编号 ${esc(c.number)}<b>V${c.version}</b></div>
    <h2>${esc(d.title || (lease ? '房屋租赁合同' : '通用合同'))}</h2>
    ${identity('甲方', c.partyA)}
    ${c.contact ? `<p>联系人　${esc(c.contact)}</p>` : ''}
    ${fill ? `<section class="insert" id="fill">
      <h3>乙方信息<button id="sample" class="text" type="button">虚构示例</button></h3>
      ${identityFields(c.partyB)}<p id="remaining" aria-live="polite"></p></section>` : identity('乙方', c.partyB)}
    <div class="clause">
      ${lease ? `<div>房屋地址　${esc(d.address || '待填写')}</div>` : ''}
      <div>${lease ? '租赁期限' : '合同期限'}　${esc(d.startDate || '____')} 至 ${esc(d.endDate || '____')}</div>
      <div>${lease ? rentClause(d,oldMoney) : `合同金额　人民币 ${oldMoney(d.amount)} 元`}</div>
      <div>签署要求　${c.legacy ? '旧版单方签署' : '双方手写签字'}${c.requireFace ?
        (c.legacy ? '、乙方模拟核验' : '、双方人脸核验（模拟）') : '，无需人脸核验'}</div>
    </div>
    <div class="terms">${esc(d.terms || '待填写合同正文')}</div>
    <h3>合同备注</h3><div class="terms">${esc(d.notes || '无')}</div>
    <h3>图片附件（${d.images?.length || 0}）</h3>${gallery(d.images || [])}
    <div class="seals">${signature(c, 'partyA', '甲方')}${signature(c, 'partyB', '乙方')}</div>
  </article>`;
}

export function renderInk(c) {
  for (const canvas of document.querySelectorAll('[data-ink]')) {
    drawSignature(canvas, c[canvas.dataset.ink].signature);
  }
}

export function inkBox(strokes) {
  return `<div class="inkbox">${strokes ? '<canvas class="signature" id="ink"></canvas>' : ''}
    <button id="write">${icon('pen')}${strokes ? '重新签名' : '手写签字'}</button></div>`;
}
export function bindInk(signature, save) {
  if (signature) drawSignature($('#ink'), signature);
  $('#write').onclick = () => openPad({ signature, onConfirm: save });
}
export function jump(id, label) {
  return `<button class="text jump" data-jump="${id}">${label} ${icon('down')}</button>`;
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-jump]');
  if (button) $(button.dataset.jump)?.scrollIntoView({ block:'start' });
});
