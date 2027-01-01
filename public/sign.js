import { $, api, bind, busy, faceControl, icon, sampleIdentity, screen,
  time, unavailable, validate, watchIdentity } from './ui.js';
import { paper, bindInk, inkBox, jump, renderInk } from './paper.js';
import { result } from './archive.js';
import { roles } from './templates.js';

export async function openContract(token) {
  if (!/^[\w-]{43}$/.test(token)) return unavailable('签署链接无效，请向甲方索取完整链接。');
  let c;
  try { c = await api('sign', null, token); }
  catch (error) { return unavailable(error.message); }
  if (c.status === 'signed' || c.legacy) return result(c);
  const [initiator, signer] = roles(c.content);
  const identity = {};
  let signature;

  function read() {
    screen('阅读合同',`您是${signer}，请先阅读${initiator}签字、合同正文及全部附件。`,
      `<div class="reading">${paper(c)}
        <p class="hint">邀请有效至 ${time(c.expiresAt)} · 仅用虚构资料演示</p>
        <div id="decision" class="actions"><button id="accept" class="primary">确认无误，填写信息 ${icon('arrow')}</button></div>
      </div>`, jump('#decision','到填写入口'));
    renderInk(c);
    bind('accept',fill);
  }

  function fill() {
    screen('填写' + signer + '信息','请在合同中填写本人三项资料，仅使用虚构信息。',
      `<div class="reading">${paper({ ...c, partyB:identity },true)}
        <div class="actions"><button id="back">查看原文</button>
          <button class="primary" id="review">核对信息 ${icon('arrow')}</button></div>
      </div>`, jump('#fill','到填写区'));
    renderInk(c);
    function remaining() {
      const n = ['name','phone','idCard'].filter(k => !identity[k]?.trim()).length;
      $('#remaining').textContent = n ? `还需填写 ${n} 项` : '已填写 3 项，请核对';
    }
    remaining();
    watchIdentity(identity, () => { signature = null; remaining(); });
    bind('sample', () => sampleIdentity('B'));
    bind('back',read);
    bind('review', () => { if (validate($('#fill'))) review(); });
    $('#fill').scrollIntoView({ block:'center' });
  }

  function review() {
    const current = { ...c, partyB:identity };
    screen('核对并签字',c.requireFace ? '请先手写签字，再完成人脸核验（模拟）。' : '请核对全文及个人信息，再手写签字。',
      `<div class="reading">${paper(current)}
        <section class="card panel" id="signArea"><div class="row"><h2>${signer}签字</h2>${jump('.document','查看原文')}</div>
          <div id="step"></div></section>
        <div class="actions"><button id="back">返回修改</button>
          <button id="submit" class="primary" disabled>确认签署</button></div>
      </div>`, jump('#signArea','到签字区'));
    renderInk(current);
    bind('back', fill);
    const button = $('#submit');
    function update() {
      $('#warning').hidden = true;
      $('#step').innerHTML = inkBox(signature) + (c.requireFace && signature ? faceControl(signer + '人脸核验') : '');
      bindInk(signature, strokes => {
        signature = strokes;
        update();
        $('#signArea').scrollIntoView({ block:'center' });
      });
      button.disabled = !signature;
      button.textContent = signature && c.requireFace ? '核验并完成签署' : '确认签署';
    }
    update();
    button.onclick = () => busy(button, async () => {
      const form = $('.reading');
      form.inert = true;
      const outcome = $('#outcome')?.value;
      try {
        const { preparedId } = await api('sign/prepare', { identity, signature }, token);
        result(await api('sign/finish', { preparedId, outcome }, token));
      } catch (error) {
        if (['INVALID_LINK','LINK_EXPIRED','SIGNED_CONFLICT'].includes(error.code)) return unavailable(error.message);
        throw error;
      } finally { form.inert = false; }
    });
  }
  read();
}
