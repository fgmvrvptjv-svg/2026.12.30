import { $ } from './ui.js';
import { start } from './owner.js';
import { openContract } from './sign.js';
import { library, detail } from './archive.js';

function route() {
  const hash = location.hash;
  const records = hash === '#records' || hash.startsWith('#contract/');
  $('#new').classList.toggle('active', !records);
  $('#records').classList.toggle('active', records);
  if (hash === '#records') library();
  else if (records) detail(hash.slice(10));
  else start();
}

if (location.pathname.startsWith('/sign')) {
  window.addEventListener('hashchange', () => location.reload());
  openContract(location.hash.slice(1));
} else {
  for (const link of document.querySelectorAll('nav a')) {
    link.onclick = event => {
      if (link.hash === location.hash) {
        event.preventDefault();
        route();
      }
    };
  }
  window.addEventListener('hashchange', route);
  route();
}
