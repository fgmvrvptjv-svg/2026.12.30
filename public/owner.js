import { $, api, bind, busy, esc, faceControl, icon, identityFields, randomId,
  sampleIdentity, screen, validate, warn, watchIdentity } from './ui.js';
import { paper, matchesParty, inkBox, bindInk, jump } from './paper.js';
import { blank, editor } from './editor.js';

// 每份工作中的草稿按独立 ID 保存，页面内导航时可以分别恢复。
const drafts = new Map();

// 从提交资料到核对回执，所有甲方写请求都使用发起时的同一份资料版本。
async function submit(state, button, path, fields) {
  const { draftId, identityVersion } = state;
  try {
    const data = await api(path, { draftId, identityVersion, ...fields });
    if ((path === 'draft' || path === 'preview') &&
        (data.draftId !== draftId || data.identityVersion !== identityVersion ||
         data.requireFace !== state.requireFace || !matchesParty(state.identity, data.partyA))) {
      throw Object.assign(new Error('甲方资料不一致，请重新核对本人信息。'), { code:'IDENTITY_CHANGED' });
    }
    return data;
  } catch (error) {
    if (error.code === 'IDENTITY_CHANGED' && button.isConnected && state.identityVersion === identityVersion) {
      state.recheck(error);
    }
    throw error;
  }
}

export function pendingIssues() {
  return Array.from(drafts.values()).filter(d => d.awaiting).map(d => d.contractId);
}

// 服务端在建草稿时预留每个版本的唯一 ID。不要按标题、系列编号或列表位置清理。
export function syncIssued(contracts) {
  const issued = new Set(contracts.filter(c => c.role === 'owner' && !c.legacy).map(c => c.id));
  for (const d of drafts.values()) {
    if (!issued.has(d.contractId)) continue;
    drafts.delete(d.draftId);
    const entry = document.querySelector(`[data-check="${d.draftId}"]`);
    if (entry) {
      entry.outerHTML = `<p>合同已签发，<a href="#contract/${d.contractId}">查看原件或修订</a></p>`;
    }
  }
}

