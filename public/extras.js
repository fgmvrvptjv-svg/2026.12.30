import { api, esc, toast } from './ui.js';
import { sensitive } from './ai-input.js';

function popup(name, title, html) {
  const dialog = document.createElement('dialog');
  dialog.className = 'extra-modal extra-' + name;
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<div class="extra-heading"><strong>${title}</strong>
    <button type="button" aria-label="关闭">×</button></div>${html}`;
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export async function showQR(url) {
  const dialog = popup('qr', '出示签约二维码', '<p role="status">正在本机生成…</p>');
  const status = dialog.querySelector('p');
  try {
    const { image } = await api('qr', { url });
    if (!dialog.open) return;
    status.textContent = '请乙方在同一局域网内扫码签署。持码即可查看合同，请勿公开。';
    const img = new Image();
    img.alt = '乙方签约二维码';
    img.src = image;
    status.before(img);
  } catch (error) {
    status.textContent = error.message;
    status.setAttribute('role', 'alert');
  }
}

function thumbnail(url, i) {
  return `<button type="button" class="extra-view" aria-label="放大图片 ${i + 1}">
    <img src="${esc(url)}" alt="合同附件 ${i + 1}"></button>`;
}

export function gallery(images = []) {
  return images.length ? `<div class="extra-gallery">${images.map(thumbnail).join('')}</div>` : '';
}

document.addEventListener('click', event => {
  const img = event.target.closest('.extra-view')?.querySelector('img');
  if (img) popup('zoom', img.alt, '').append(img.cloneNode());
});

async function readImage(file) {
  if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('仅支持 PNG 或 JPEG 图片。');
  if (file.size > 1024 * 1024) throw new Error('单张图片不能超过 1 MiB。');
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取图片。'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => { throw new Error('图片损坏或格式无效。'); });
  if (img.naturalWidth * img.naturalHeight > 8_000_000) throw new Error('图片不能超过 800 万像素。');
  const response = await api('images', { images: [url] });
  if (!response.ok) throw new Error('上传未完成，请重试。');
  return url;
}

// 每个草稿各自保留上传队列。离开再返回编辑时，也必须处理未完成或失败的项。
const queues = new WeakMap();
export function mountImages(container, images, audience = '乙方可见') {
  const state = queues.get(images) || { items: images.map(url => ({ url })), rejected: false };
  queues.set(images, state);
  const items = state.items;

  function changed() {
    images.splice(0, images.length, ...items.filter(item => item.url).map(item => item.url));
    state.render();
    if (state.container.isConnected) state.container.dispatchEvent(new Event('imageschange', { bubbles: true }));
  }

  async function upload(item, file) {
    item.pending = true;
    item.file = file;
    item.error = '';
    // 开始上传时即失效原预览，离开表单后不得由迟到的回执恢复已放弃的草稿。
    changed();
    try {
      item.url = await readImage(file);
      delete item.file;
    } catch (error) {
      item.error = error.message;
    } finally {
      item.pending = false;
      if (items.includes(item)) changed();
    }
  }

  function render() {
    container.innerHTML = `<div class="extra-thumbs">
      ${items.map((item, i) => `<div class="extra-image" data-index="${i}">
        ${item.pending ? '<span>上传中…</span>' : item.url ? thumbnail(item.url, i) : '<span>上传失败</span>'}
        ${item.error ? `<button type="button" data-action="retry">重试</button>` : ''}
        ${!item.pending ? '<button type="button" data-action="replace">替换</button>' : ''}
        <button type="button" data-action="remove">删除</button>
      </div>`).join('')}
      <button type="button" class="extra-add" aria-label="添加图片">＋</button>
      <input type="file" id="imageFiles" accept="image/png,image/jpeg" multiple hidden>
    </div>
    <p class="extra-help">${audience} · 最多 4 张 PNG / JPEG，每张 ≤ 1 MiB、800 万像素</p>
    ${items.map((item, i) => item.error ? `<p class="extra-warning" role="alert">第 ${i + 1} 张上传失败，${esc(item.error)}</p>` : '').join('')}
    ${state.rejected ? '<p class="extra-warning" role="alert">最多上传 4 张图片，本次选择全部未添加。<button type="button" class="extra-dismiss">知道了</button></p>' : ''}`;

    const picker = container.querySelector('#imageFiles');
    let replaceIndex = null;
    container.querySelector('.extra-add').onclick = () => {
      picker.multiple = true;
      replaceIndex = null;
      picker.click();
    };
    container.querySelectorAll('[data-action]').forEach(button => {
      const i = Number(button.closest('.extra-image').dataset.index);
      button.onclick = () => {
        if (button.dataset.action === 'remove') {
          items.splice(i, 1);
          state.rejected = false;
          changed();
        } else if (button.dataset.action === 'retry') {
          upload(items[i], items[i].file);
        } else {
          replaceIndex = i;
          picker.multiple = false;
          picker.click();
        }
      };
    });
    const dismiss = container.querySelector('.extra-dismiss');
    if (dismiss) dismiss.onclick = () => { state.rejected = false; render(); };
    picker.onchange = () => {
      const files = [...picker.files];
      if (!files.length) return;
      state.rejected = replaceIndex == null && items.length + files.length > 4;
      if (state.rejected) return render();
      if (replaceIndex != null) return upload(items[replaceIndex], files[0]);
      for (const file of files) {
        const item = {};
        items.push(item);
        upload(item, file);
      }
    };
  }

  state.container = container;
  state.render = render;
  render();
  return () => {
    if (!state.rejected && items.every(item => !item.pending && !item.error)) return true;
    container.scrollIntoView({ block: 'center' });
    toast(items.some(item => item.pending) ? '图片上传中，请稍候' : '请先处理图片上传提示');
    return false;
  };
}

const labels = {
  title: '合同名称', amount: '金额', startDate: '开始日期', endDate: '结束日期',
  terms: '合同条款', notes: '备注',
};

export function openAI(onApply) {
  const dialog = popup('ai', 'AI 一键生成 · 待接入', `
    <p>根据描述建议合同信息、条款及备注。当前未连接大模型，仅可用本地替身测试。</p>
    <label for="description">合同描述</label>
    <textarea id="description" rows="4" placeholder="只写虚构事项，请勿提供证件、电话、签名、人脸或图片"></textarea>
    <button type="button" id="suggest" class="extra-primary">预览候选</button>
    <div role="alert" class="extra-warning" hidden></div>
    <div id="suggestions" hidden></div>`);
  const input = dialog.querySelector('#description');
  const submit = dialog.querySelector('#suggest');
  const warning = dialog.querySelector('[role=alert]');
  const preview = dialog.querySelector('#suggestions');
  function resetPreview() {
    warning.hidden = preview.hidden = true;
    preview.replaceChildren();
  }
  input.oninput = resetPreview;
  submit.onclick = async () => {
    input.disabled = submit.disabled = true;
    resetPreview();
    try {
      const description = input.value;
      if (!description.trim() || description.length > 1000) throw new Error('请输入 1 至 1000 字的普通描述。');
      if (sensitive(description)) {
        throw new Error('请勿提供证件、电话、签名、人脸或图片。');
      }
      const { fields, missing } = await api('ai', { description });
      if (!dialog.open) return;
      preview.innerHTML = `<strong>本地测试候选</strong>
        ${Object.entries(fields).map(([key, value]) => `<p>${labels[key]}</p><div>${esc(value)}</div>`).join('')}
        ${missing.length ? `<p>待手动核对或补充：${missing.map(key => labels[key]).join('、')}</p>` : ''}
        <p>请逐项确认。仅填入空白项，已填写的内容会保留。</p>
        <button type="button" class="extra-primary" id="applySuggestions">确认填入空白项</button>`;
      preview.hidden = false;
      preview.querySelector('button').onclick = () => {
        onApply(fields);
        dialog.close();
      };
      preview.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      warning.hidden = false;
      warning.textContent = error.message;
    } finally {
      input.disabled = submit.disabled = false;
    }
  };
}
