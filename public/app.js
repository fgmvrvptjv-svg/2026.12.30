import { route } from './owner.js';
import { openContract } from './sign.js';

if (location.pathname.startsWith('/sign')) {
  // 同一标签页切换专用链接时，完全隔离前一份合同的表单和笔迹。
  window.addEventListener('hashchange', () => location.reload());
  openContract(location.hash.slice(1));
} else {
  window.addEventListener('hashchange', route);
  route();
}
