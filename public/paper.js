import { $, esc, icon, time, field, phoneField } from './ui.js';
import { drawSignature } from './pad.js';

export const statusText = { pending: '待签署', signed: '已签署', expired: '已过期' };
export const badge = c => `<span class="badge" data-status="${c.status}">${statusText[c.status]}</span>`;

export function paper(c, { edit = false, fill = false, signer = c.result } = {}) {
  const amount = Number(c.amount).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `<article class="card document">
    <div class="paper-meta"><span>合同正文</span>${c.version ? 'V' + c.version : '草稿'}</div>
    <h2>${esc(c.title)}</h2>
    <dl><dt>甲方</dt><dd>${esc(c.partyA)}</dd>
      <dt>联系方式</dt><dd>${esc(c.contact)}　${esc(c.phone)}</dd></dl>
    ${fill ? `<div class="fields insert">${field('partyB', '乙方名称', signer.partyB, '请输入个人或单位名称', 'maxlength="80"')}
      ${phoneField(signer.phone)}</div>` : `<dl><dt>乙方</dt><dd>${esc(signer?.partyB || '待乙方填写')}</dd>
      <dt>手机号</dt><dd>${esc(signer?.phone || '待乙方填写')}</dd></dl>`}
    <dl><dt>合同金额</dt><dd>人民币 ¥${amount}</dd>
      <dt>合同期限</dt><dd>${esc(c.startDate)} 至 ${esc(c.endDate)}</dd>
      <dt>签署要求</dt><dd>${c.requireFace ? '人脸核验（仅模拟）后手写签名' : '手写签名'}</dd></dl>
    ${edit ? `<label class="field">合同条款<textarea required id="terms" maxlength="10000" rows="12">${esc(c.terms)}</textarea></label>`
      : `<div class="terms">${esc(c.terms)}</div>`}
    <div class="seal">乙方签名${c.result ? '<canvas class="signature" aria-label="乙方手写签名"></canvas>' : '<span>待乙方手写</span>'}</div>
  </article>`;
}

export function resultPanel(c) {
  return `<section class="card panel">
    <h2>${icon('check')}签署记录</h2>
    <p>签署人</p><strong>${esc(c.result.partyB)}</strong>
    <p>完成时间</p><strong>${time(c.result.signedAt)}</strong>
    <p>人脸核验</p><strong>${c.requireFace ? '模拟通过 · ' + time(c.result.verifiedAt) : '未要求'}</strong>
    <p>合同编号</p><code>${esc(c.id)}</code>
  </section>`;
}

export function showInk(signature) {
  drawSignature($('canvas.signature'), signature);
}
