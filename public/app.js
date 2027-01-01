import { $ } from './ui.js';
import { start, compose } from './owner.js';
import { openContract } from './sign.js';
import { library, detail } from './archive.js';

// 软键盘可能只缩小可视视口。仅在当前控件超出可见范围时调整滚动位置。
function keepInputVisible() {
  const input = document.activeElement;
  if (!input?.matches('.edit input:not([type=checkbox]), .edit textarea, .insert input')) return;
  const top = window.visualViewport?.offsetTop || 0;
  const height = window.visualViewport?.height || innerHeight;
  const rect = input.getBoundingClientRect();
  if (rect.height <= height - 16 && (rect.top < top + 8 || rect.bottom > top + height - 8)) {
    window.scrollBy(0, (rect.top + rect.bottom - height) / 2 - top);
  }
}
window.addEventListener('resize', keepInputVisible);
window.visualViewport?.addEventListener('resize', keepInputVisible);

function route() {
  const hash = location.hash;
  const records = hash === '#records' || hash.startsWith('#contract/');
  $('#new').classList.toggle('active', !records);
  $('#records').classList.toggle('active', records);
  if (hash === '#complaint') compose('complaint');
  else if (hash === '#records') library();
  else if (records) detail(hash.slice(10));
  else start();
}

if (location.pathname === '/classic') {
  $('#new').href = '/';
  $('#new').textContent = '首页';
  $('#records').href = '/#folder';
  $('#records').textContent = '文件夹';
  document.documentElement.classList.add('mint');
}
if (location.pathname.startsWith('/sign')) {
  document.documentElement.classList.add('mint');
  window.addEventListener('hashchange', () => location.reload());
  openContract(location.hash.slice(1));
} else {
  for (const link of document.querySelectorAll('nav a')) {
    link.onclick = event => {
      if (link.pathname === location.pathname && link.hash === location.hash) {
        event.preventDefault();
        route();
      }
    };
  }
  window.addEventListener('hashchange', route);
  route();
}
