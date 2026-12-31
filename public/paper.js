import { $, esc, icon, time, identityFields } from './ui.js';
import { drawSignature, openPad } from './pad.js';
import { gallery } from './extras.js';

export const periods = {
  month: ['月租金','每月租金'], quarter: ['季度租金','每季度租金'], year: ['年度租金','每年租金'],
};
export const statusText = { pending:'待签署', signed:'已签署', expired:'已过期' };
export const badge = c => `<span class="badge" data-status="${c.status}">${statusText[c.status]}</span>`;

function money(amount) {
  if (!amount) return '____';
  return /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(amount)
    ? Number(amount).toLocaleString('zh-CN', { maximumFractionDigits:2 }) : esc(amount);
}
export function rentClause(d) {
  return `${periods[d.period]?.[1] || '租金'}为人民币 ${money(d.amount)} 元，押金为人民币 ${money(d.deposit)} 元。`;
}
function mask(value) {
  return value ? value.slice(0,3) + '*'.repeat(Math.max(0,value.length-7)) + value.slice(-4) : '';
}

// 页面只比对可见部分，完整资料（含被遮挡位）由服务端按资料版本核对。
export function matchesParty(person, saved) {
  return saved?.name === person.name && saved.phone === mask(person.phone) &&
    saved.idCard === mask(person.idCard.toUpperCase());
}

function identity(label, person) {
  return `<div class="party"><b>${label}</b><div>${person ? `${esc(person.name)}
    <small>手机号　${esc(mask(person.phone))}${person.idCard ? '<br>身份证号　' + esc(mask(person.idCard)) : ''}</small>` : '待乙方填写'}</div></div>`;
}
function signature(c, key, label) {
  const p = c[key];
  return `<div><b>${label}签字</b>
    ${p?.signature ? `<canvas class="signature" data-ink="${key}" aria-label="${label}手写签字"></canvas>
      <small>${time(p.signedAt)}</small>` : `<p>${c.legacy ? '历史无记录' : '待签字'}</p>`}
    ${c.requireFace && p?.verifiedAt ? `<small>模拟核验通过 · ${time(p.verifiedAt)}</small>` : ''}
    </div>`;
}

export function paper(c, fill = false) {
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
      <div>${lease ? rentClause(d) : `合同金额　人民币 ${money(d.amount)} 元`}</div>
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
