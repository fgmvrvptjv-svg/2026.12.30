export const $ = selector => document.querySelector(selector);
export const app = $('#app');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = text => String(text ?? '').replace(/[&<>"']/g, c => entities[c]);
export const time = date => new Date(date).toLocaleString('zh-CN', { hour12: false });

const paths = {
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
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  const options = { headers, signal: AbortSignal.timeout(15000) };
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
  if (!response.ok) throw Object.assign(new Error(data.error), { code: data.code });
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
  const panel = $('.panel');
  if (panel) panel.after(alert);
  alert.textContent = message;
  alert.hidden = false;
  alert.scrollIntoView({ block: 'nearest' });
}

export function screen(title, subtitle, content, extra = '') {
  $('#toast').hidden = true;
  document.title = title + ' · 墨契';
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

export function field(id, label, value, placeholder, attrs = '', wide = false) {
  return `<label class="field ${wide ? 'wide' : ''}">${label}
    <input required name="${id}" id="${id}" value="${esc(value)}" placeholder="${placeholder}" ${attrs}>
  </label>`;
}

export function phoneField(value) {
  return field('phone', '手机号', value, '请输入 11 位手机号',
    'type="tel" maxlength="11" pattern="1[0-9]{10}" title="请输入以 1 开头的 11 位手机号"');
}

export function validate(form) {
  for (const control of form.querySelectorAll('[required]')) {
    const label = control.labels[0].firstChild.textContent.trim();
    control.setCustomValidity(control.value.trim() ? '' : '请填写' + label);
    if (control.validity.patternMismatch) control.setCustomValidity(control.title);
    if (control.validity.rangeOverflow || control.validity.rangeUnderflow) {
      control.setCustomValidity(label + '的年份应在 1000 至 9999 之间');
    }
    if (control.id === 'amount' && Number(control.value) <= 0) control.setCustomValidity('请输入大于 0 的金额');
    if (control.id === 'endDate' && control.value < $('#startDate').value) {
      control.setCustomValidity('结束日期不得早于开始日期');
    }
    if (!control.reportValidity()) return false;
  }
  return true;
}
