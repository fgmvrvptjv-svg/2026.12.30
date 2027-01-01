import { $, app, api, bind, esc, icon, screen, time, unavailable, warn } from './ui.js';
import { paper, renderInk, badge, statusText, jump } from './paper.js';
import { showQR } from './extras.js';
import { pendingIssues, start, syncIssued } from './owner.js';
import { roles } from './templates.js';

function participants(c) {
  const [a,b] = roles(c.content);
  const first = a + '　' + esc(c.partyA?.name || '待填写');
  return c.status === 'issued' || c.status === 'draft' ? first :
    first + '　 ' + b + '　' + esc(c.partyB?.name || '待填写');
}

export async function library() {
  app.innerHTML = '<p id="loading" data-library>正在读取合同…</p>';
  const marker = $('#loading');
  marker.addEventListener('draftsaved', library, { once:true });
  // 在发出读取请求前记录待确认版本。签发回执可能比旧的列表快照先到达。
  let watching = pendingIssues();
  let contracts;
  try {
    ({ contracts } = await api('contracts'));
    syncIssued(contracts);
  } catch (error) {
    if (marker.isConnected) unavailable(error.message);
    return;
  }
  if (!marker.isConnected) return;
  let role = watching.length || contracts.some(c => c.role === 'owner') ? 'owner' : 'signer';
  screen('我的合同','按当前浏览器的本地身份查看，归档记录不会随邀请过期。',
    `<div class="library">
      <div class="tabs"><button id="owned">我发起的</button><button id="signed">我签署的</button></div>
      <div class="filters"><label>${icon('search')}<input type="search" id="search" aria-label="搜索合同" placeholder="搜索合同名称或编号"></label>
        <select id="filter" aria-label="合同状态"><option value="all">全部状态</option>
          ${Object.entries(statusText).map(([key,name]) => `<option value="${key}">${name}</option>`).join('')}</select>
      </div>
      <div id="list" data-library></div>
    </div>`);
  function draw() {
    $('#owned').setAttribute('aria-pressed', String(role === 'owner'));
    $('#signed').setAttribute('aria-pressed', String(role === 'signer'));
    const q = $('#search').value.toLowerCase().trim();
    const status = $('#filter').value;
    const rows = contracts.filter(c => c.role === role && (status === 'all' || c.status === status)
      && (c.content.title + ' ' + c.number).toLowerCase().includes(q));
    $('#list').innerHTML = rows.map(c => `<section class="record card">
      <div class="row"><h2>${icon('file')}${esc(c.content.title)}</h2>${badge(c)}</div>
      <p>${c.legacy ? '历史单方合同 · ' : ''}${esc(c.number)} · V${c.version}</p>
      <p>${participants(c)}</p>
      <div class="row"><small>${time(c.partyB?.signedAt || c.createdAt)}</small>
        <a class="view" href="#contract/${esc(c.id)}">${c.status === 'draft' ? '查看草稿' : c.status === 'issued' ? '查看收据' : '查看合同'} ${icon('arrow')}</a></div></section>`).join('')
      || '<div class="card empty">暂无符合条件的合同</div>';
  }
  bind('owned', () => { role = 'owner'; draw(); });
  bind('signed', () => { role = 'signer'; draw(); });
  $('#search').oninput = $('#filter').onchange = draw;
  draw();

  const list = $('#list');
  let sequence = 0;
  let timer;
  list.addEventListener('draftsaved', refresh);
  let delay = 1000;
  function followPending() {
    const missing = watching.some(id => !contracts.some(c => c.role === 'owner' && c.id === id));
    if (missing) timer = setTimeout(refresh, delay);
  }
  async function refresh() {
    if (!list.isConnected) return;
    clearTimeout(timer);
    const current = ++sequence;
    const pending = pendingIssues();
    try {
      const result = await api('contracts');
      if (!list.isConnected || current !== sequence) return;
      contracts = result.contracts;
      syncIssued(contracts);
      watching = pending;
      $('#warning').hidden = true;
      draw();
      // 未收到签发请求的草稿可能一直待核对，避免长期高频读取。
      delay = Math.min(delay + 500, 2500);
      followPending();
    } catch {
      if (!list.isConnected || current !== sequence) return;
      warn('暂时无法更新签发状态，正在重试。');
      timer = setTimeout(refresh, 2500);
    }
  }
  followPending();
}

function share(c) {
  return `<div class="panel card share">
    <h2>${esc(c.content.title)}</h2>
    <p>${esc(c.number)} · V${c.version} · 附件 ${c.content.images.length} 张</p>
    <p>有效至 ${time(c.expiresAt)}</p>
    <input readonly id="link" aria-label="乙方签署链接" value="${esc(c.url)}">
    <button id="wechat">微信发送</button>
    ${c.lan ? `<button id="qr">${icon('qr')}出示签约二维码</button>` : ''}
    <button id="copy">${icon('copy')}复制签署链接</button>
    <p id="shareHint" role="status">${c.lan ? '限同一局域网，持链接或二维码即可查看签署。' :
      '仅本机可用，请在隐私窗口打开。手机扫码需设置 LAN_HOST 为本机局域网地址后重启，并通过该地址发起。'}</p>
  </div>`;
}

// 标签页内共享。已经交给浏览器的写入无法撤回，切换合同后也要等它们结束。
const pendingCopies = new Map();

