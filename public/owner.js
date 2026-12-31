import { $, api, bind, busy, esc, faceControl, icon, identityFields, randomId,
  sampleIdentity, screen, validate, warn, watchIdentity } from './ui.js';
import { paper, inkBox, bindInk, jump } from './paper.js';
import { blank, editor } from './editor.js';

// 每份工作中的草稿按独立 ID 保存，页面内导航时可以分别恢复。
const drafts = new Map();

function progress() {
  return `<aside class="guide card">
    <img src="/contract.svg" alt="">
    <div><h2>签署流程</h2><ol>
      <li><span>1</span><div><strong>填写本人信息</strong><p>选择是否开启双方人脸核验</p></div></li>
      <li><span>2</span><div><strong>起草并签字</strong><p>编辑条款、添加附件，核对全文</p></div></li>
      <li><span>3</span><div><strong>邀请乙方签署</strong><p>乙方填写资料并签字，完成后双方归档</p></div></li>
    </ol></div></aside>`;
}

export function start(source) {
  const state = {
    draftId:randomId(), identity:{}, requireFace:source?.requireFace ?? false,
    content:source ? structuredClone(source.content) : blank(), templates:{},
    previousId:source?.id, source:source ? `修订自 ${source.number} · V${source.version}，原版本保持不变。` : '',
  };
  const remember = resume => { state.resume = resume; drafts.set(state.draftId, state); };
  function invalidate() {
    state.signature = null;
    state.verified = false;
    remember(identify);
  }

  function identify() {
    const saved = Array.from(drafts.values()).reverse().filter(d => d !== state);
    screen(state.previousId ? '修订合同' : '发起签署',state.source || '只需填写您的信息，乙方将在收到邀请后自行填写。',
      `<div class="launch">
        <div>
          <div class="card form person">
            <h2>${icon('person')}甲方信息<button class="text" id="sample">${icon('wand')}虚构示例</button></h2>
            ${identityFields(state.identity)}
          </div>
          <label class="switch card">${icon('camera')}<span><b>双方人脸核验</b><small>您先核验，乙方签字后核验 · 仅模拟</small></span>
            <input type="checkbox" role="switch" id="requireFace" ${state.requireFace ? 'checked' : ''}></label>
          <p class="hint">${icon('shield')}仅供演示，请使用虚构资料。证件格式校验不代表实名。</p>
          <div class="actions"><button class="primary" id="start"></button></div>
          ${saved.length ? `<section class="saved"><h3>当前标签页的草稿</h3>
            ${saved.map((d,i) => `<button ${i ? '' : 'id="continue"'} data-resume="${i}">
              <span>${d.previousId ? '修订' : '新建'} · ${esc(d.content.title || '未命名合同')}</span>继续草稿 →</button>`).join('')}
          </section>` : ''}
        </div>${progress()}
      </div>`);
    for (const el of document.querySelectorAll('[data-resume]')) {
      el.onclick = () => saved[el.dataset.resume].resume();
    }
    watchIdentity(state.identity, invalidate);
    bind('sample', () => sampleIdentity('A'));
    const toggle = $('#requireFace');
    const button = $('#start');
    const label = () => { button.innerHTML = (toggle.checked ? '先核验我的身份' : '开始起草') + icon('arrow'); };
    label();
    toggle.onchange = () => { state.requireFace = toggle.checked; invalidate(); label(); };
    button.onclick = () => {
      if (!validate($('.person'))) return;
      busy(button, async () => {
        const { draftId, identity, requireFace, previousId } = state;
        const inputs = document.querySelectorAll('.launch input, #sample');
        inputs.forEach(input => { input.disabled = true; });
        try {
          const response = await api('draft', { draftId, identity, requireFace, previousId });
          if (!button.isConnected) return;
          Object.assign(state, response);
          if (requireFace && !state.verified) return verify(edit, identify);
          edit();
        } finally {
          inputs.forEach(input => { input.disabled = false; });
        }
      });
    };
  }

  function verify(next, back, reason) {
    remember(() => verify(next, back, reason));
    screen('核验我的身份','本次仅模拟甲方核验。通过后 5 分钟内有效。',
      `<div class="narrow"><div class="card panel">${faceControl('甲方人脸核验')}</div>
        <div class="actions"><button id="back">返回</button><button class="primary" id="verify">开始模拟核验</button></div></div>`);
    if (reason) warn(reason);
    bind('back', back);
    bind('verify', () => busy($('#verify'), async () => {
      const button = $('#verify');
      await api('verify', { draftId:state.draftId, outcome:$('#outcome').value });
      if (button.isConnected) {
        state.verified = true;
        next();
      }
    }));
  }

  function edit() {
    remember(edit);
    editor(state, identify, requestPreview);
  }
  function requestPreview() {
    const button = $('#preview');
    busy(button, async () => {
      const form = $('.edit');
      form.inert = true;
      try {
        const data = await api('preview', { draftId:state.draftId, content:state.content });
        if (!button.isConnected) return;
        Object.assign(state, data);
        preview();
      } catch (error) {
        if (button.isConnected && ['FACE_REQUIRED','FACE_UNAVAILABLE'].includes(error.code)) {
          verify(edit,edit,error.message);
        } else throw error;
      } finally { form.inert = false; }
    });
  }

  function preview() {
    remember(preview);
    screen('预览合同','请核对全文、签署要求、备注和附件。',
      `<div class="reading">${paper({ ...state, partyA:state.identity })}
        <div class="actions" id="decision"><button id="back">返回修改</button>
          <button class="primary" id="toSign">确认无误，去签字</button></div></div>`,jump('#decision','到签字区'));
    bind('back',edit);
    bind('toSign',sign);
  }

  function sign() {
    remember(sign);
    screen('甲方签字','签字保存后，本版合同内容将锁定。',
      `<div class="narrow"><section class="card panel">
        <h2>${esc(state.content.title)}</h2><p>${esc(state.number)} · V${state.version}</p>
        ${inkBox(state.signature)}</section>
        <div class="actions"><button id="back">返回预览</button>
          <button id="issue" class="primary" ${state.signature ? '' : 'disabled'}>确认签字并保存</button></div></div>`);
    bind('back',preview);
    bindInk(state.signature, strokes => { state.signature = strokes; sign(); });
    const button = $('#issue');
    button.onclick = () => busy(button, async () => {
      const { draftId, previewId, signature } = state;
      const controls = $('.narrow');
      controls.inert = true;
      try {
        const c = await api('issue', { draftId, previewId, signature });
        drafts.delete(draftId);
        if (button.isConnected) location.hash = 'contract/' + c.id;
      } catch (error) {
        if (button.isConnected && ['FACE_REQUIRED','FACE_UNAVAILABLE'].includes(error.code)) {
          verify(sign,sign,error.message);
        } else throw error;
      } finally { controls.inert = false; }
    });
  }
  identify();
}
