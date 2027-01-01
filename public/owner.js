import { $, api, bind, busy, esc, faceControl, randomId, screen, warn } from './ui.js';
import { paper, matchesParty, inkBox, bindInk, jump } from './paper.js';
import { editor } from './editor.js';
import { blank, roles, idTypes } from './templates.js';
import { choose, confirmChange } from './launch.js';

// 每份工作中的草稿按独立 ID 保存，页面内导航时可以分别恢复。
const drafts = new Map();

// 从提交资料到核对回执，所有甲方写请求都使用发起时的同一份资料版本。
async function submit(state, button, path, fields) {
  const { draftId, identityVersion } = state;
  try {
    const data = await api(path, { draftId, identityVersion, ...fields });
    if ((path === 'draft' || path === 'preview') &&
        (data.draftId !== draftId || data.identityVersion !== identityVersion ||
         data.type !== state.content.type || data.ownerRole !== state.content.ownerRole ||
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

export function start(source) {
  if (!source) return choose(drafts, type => compose(type), checkReceipt);
  if (source.status === 'draft') {
    const previous = drafts.get(source.draftId);
    if (previous?.revision === source.revision) return previous.resume();
    if (previous) previous.separate();
    return compose('complaint',source);
  }
  compose(source.content.type, source);
}

export function compose(type, source, role) {
  const complaint = type === 'complaint';
  const receipt = type === 'receipt';
  const content = blank(type);
  if (source) {
    // 仅复制当前模板支持的输入，历史原件和已生成的排版快照保持原样。
    for (const key of Object.keys(content)) {
      if (Object.hasOwn(source.content,key)) content[key] = structuredClone(source.content[key]);
    }
    if (receipt) content.payerPhone = content.payerIdCard = '';
  }
  if (role) content.ownerRole = role;
  const state = {
    draftId:source?.draftId && complaint ? source.draftId : randomId(),
    identity:receipt ? { idType:idTypes[0] } : {}, dirtyIdentity:true, identityVersion:0,
    requireFace:source?.requireFace ?? false, content, recheck,
    ...(source && !complaint && { previousId:source.id,
      source:`修订自 ${source.number} · V${source.version}，原版本保持不变。${receipt ? '请重新核对并填写证件和电话。' : ''}` }),
    ...(complaint && { revision:source?.revision || 0, number:source?.number, version:1 }),
  };
  const remember = (resume = edit) => {
    state.resume = resume;
    drafts.set(state.draftId,state);
  };

  // 打开较新的库中版本时，旧页面的修改只能另存，不得覆盖另一份新稿。
  state.separate = () => {
    drafts.delete(state.draftId);
    state.draftId = randomId();
    state.number = undefined;
    state.revision = 0;
    state.source = '此页是保留的修改副本，保存后会另建草稿。';
    remember();
  };

  function recheck(error) {
    if (Number.isSafeInteger(error.identityVersion)) {
      state.identityVersion = Math.max(state.identityVersion, error.identityVersion);
    }
    state.awaiting = state.verified = false;
    state.dirtyIdentity = true;
    state.partyA = state.previewId = state.signature = null;
    remember();
    edit();
    warn(error.message);
  }

  function change(role) {
    const next = keep => {
      if (keep) {
        state.signature = state.previewId = null;
        remember();
      } else drafts.delete(state.draftId);
      if (role) compose(type,null,role);
      else start();
    };
    if (drafts.has(state.draftId) || source) confirmChange(state,role,next);
    else next(false);
  }

  function edit() {
    if (drafts.has(state.draftId)) remember();
    editor(state, { remember, change, submit, saveDraft,
      preview:button => complaint ? preview() : requestPreview(button,preview) });
  }

  function saveDraft(button) {
    const { draftId, revision } = state;
    const snapshot = structuredClone(content);
    remember();
    return busy(button, async () => {
      const form = $('.edit') || $('.reading');
      form.inert = true;
      try {
        const result = await api('complaint',{ draftId, revision, content:snapshot });
        if (result.draftId !== draftId || result.status !== 'draft') return;
        document.querySelector('[data-library]')?.dispatchEvent(new Event('draftsaved'));
        if (state.draftId !== draftId || revision !== state.revision) return;
        state.revision = result.revision;
        state.number = result.number;
        if (!button.isConnected) return;
        drafts.delete(draftId);
        location.hash = 'contract/' + result.id;
      } catch (error) {
        if (error.code !== 'DRAFT_CHANGED' || !button.isConnected) throw error;
        state.separate();
        edit();
        warn('文书草稿已在其他页面更新。本页修改已保留，保存将另建一份。可从「我的合同」查看最新原稿。');
      } finally { form.inert = false; }
    });
  }

  // 核验超时回到同页重验。签发时如未改动资料与正文，允许保留笔迹。
  function expired(error, signing = false) {
    state.verified = false;
    if (!signing) {
      edit();
      warn(error.message);
      return;
    }
    remember(() => expired(error,true));
    screen('重新核验本人身份','原签名已保留，核验通过后请确认保存。',
      `<div class="narrow"><div class="card panel">${faceControl('甲方人脸核验')}</div>
        <div class="actions"><button id="back">返回</button><button class="primary" id="verify">开始模拟核验</button></div></div>`);
    warn(error.message);
    bind('back', sign);
    const button = $('#verify');
    bind('verify', () => busy(button, async () => {
      await submit(state,button,'verify',{ outcome:$('#outcome').value });
      if (!button.isConnected) return;
      state.verified = true;
      sign();
    }));
  }

  async function requestPreview(button,next) {
    try {
      const data = await submit(state,button,'preview',{ content:structuredClone(content) });
      if (!button.isConnected) return;
      Object.assign(state,data);
      next();
    } catch (error) {
      if (button.isConnected && ['FACE_REQUIRED','FACE_UNAVAILABLE'].includes(error.code)) expired(error);
      else throw error;
    }
  }

  function preview() {
    remember(preview);
    screen(complaint ? '文书草稿，供核对' : receipt ? '核对收据' : '预览合同',
      complaint ? '保存后仍可编辑，不会向被告或法院发送。' : '请核对全文、签署要求、备注和附件。',
      `<div class="reading">${paper(state)}
        <div class="actions" id="decision"><button id="back">返回修改</button>
          ${complaint ? '<button class="primary" id="saveDraft">保存草稿</button>' :
            '<button class="primary" id="toSign">确认无误，去签字</button>'}</div></div>`,
      jump('#decision',complaint ? '到保存区' : '到签字区'));
    bind('back',edit);
    bind('saveDraft', () => saveDraft($('#saveDraft')));
    bind('toSign', () => {
      if (state.previewId) return sign();
      const button = $('#toSign');
      busy(button, async () => {
        const form = $('.reading');
        form.inert = true;
        try { await requestPreview(button,sign); }
        finally { form.inert = false; }
      });
    });
  }

  function sign() {
    remember(sign);
    screen(roles(content)[0] + '签字',state.previewId ? '签字保存后，本版内容将锁定。' :
      '已确认未签发，原请求已失效。笔迹已保留，请重新核对全文后再保存。',
      `<div class="narrow"><section class="card panel">
        <h2>${esc(state.content.title)}</h2><p>${esc(state.number)} · V${state.version}</p>
        ${inkBox(state.signature)}</section>
        <div class="actions"><button id="back">返回预览</button>
          <button id="issue" class="primary" ${state.signature ? '' : 'disabled'}>${receipt ? '确认签字并开具' : '确认签字并保存'}</button></div></div>`);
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
          return expired(error,true);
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
  edit();
}
