// 每笔保存为相对坐标。编辑与展示始终使用同一张 5:2 的纸，旋转时只需重绘。
const ASPECT = 2.5;
const MAX_STROKES = 128;
const MAX_POINTS = 8000;

export function drawSignature(canvas, signature) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(width * dpr);
  const h = Math.round(height * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  const size = Math.min(w / ASPECT, h);
  ctx.translate((w - ASPECT * size) / 2, (h - size) / 2);
  ctx.scale(size, size);
  ctx.fillStyle = ctx.strokeStyle = '#172b42';
  ctx.lineWidth = 0.013;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const stroke of signature) {
    const [x, y] = stroke[0];
    ctx.beginPath();
    if (stroke.length === 1) {
      ctx.arc(ASPECT * x, y, ctx.lineWidth / 2, 0, 2 * Math.PI);
      ctx.fill();
    } else {
      ctx.moveTo(ASPECT * x, y);
      for (const [px, py] of stroke) ctx.lineTo(ASPECT * px, py);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function hasHandwriting(strokes) {
  return strokes.some(stroke => {
    const [x0, y0] = stroke[0];
    return stroke.some(([x, y]) => Math.hypot(x - x0, y - y0) >= 0.02);
  });
}

function element(tag, name, text = '') {
  const el = document.createElement(tag);
  el.className = 'pad-' + name;
  el.textContent = text;
  if (tag === 'button') el.type = 'button';
  return el;
}

export function openPad({ signature, onConfirm }) {
  // 只向副本追加新笔画，取消重签时保留原件。
  const strokes = [...(signature || [])];
  let points = strokes.reduce((sum, stroke) => sum + stroke.length, 0);
  let pointer = null;
  const dialog = element('dialog', 'dialog');
  dialog.setAttribute('aria-label', '手写签名');
  const heading = element('div', 'heading');
  const title = element('strong', 'title', '手写签名');
  const hint = element('span', 'hint', '旋转手机可横屏签名');
  const cancel = element('button', 'cancel', '取消');
  heading.append(title, hint, cancel);
  const paper = element('div', 'paper');
  const canvas = element('canvas', 'canvas');
  canvas.setAttribute('aria-label', '请用手指、触控笔或鼠标在此签名');
  const placeholder = element('span', 'placeholder', '请在这里签名');
  paper.append(placeholder, canvas);
  const controls = element('div', 'controls');
  const undo = element('button', 'undo', '撤销');
  const clear = element('button', 'clear', '清除');
  const confirm = element('button', 'confirm', '确认签名');
  const error = element('div', 'error');
  error.setAttribute('role', 'alert');
  controls.append(undo, clear, confirm);
  dialog.append(heading, paper, error, controls);

  function redraw() {
    placeholder.hidden = strokes.length > 0;
    undo.disabled = clear.disabled = !strokes.length;
    drawSignature(canvas, strokes);
  }

  const normalize = value => Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
  function addPoint(event) {
    if (event.pointerId !== pointer) return;
    if (points >= MAX_POINTS) {
      error.textContent = '笔迹过多，请撤销或清除后重签。';
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const x = normalize((event.clientX - rect.left) / rect.width);
    const y = normalize((event.clientY - rect.top) / rect.height);
    const stroke = strokes.at(-1);
    const last = stroke.at(-1);
    if (last && last[0] === x && last[1] === y) return;
    stroke.push([x, y]);
    points++;
    redraw();
  }

  canvas.addEventListener('pointerdown', event => {
    if (pointer !== null || event.button !== 0 || !event.isPrimary) return;
    if (strokes.length >= MAX_STROKES || points >= MAX_POINTS) {
      error.textContent = '笔迹过多，请撤销或清除后重签。';
      return;
    }
    error.textContent = '';
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    strokes.push([]);
    addPoint(event);
  });
  canvas.addEventListener('pointermove', addPoint);
  function stop(event) {
    if (event.pointerId === pointer) pointer = null;
  }
  canvas.addEventListener('pointerup', event => {
    addPoint(event);
    stop(event);
  });
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('lostpointercapture', stop);

  undo.onclick = () => {
    pointer = null;
    points -= strokes.pop().length;
    error.textContent = '';
    redraw();
  };
  clear.onclick = () => {
    pointer = null;
    strokes.length = points = 0;
    error.textContent = '';
    redraw();
  };
  cancel.onclick = () => dialog.close();
  confirm.onclick = () => {
    if (!hasHandwriting(strokes)) {
      error.textContent = '请先手写签名，仅点击无法确认。';
      return;
    }
    dialog.close('confirm');
  };

  const observer = new ResizeObserver(redraw);
  dialog.addEventListener('close', () => {
    observer.disconnect();
    dialog.remove();
    if (dialog.returnValue === 'confirm') onConfirm(strokes);
  });
  document.body.append(dialog);
  dialog.showModal();
  observer.observe(canvas);
  redraw();
}
