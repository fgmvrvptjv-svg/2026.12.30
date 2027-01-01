import { bind, esc, icon, screen } from './ui.js';

const catalog = {
  lease:['房屋租赁合同', '约定房屋交付、租金与押金', '出租方与承租方双签',
    'M3 11.5 12 4l9 7.5M5 10v10h14V10M10 20v-6h4v6'],
  loan:['个人借条', '写清本金、利率与还款安排', '出借人与借款人双签',
    'M4 5h16v14H4zM9 8l3 3 3-3m-6 4h6m-6 2.5h6M12 11v5'],
  receipt:['个人收据', '记录收款事由、日期与金额', '仅收款人签字',
    'M5 3h14v18l-3.5-2.5L12 21l-3.5-2.5L5 21zM9 8h6m-6 4h4'],
  complaint:['民事起诉状', '整理诉讼请求、事实与证据', '原告保存草稿',
    'M12 3v17m-5 0h10M4 6h16M6 6l-4 8a5 5 0 0 0 8 0L6 6m12 0-4 8a5 5 0 0 0 8 0l-4-8M2 14h8m4 0h8'],
  general:['通用合同', '从事项、期限和权利义务起草', '甲乙双方签字',
    'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h5'],
  custom:['自定义合同', '从空白开始，输入或粘贴全文', '甲乙双方签字',
    'M4 17 17 4a2 2 0 0 1 3 3L7 20l-4 1zM14 7l3 3m-5 10h9'],
};
export const templateName = type => catalog[type][0];

function tile([type,[name,purpose,participants,path]]) {
  return `<button class="template card" id="${type}" data-template="${type}">
    <span class="motif"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor"
      stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></span>
    <span class="tile-info"><strong>${name}</strong><small>${purpose}</small>
      <span class="participants">${participants}</span></span>${icon('arrow')}</button>`;
}

export function choose(drafts, create, checkReceipt) {
  const saved = Array.from(drafts.values()).reverse();
  const ready = saved.filter(d => !d.awaiting);
  const checking = saved.filter(d => d.awaiting);
  const title = d => esc(d.content.title || templateName(d.content.type));
  screen('选择合同模板', '选好模板，即可在同一页填写资料和正文。', `
    <section class="templates" aria-label="选择模板">${Object.entries(catalog).map(tile).join('')}</section>
    ${checking.length ? `<section class="saved"><h3>签发结果待确认</h3>
      ${checking.map(d => `<button data-check="${d.draftId}">
        <span>${title(d)}</span>查询签发结果 →</button>`).join('')}
    </section>` : ''}
    ${ready.length ? `<section class="saved"><h3>当前标签页的草稿</h3>
      <p>点击上方模板可另建一份。切换模板时保留的草稿可在这里继续。</p>
      ${ready.map((d,i) => `<button ${i ? '' : 'id="continue"'} data-resume="${i}">
        <span>${d.previousId ? '修订' : '新建'} · ${title(d)}</span>继续草稿 →</button>`).join('')}
    </section>` : ''}`);
  for (const type of Object.keys(catalog)) bind(type, () => create(type));
  for (const el of document.querySelectorAll('[data-resume]')) {
    el.onclick = () => ready[el.dataset.resume].resume();
  }
  for (const el of document.querySelectorAll('[data-check]')) {
    el.onclick = () => checkReceipt(drafts.get(el.dataset.check), el);
  }
}

export function confirmChange(state, role, proceed) {
  const dialog = document.createElement('dialog');
  dialog.className = 'extra-modal change';
  dialog.setAttribute('aria-labelledby','changeTitle');
  dialog.innerHTML = `<h2 id="changeTitle">${role ? '更换发起人角色' : '更换模板'}</h2>
    <p>${role ? '新角色将从空白借条开始。' : '更换后将返回模板选择页。'}保留的内容可以从「继续草稿」恢复，刷新或关闭此页会清除未保存的填写。${state.revision ? '已存档的文书草稿不受影响。' : ''}</p>
    <button class="primary" id="keep">保留草稿并更换</button>
    <button id="discard">放弃本次填写</button>
    <button class="text" id="cancelChange">取消</button>`;
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  bind('cancelChange', () => dialog.close());
  for (const id of ['keep','discard']) bind(id, () => {
    dialog.close();
    proceed(id === 'keep');
  });
}
