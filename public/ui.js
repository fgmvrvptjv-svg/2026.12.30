import { idTypes, validCard } from './templates.js';

export const $ = selector => document.querySelector(selector);
export const app = $('#app');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = text => String(text ?? '').replace(/[&<>"']/g, c => entities[c]);
export const time = date => new Date(date).toLocaleString('zh-CN', { hour12: false });

const paths = {
  camera: 'M4 7V4h4m8 0h4v3M4 17v3h4m8 0h4v-3M9 9v2m6-2v2m-6 3q3 4 6 0',
  down: 'm6 9 6 6 6-6',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM15 14v3h4m2-3v1m-6 6h1m5-2v2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  star: 'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8M8 16h6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  check: 'm4 12 5 5L20 6',
  shield: 'm12 2 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5zM8 11l3 3 5-5',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  wand: 'm3 18 12-12 3 3L6 21zM12 9l3 3M6 3v5M3.5 5.5h5M19 14v6M16 17h6M19 2v2M18 3h2',
  pen: 'M12 20h9M4 15 16 3a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1zM14 5l5 5',
};
export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

export async function api(path, body, token) {
  const headers = { 'X-Actor': await participant };
  if (token) headers.Authorization = 'Bearer ' + token;
  const options = { headers, signal: AbortSignal.timeout(path === 'convert' ? 75000 : 15000) };
  if (body) {
    headers['Content-Type'] = 'application/json';
    options.method = 'POST';
    options.body = JSON.stringify(body);
  }
  let response, data;
  try {
    response = await fetch('/api/' + path, options);
    data = await response.json();
  } catch {
    throw new Error('连接本地服务失败，请检查服务状态后重试。');
  }
  if (!response.ok) throw Object.assign(new Error(data.error), {
    code: data.code, identityVersion: data.identityVersion, issuedId: data.issuedId,
  });
  return data;
}

let toastTimer;
export function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 2800);
}

export function warn(message) {
  const alert = $('#warning');
  const actions = $('#verify') ? $('#verification') || $('.actions') : $('.actions');
  if (actions) actions.before(alert);
  alert.textContent = message;
  alert.hidden = false;
  alert.scrollIntoView({ block: 'nearest' });
}

export function screen(title, subtitle, content, extra = '') {
  $('#toast').hidden = true;
  document.title = title + ' · 合签';
  app.innerHTML = `<div class="heading"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>${extra}</div>
    ${content}<div id="warning" role="alert" hidden></div>`;
  app.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export function unavailable(message) {
  screen('暂时无法打开', '', `<div class="card empty"><h2 role="alert">${esc(message)}</h2>
    <button id="retry">重新加载</button></div>`);
  $('#retry').onclick = () => location.reload();
}


// 浏览器分区内的一份本地演示身份。首次并行开页由 IndexedDB 的读写事务串行化。
export function randomId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const n = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
    return (c === 'x' ? n : (n & 3) | 8).toString(16);
  });
}
export const participant = new Promise((resolve, reject) => {
  const request = indexedDB.open('heqian', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('identity');
  request.onerror = reject;
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction('identity', 'readwrite');
    const store = tx.objectStore('identity');
    const read = store.get('actor');
    let key;
    read.onsuccess = () => {
      key = read.result;
      if (!key) {
        key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
          .replaceAll('+', '-').replaceAll('/', '_').replace('=', '');
        store.put(key, 'actor');
      }
    };
    tx.oncomplete = () => { db.close(); resolve(key); };
    tx.onabort = reject;
  };
}).catch(() => '');

export function bind(id, action) {
  const button = $('#' + id);
  if (button) button.onclick = action;
}

export async function busy(button, job) {
  if (button.disabled) return;
  button.disabled = true;
  $('#warning').hidden = true;
  try {
    await job();
  } catch (error) {
    if (button.isConnected) warn(error.message);
  } finally {
    button.disabled = false;
  }
}

export function field(id, label, value, placeholder, attrs = '') {
  return `<label class="field">${label}<input required name="${id}" id="${id}" value="${esc(value)}"
    placeholder="${placeholder}" ${attrs}></label>`;
}
export function identityFields(person = {}, receipt = false) {
  return `<div class="identity">
    ${field('name','姓名',person.name,'请输入本人姓名')}
    ${field('phone','手机号',person.phone,'请输入 11 位手机号','type="tel" inputmode="numeric"')}
    ${field('idCard',receipt ? '证件号' : '身份证号',person.idCard,receipt ? '请输入所选证件号码' : '请输入 18 位身份证号','type="text" autocapitalize="characters"')}
  </div>`;
}
export function sampleIdentity(role) {
  const person = { name:role === 'A' ? '林小样' : '周小舟',
    phone:'1' + '0'.repeat(9) + (role === 'A' ? '1' : '2'),
    idCard:'0'.repeat(16) + (role === 'A' ? '1X' : '2x') };
  for (const [key, value] of Object.entries(person)) {
    const el = $('#' + key);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles:true }));
  }
  toast('已填入虚构演示资料');
}
export function faceControl(label) {
  return `<div class="face"><h2>${icon('camera')}${label} · 模拟</h2>
    <p>本地模拟，不采集人脸，不代表实名。</p>
    <label class="field">模拟场景<select id="outcome">
      <option value="pass">模拟通过</option><option value="fail">模拟失败</option>
      <option value="cancel">模拟取消</option><option value="timeout">模拟超时</option>
      <option value="expired">模拟过期</option><option value="off">模拟未配置</option>
    </select></label></div>`;
}

const titles = {
  name:'姓名', phone:'手机号', idCard:'身份证号', title:'合同名称', address:'房屋地址',
  startDate:'开始日期', endDate:'结束日期', amount:'金额', deposit:'押金', terms:'合同正文', notes:'合同备注',
};
const limits = { name:40, title:80, address:200, terms:10000, notes:2000 };
export function validate(container) {
  for (const el of container.querySelectorAll('input,textarea')) {
    const { value, id } = el;
    if (!titles[id]) continue;
    let error = '';
    if (el.required && !value.trim()) error = '请填写' + titles[id];
    else if (value.length > limits[id]) error = titles[id] + '最多 ' + limits[id] + ' 个字符，已保留原文，请修改。';
    else if (id === 'phone' && !/^1\d{10}$/.test(value)) error = '请输入以 1 开头的 11 位手机号';
    else if (id === 'idCard' && !validCard($('#idType')?.value || idTypes[0],value)) {
      error = $('#idType') && $('#idType').value !== idTypes[0] ? '请输入 3 到 30 位证件号，可含字母、数字或连字符' :
        '请输入 18 位身份证号，末位可为 X 或 x';
    }
    else if (id === 'amount' || id === 'deposit') {
      if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value) || (id === 'amount' && !Number(value))) {
        error = titles[id] + (id === 'amount' ? '应大于零' : '应为非负数') + '，整数最多 10 位，小数最多 2 位';
      }
    } else if (id === 'endDate' && value < $('#startDate').value) error = '结束日期不得早于开始日期';
    else if (el.type === 'date' && !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) error = '请输入有效日期';
    el.setCustomValidity(error);
    if (error) {
      el.focus();
      el.reportValidity();
      return false;
    }
  }
  return true;
}

export function watchIdentity(person, changed) {
  for (const key of ['name', 'phone', 'idCard']) {
    const input = $('#' + key);
    input.oninput = () => {
      if (person[key] !== input.value) {
        person[key] = input.value;
        changed();
      }
    };
  }
}