function sharing(c) {
  const hint = $('#shareHint');
  const initial = hint.textContent;
  let latest = 0;
  // 所有分享操作共用当前合同的一个状态区，旧请求不能覆盖新操作。
  function feedback(message) {
    const action = ++latest;
    hint.textContent = message;
    return result => {
      if (action === latest && hint.isConnected) hint.textContent = result;
    };
  }
  bind('copy', async () => {
    const report = feedback('正在复制签署链接…');
    const action = latest;
    const link = $('#link');
    // 同一邀请连点写入的是相同内容。不同邀请必须等旧版所有写入成功或失败。
    while ([...pendingCopies.values()].some(url => url !== c.url)) {
      report('正在等待上一次复制完成，请稍候…');
      await Promise.allSettled(pendingCopies.keys());
      if (action !== latest || !link.isConnected) return;
      report('正在复制本版签署链接…');
    }
    link.select();
    try {
      if (navigator.clipboard) {
        const write = navigator.clipboard.writeText(c.url);
        pendingCopies.set(write, c.url);
        try { await write; }
        finally { pendingCopies.delete(write); }
      } else if (!document.execCommand('copy')) throw new Error();
      report('已复制专用链接，尚未发送。' + (c.lan ? '限同一局域网使用。' : '仅限本机使用。'));
    } catch { report('自动复制不可用，请手动复制选中的签署链接。'); }
  });
  bind('qr', () => {
    feedback(initial);
    showQR(c.url);
  });
  bind('wechat', async () => {
    if (!c.lan) {
      feedback('当前仅本机可访问，无法发送至手机。请复制链接，在本机隐私窗口打开。');
      return;
    }
    const data = { title:'合签 · 乙方签署邀请', url:c.url };
    const report = feedback('请选择微信和好友，确认分享乙方专用链接。分享不代表送达。');
    try {
      if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) throw new Error();
      await navigator.share(data);
      report('系统分享已结束，是否送达请与乙方确认。');
    } catch (error) {
      report(error.name === 'AbortError' ? '已取消分享。' :
        '当前环境无法直接分享。请点「复制签署链接」，粘贴给同一局域网的微信好友，不要转发甲方页面。');
    }
  });
}

export function result(c) {
  $('.extra-qr')?.close();
  const receipt = c.status === 'issued';
  const draft = c.status === 'draft';
  const done = c.status === 'signed' && !c.legacy;
  const pending = c.status === 'pending' && !c.legacy;
  const title = draft ? '文书草稿，供核对' : receipt ? '收据已开具' :
    c.legacy ? '历史单方合同 · ' + statusText[c.status] :
    done ? '合同已签署完毕' : pending ? '甲方已签字 · 待乙方签署' : '签署邀请已过期';
  screen(title, draft ? '已保存到我的合同。仅本人可见，未提交法院。' :
    receipt ? '收款人已签字，收据已存入我的合同。请自行核对实际收款情况。' :
    c.legacy ? '原版本只读保留，未补签或补录核验。' :
    done ? '双方签署记录已归档，可从各自的「我的合同」查看。' :
    pending ? '请将本版专用邀请交给乙方。' : '本版不能继续签署，甲方可另行发起。',
    `<div class="detail">
      <aside>
        ${pending ? share(c) : `<section class="card panel">${badge(c)}
          <h3>${esc(c.content.title)}</h3><p>${esc(c.number)} · ${draft ? '第 ' + c.revision + ' 次保存' : 'V' + c.version}</p>
          <p>${draft ? '保存' : receipt ? '开具' : '发起'}于 ${time(c.createdAt)}</p>${c.partyB ? `<p>签署于 ${time(c.partyB.signedAt)}</p>` : ''}
        </section>`}
        ${c.role === 'owner' && !c.legacy ? `<button id="revise">${draft ? '继续编辑草稿' : receipt ? '修订并重新开具' : '修改并重新发起'}</button>` : ''}
        <a class="button" href="/#records">进入我的合同</a>
      </aside>${paper(c)}</div>`,jump('.document','查看全文'));
  if (done || receipt) $('h1').className = 'completed';
  renderInk(c);
  bind('revise', () => {
    history.pushState(null,'','/#new');
    $('#new').classList.add('active');
    $('#records').classList.remove('active');
    start(c);
  });
  if (!pending) return;
  sharing(c);
  const marker = $('#link');
  async function poll() {
    if (!marker.isConnected) return;
    try {
      const { contracts } = await api('contracts');
      if (!marker.isConnected) return;
      const row = contracts.find(r => r.id === c.id);
      if (!row) return unavailable('请使用发起时的本地身份查看。');
      if (row.status !== 'pending') return detail(c.id);
      $('#warning').hidden = true;
    } catch {
      if (!marker.isConnected) return;
      warn('暂时无法更新合同状态，正在重试。');
    }
    setTimeout(poll, 2500);
  }
  setTimeout(poll, 2500);
}

export async function detail(id) {
  app.innerHTML = '<p id="loading">正在读取详情…</p>';
  const marker = $('#loading');
  try {
    const c = await api('contracts/' + encodeURIComponent(id));
    syncIssued([c]);
    if (marker.isConnected) result(c);
  } catch (error) {
    if (marker.isConnected) unavailable(error.message);
  }
}
