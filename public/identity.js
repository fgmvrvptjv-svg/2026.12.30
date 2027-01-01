import { $, bind, busy, faceControl, icon, identityFields, sampleIdentity, validate, watchIdentity } from './ui.js';
import { roleField } from './fields.js';
import { idTypes, roles } from './templates.js';

export function identityPanel({ content, identity, requireFace }) {
  const receipt = content.type === 'receipt';
  return `<div class="card form person">
    <h2>${icon('person')}${roles(content)[0]}信息<button class="text" id="sample">${icon('wand')}虚构示例</button></h2>
    ${content.type === 'loan' ? roleField(content) : ''}
    ${receipt ? `<label class="field">收款人证件类型<select id="idType">${idTypes.map(type =>
      `<option ${type === identity.idType ? 'selected' : ''}>${type}</option>`).join('')}</select></label>` : ''}
    ${identityFields(identity,receipt)}
    ${receipt ? '' : `<label class="switch card">${icon('camera')}<span><b>双方人脸核验</b>
      <small>您先核验，对方手写后核验 · 仅模拟</small></span>
      <input type="checkbox" role="switch" id="requireFace" ${requireFace ? 'checked' : ''}></label>`}
    <div class="row confirm-identity"><small id="identityStatus" role="status"></small>
      <button id="start"></button></div>
    <p id="changed" role="status" hidden></p>
    <div id="verification"></div>
  </div>`;
}

// 同页保存与预览共用一条身份提交路径。离开页面后的回执不得解锁其他草稿。
export function mountIdentity(state, { submit, remember, change }, refresh) {
  const form = $('.edit');
  const business = $('.business');
  const toggle = $('#requireFace');
  const role = $('#ownerRole');
  const type = $('#idType');
  const start = $('#start');
  const status = $('#identityStatus');
  const verify = $('#verification');
  const hint = $('#changed');

  function update() {
    const locked = state.requireFace && !state.verified;
    business.disabled = locked;
    $('#preview').disabled = locked;
    start.textContent = locked ? '先核验我的身份' : '保存本人资料';
    start.classList.toggle('primary', locked);
    status.classList.toggle('confirmed', Boolean(state.partyA));
    status.textContent = locked ? '请先完成模拟核验，再填写下方内容。' :
      state.partyA ? '资料已保存' + (state.verified ? ' · 模拟核验通过' : '') : '预览时会一并保存本人资料。';
    verify.replaceChildren();
    if (locked && state.partyA) {
      verify.innerHTML = faceControl('甲方人脸核验') +
        '<button class="primary" id="verify">开始模拟核验</button>';
      start.hidden = true;
      const button = $('#verify');
      bind('verify', () => busy(button, async () => {
        form.inert = true;
        try {
          await submit(state, button, 'verify', { outcome:$('#outcome').value });
          if (!form.isConnected) return;
          state.verified = true;
          hint.hidden = true;
          update();
          business.scrollIntoView({ block:'start' });
        } finally { form.inert = false; }
      }));
    } else start.hidden = false;
    refresh();
  }

  function changed() {
    state.dirtyIdentity = true;
    state.partyA = state.previewId = state.signature = null;
    state.verified = false;
    if (state.identityVersion) {
      hint.hidden = false;
      hint.textContent = '本人资料已更改，请重新核对。' + (state.requireFace ? '需重新核验并签字。' : '需重新签字。');
    }
    remember();
    update();
  }

  watchIdentity(state.identity, changed);
  if (type) type.onchange = () => {
    state.identity.idType = type.value;
    changed();
  };
  if (toggle) toggle.onchange = () => {
    state.requireFace = toggle.checked;
    changed();
  };
  if (role) {
    role.disabled = Boolean(state.previousId);
    role.onchange = () => {
      const requested = role.value;
      role.value = state.content.ownerRole;
      if (requested !== role.value) change(requested);
    };
  }
  bind('sample', () => sampleIdentity('A'));
  update();

  function valid() {
    const values = { name:$('#name').value, phone:$('#phone').value, idCard:$('#idCard').value };
    if (type) values.idType = type.value;
    if (Object.keys(values).some(key => values[key] !== state.identity[key]) ||
        Boolean(toggle?.checked) !== state.requireFace) {
      Object.assign(state.identity, values);
      state.requireFace = Boolean(toggle?.checked);
      changed();
    }
    return validate($('.person'));
  }

  async function save(button) {
    if (state.dirtyIdentity) {
      state.identityVersion++;
      state.dirtyIdentity = false;
    }
    const { identity, requireFace, previousId, content } = state;
    const data = await submit(state, button, 'draft', {
      identity:{ ...identity, idCard:identity.idCard.toUpperCase() }, requireFace,
      previousId, type:content.type, ownerRole:content.ownerRole,
    });
    if (!form.isConnected) return false;
    // 资料回执从不恢复旧的 previewId。只有当前全文预览成功才可进入签字。
    const { partyA, verified, contractId, number, version } = data;
    Object.assign(state, { partyA, verified, contractId, number, version });
    hint.hidden = true;
    update();
    if (business.disabled) verify.scrollIntoView({ block:'center' });
    return !business.disabled;
  }
  bind('start', () => {
    if (!valid()) return;
    remember();
    busy(start, async () => {
      form.inert = true;
      try { await save(start); }
      finally { form.inert = false; }
    });
  });
  return { valid, save };
}
