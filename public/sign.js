import { $, api, icon, screen, time, unavailable, validate, warn } from './ui.js';
import { badge, paper, resultPanel, showInk } from './paper.js';
import { openPad } from './pad.js';

function completed(c) {
  screen('签署完成', '甲乙双方已可查看本次签署结果。',
    `<div class="layout">${paper(c)}${resultPanel(c)}</div>`, badge(c));
  showInk(c.result.signature);
}

function controls(c, ink) {
  if (c.requireFace && !c.verified) {
    return `<h2>${icon('shield')}人脸核验</h2>
      ${c.faceMode === 'mock' ? `<p class="notice">本地模拟 · 不采集人脸，不证明身份</p>
        <label class="field">模拟场景<select id="outcome">
          <option value="pass">模拟通过</option><option value="fail">模拟失败</option>
          <option value="cancel">模拟取消</option><option value="timeout">模拟超时</option>
        </select></label><button class="primary" id="verify">开始模拟核验</button>` :
        '<p class="notice">核验服务未配置，暂时无法签署。请联系甲方，配置后可重试。</p><button id="retry">重新检查</button>'}`;
  }
  return `<h2>${icon('pen')}乙方签名</h2>
    ${c.requireFace ? '<p class="notice">模拟核验已通过 · 有效期 5 分钟</p>' : ''}
    ${ink ? '<canvas class="signature" aria-label="待提交的手写签名"></canvas>' : '<p>核对合同全文后，请用手指或鼠标签名。</p>'}
    <button id="write">${icon('pen')}${ink ? '重新签名' : '手写签名'}</button>
    <p>提交后将固定本次签署记录，无法修改。</p>
    <button class="primary" id="submit" ${ink ? '' : 'disabled'}>确认签署</button>`;
}

export async function openContract(token) {
  if (!/^[\w-]{43}$/.test(token)) return unavailable('签署链接无效，请向甲方索取完整链接。');
  let c;
  try {
    c = await api('sign', null, token);
  } catch (error) {
    return unavailable(error.message);
  }
  if (c.result) return completed(c);

  const signer = {};
  let signature;
  function fill() {
    screen('阅读并填写', '请阅读甲方确认的合同，并在正文中填写乙方资料。',
      `<form class="layout" novalidate autocomplete="off">
        ${paper(c, { fill: true, signer })}
        <aside class="card panel">
          <h2>${icon('file')}签署须知</h2>
          <p>仅使用虚构信息。甲方已确定合同内容，若有疑问请联系甲方修改并重新发起。</p>
          <p>${c.requireFace ? '本合同要求签名前完成人脸核验（仅模拟）。' : '本合同仅需手写签名。'}</p>
          <p>链接有效至 ${time(c.expiresAt)}</p>
          <button class="primary" id="review">核对并签名 ${icon('arrow')}</button>
        </aside>
      </form>`, badge(c));
    $('form').onsubmit = event => {
      event.preventDefault();
      if (!validate(event.target)) return;
      const name = $('#partyB').value.trim();
      const phone = $('#phone').value;
      if (signer.partyB !== name || signer.phone !== phone) signature = undefined;
      Object.assign(signer, { partyB: name, phone });
      screen('核对并签名', '请确认合同内容和双方信息无误。',
        `<div class="layout">${paper(c, { signer })}<aside>
          <section class="card panel" id="controls"></section>
          <button id="back">返回修改资料</button>
        </aside></div>`, badge(c));
      $('#back').onclick = fill;
      update();
    };
  }

  function update() {
    $('#warning').hidden = true;
    $('#controls').innerHTML = controls(c, signature);
    if ($('#retry')) $('#retry').onclick = () => request('retry');
    if ($('#verify')) $('#verify').onclick = () => request('verify');
    if (!$('#write')) return;
    if (signature) showInk(signature);
    $('#write').onclick = () => openPad({
      signature,
      onConfirm(ink) {
        signature = ink;
        update();
        $('#submit').focus();
      },
    });
    $('#submit').onclick = () => request('sign');
  }

  async function request(action) {
    const buttons = document.querySelectorAll('aside button, aside select');
    buttons.forEach(el => { el.disabled = true; });
    $('#warning').hidden = true;
    try {
      if (action === 'verify') {
        const result = await api('sign/verify', { outcome: $('#outcome').value }, token);
        c.verified = result.verified;
      } else {
        const body = action === 'sign' ? { ...signer, signature } : null;
        c = await api('sign', body, token);
        if (c.result) return completed(c);
      }
      update();
    } catch (error) {
      if (['INVALID_LINK', 'LINK_EXPIRED', 'SIGNED'].includes(error.code)) return unavailable(error.message);
      if (['FACE_REQUIRED', 'FACE_UNAVAILABLE'].includes(error.code)) {
        c.verified = false;
        if (error.code === 'FACE_UNAVAILABLE') c.faceMode = 'off';
        update();
      }
      warn(error.message);
    } finally {
      buttons.forEach(el => { el.disabled = false; });
    }
  }
  fill();
}