function checkReceipt(d, button) {
  return busy(button, async () => {
    // 请求仍在等待响应时只能确认成功，列表暂时为空不能证明未签发。
    if (d.sending) {
      const { contracts } = await api('contracts');
      if (!button.isConnected) return;
      syncIssued(contracts);
      if (drafts.has(d.draftId)) return warn('签发请求仍在处理中，请稍后再查询。');
      location.hash = 'contract/' + d.contractId;
      return;
    }
    const { draftId, previewId } = d;
    try {
      const result = await submit(d, button, 'issue/resolve', { previewId });
      if (!button.isConnected || result.contractId !== d.contractId) return;
      if (result.issued) {
        drafts.delete(draftId);
        location.hash = 'contract/' + d.contractId;
        return;
      }
      if (result.issued !== false) return;
    } catch (error) {
      // 仅在服务器确认未签发且本次预览已被替换时恢复，不能使用另一份预览签字。
      if (error.code !== 'PREVIEW_CHANGED') throw error;
    }
    if (!button.isConnected || !drafts.has(draftId) || d.previewId !== previewId) return;
    d.previewId = null;
    d.awaiting = false;
    d.resume();
  });
}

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
    draftId:randomId(), identity:{}, identityVersion:0, requireFace:source?.requireFace ?? false, recheck,
    content:source ? structuredClone(source.content) : blank(), templates:{},
    previousId:source?.id, source:source ? `修订自 ${source.number} · V${source.version}，原版本保持不变。` : '',
  };
  const remember = resume => { state.resume = resume; drafts.set(state.draftId, state); };
  let identityDirty = true;
  function invalidate() {
    identityDirty = true;
    state.partyA = null;
    state.previewId = null;
    state.signature = null;
    state.verified = false;
    remember(identify);
  }

  function recheck(error) {
    // 仅使用服务端版本作为下次提交的起点，不替换本地填写资料或自动重签。
    if (Number.isSafeInteger(error.identityVersion)) {
      state.identityVersion = Math.max(state.identityVersion, error.identityVersion);
    }
    state.awaiting = false;
    invalidate();
    identify();
    warn(error.message);
  }

  function identify() {
    const saved = Array.from(drafts.values()).reverse().filter(d => d !== state);
    const ready = saved.filter(d => !d.awaiting);
    const checking = saved.filter(d => d.awaiting);
    screen(state.previousId ? '修订合同' : '发起签署',state.source || '只需填写您的信息，乙方将在收到邀请后自行填写。',
      `<div class="launch">
        <div>
          <div class="card form person">
            <h2>${icon('person')}甲方信息<button class="text" id="sample">${icon('wand')}虚构示例</button></h2>
            ${identityFields(state.identity)}
          </div>
          <label class="switch card">${icon('camera')}<span><b>双方人脸核验</b><small>您先核验，乙方签字后核验 · 仅模拟</small></span>
            <input type="checkbox" role="switch" id="requireFace" ${state.requireFace ? 'checked' : ''}></label>
          <p id="changed" class="hint" role="status" hidden></p>
          <p class="hint">${icon('shield')}仅供演示，请使用虚构资料。证件格式校验不代表实名。</p>
          <div class="actions"><button class="primary" id="start"></button></div>
          ${checking.length ? `<section class="saved">
            ${checking.map(d => `<button data-check="${d.draftId}">
              <span>${esc(d.content.title)}</span>查询签发结果 →</button>`).join('')}
          </section>` : ''}
          ${ready.length ? `<section class="saved"><h3>当前标签页的草稿</h3>
            ${ready.map((d,i) => `<button ${i ? '' : 'id="continue"'} data-resume="${i}">
              <span>${d.previousId ? '修订' : '新建'} · ${esc(d.content.title || '未命名合同')}</span>继续草稿 →</button>`).join('')}
          </section>` : ''}
        </div>${progress()}
      </div>`);
    for (const el of document.querySelectorAll('[data-resume]')) {
      el.onclick = () => ready[el.dataset.resume].resume();
    }
    for (const el of document.querySelectorAll('[data-check]')) {
      el.onclick = () => checkReceipt(drafts.get(el.dataset.check), el);
    }
    function changed() {
      invalidate();
      if (!state.identityVersion) return;
      const hint = $('#changed');
      hint.hidden = false;
      hint.textContent = '甲方资料已更改，请重新核对。' +
        (state.requireFace ? '需重新核验并签字。' : '需重新签字。');
    }
    watchIdentity(state.identity, changed);
    bind('sample', () => sampleIdentity('A'));
    const toggle = $('#requireFace');
    const button = $('#start');
    const label = () => { button.innerHTML = (toggle.checked ? '先核验我的身份' : '开始起草') + icon('arrow'); };
    label();
    toggle.onchange = () => { state.requireFace = toggle.checked; changed(); label(); };
    button.onclick = () => {
      if (!validate($('.person'))) return;
      busy(button, async () => {
        // 快照在等待浏览器身份之前创建，避免继续草稿后修改同一对象。
        const identity = { name:$('#name').value, phone:$('#phone').value, idCard:$('#idCard').value.toUpperCase() };
        if (toggle.checked !== state.requireFace || Object.keys(identity).some(k => state.identity[k] !== identity[k])) {
          Object.assign(state.identity, identity);
          state.requireFace = toggle.checked;
          invalidate();
        }
        if (identityDirty) {
          state.identityVersion++;
          identityDirty = false;
        }
        remember(identify);
        const { requireFace, previousId } = state;
        const inputs = document.querySelectorAll('.launch input, #sample');
        inputs.forEach(input => { input.disabled = true; });
        try {
          const response = await submit(state, button, 'draft', { identity, requireFace, previousId });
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
      await submit(state, button, 'verify', { outcome:$('#outcome').value });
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
  function requestPreview(button = $('#preview'), next = preview) {
    busy(button, async () => {
      const form = $('.edit') || $('.reading');
      form.inert = true;
      try {
        const data = await submit(state, button, 'preview', { content:state.content });
        if (!button.isConnected) return;
        Object.assign(state, data);
        next();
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
      `<div class="reading">${paper(state)}
        <div class="actions" id="decision"><button id="back">返回修改</button>
          <button class="primary" id="toSign">确认无误，去签字</button></div></div>`,jump('#decision','到签字区'));
    bind('back',edit);
    bind('toSign', () => state.previewId ? sign() : requestPreview($('#toSign'), sign));
  }

  function sign() {
    remember(sign);
    screen('甲方签字',state.previewId ? '签字保存后，本版合同内容将锁定。' :
      '已确认未签发，原请求已失效。笔迹已保留，请重新核对全文后再保存。',
      `<div class="narrow"><section class="card panel">
        <h2>${esc(state.content.title)}</h2><p>${esc(state.number)} · V${state.version}</p>
        ${inkBox(state.signature)}</section>
        <div class="actions"><button id="back">返回预览</button>
          <button id="issue" class="primary" ${state.signature ? '' : 'disabled'}>确认签字并保存</button></div></div>`);
    bind('back',preview);
    bindInk(state.signature, strokes => { state.signature = strokes; sign(); });
    const button = $('#issue');
    if (!state.previewId) {
      button.textContent = '重新核对全文';
      button.onclick = preview;
      return;
    }
    button.onclick = () => busy(button, async () => {
      const { previewId, signature } = state;
      const controls = $('.narrow');
      const retrying = state.awaiting;
      controls.inert = true;
      state.sending = state.awaiting = true;
      button.textContent = '正在签发，请稍候…';
      try {
        const c = await submit(state, button, 'issue', { previewId, signature });
        syncIssued([c]);
        if (button.isConnected) location.hash = 'contract/' + c.id;
      } catch (error) {
        if (!button.isConnected) return;
        if (!retrying && ['FACE_REQUIRED','FACE_UNAVAILABLE'].includes(error.code)) {
          state.awaiting = false;
          return verify(sign, sign, error.message);
        }
        // 网络失败不代表服务端没有写入。查明之前只允许原样重试，禁止修改原笔迹或正文。
        $('#write').disabled = true;
        const back = $('#back');
        back.textContent = '查询签发结果';
        back.onclick = async () => {
          button.disabled = true;
          try { await checkReceipt(state, back); }
          finally { button.disabled = false; }
        };
        button.textContent = '原样重试';
        warn(error.message + ' 请查询签发结果或原样重试。');
      } finally {
        state.sending = false;
        controls.inert = false;
      }
    });
  }
  identify();
}
