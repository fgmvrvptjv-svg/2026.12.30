import { $, bind, busy, icon, screen, toast } from './ui.js';
import { paper } from './paper.js';
import { mountImages, openAI } from './extras.js';
import { identityPanel, mountIdentity } from './identity.js';
import { fields, bindFields } from './fields.js';
import { example } from './templates.js';
import { templateName } from './launch.js';

// 在部分移动浏览器中，逐行插入上千段会长时间占用主线程。
// 对大量换行的纯文本一次性写入选区，仍交给同一套计数、预览和长度校验。
function bulkInput(event) {
  const el = event.target;
  if (!(el instanceof HTMLTextAreaElement) || event.isComposing || !event.cancelable) return;
  const text = event.clipboardData?.getData('text/plain') ?? event.data;
  if (!text || (text.match(/\n/g) || []).length < 200) return;
  event.preventDefault();
  el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
  el.dispatchEvent(new Event('input', { bubbles:true }));
}

export function editor(state, actions) {
  const d = state.content;
  const receipt = d.type === 'receipt';
  const complaint = d.type === 'complaint';
  const dual = !receipt && !complaint;
  const audience = dual ? '乙方可见' : receipt ? '随收据保存' : '仅本人可见';
  const name = templateName(d.type);
  const guide = complaint ? '文书草稿，供核对。保存后可在「我的合同」中继续编辑。' :
    receipt ? '仅收款人签名。开具收据不会产生付款流水。' : '只填本人资料，对方收到邀请后自行填写。';
  screen(state.previousId ? '修订合同' : name, state.source || guide,
    `<div class="editor">
      <section class="edit">
        ${complaint ? '' : identityPanel(state)}
        <fieldset class="business">
          ${dual ? `<button id="ai">${icon('star')}AI 一键生成 <small>待接入</small>${icon('arrow')}</button>` : ''}
          <div class="card form">
            <h2>${state.previousId ? name : complaint ? '起诉状内容' : receipt ? '收据内容' : '合同内容'}
              <button class="text" id="example">填入示例</button></h2>
            ${fields(d)}
          </div>
          <div class="card form">
            <h2>备注与附件</h2>
            <label class="field">备注 · ${audience}<textarea id="notes" rows="3" placeholder="选填，最多 2,000 字"></textarea></label>
            <h3>图片附件</h3><div id="images"></div>
          </div>
        </fieldset>
        <div class="actions">
          ${complaint ? '<button id="saveDraft">保存草稿</button>' : '<button id="back">核对资料</button>'}
          <button id="preview" class="primary">${dual ? '预览合同' : '预览全文'}${icon('arrow')}</button>
        </div>
      </section>
      <section class="live" aria-label="实时白纸预览">
        <div class="live-label">${icon('file')}实时预览</div><div id="sheet"></div>
      </section>
    </div>`, '<button class="text" id="changeTemplate">更换模板</button>');

  const form = $('.edit');
  const sheet = $('#sheet');
  const notes = $('#notes');
  notes.value = d.notes;
  const ready = mountImages($('#images'),d.images,audience);
  function refresh() {
    if (!sheet.isConnected) return;
    const partyA = state.partyA || (state.identity.name && state.identity);
    sheet.innerHTML = paper({ ...state, partyA });
  }
  function changed() {
    state.signature = state.previewId = null;
    actions.remember();
    refresh();
  }

  const business = bindFields(d,changed);
  const person = !complaint && mountIdentity(state,actions,refresh);
  form.addEventListener('paste', bulkInput);
  form.addEventListener('beforeinput', bulkInput);
  form.addEventListener('imageschange', changed);
  notes.oninput = () => {
    d.notes = notes.value;
    notes.setCustomValidity('');
    changed();
  };
  function apply(values) {
    let count = business.apply(values);
    if (!d.notes && values.notes) {
      notes.value = values.notes;
      notes.oninput();
      count++;
    }
    toast(count ? '已填入 ' + count + ' 个空白字段' : '已有内容已保留，没有可补充的空白字段');
  }
  bind('example', () => apply(example(d)));
  bind('ai', () => openAI(apply));
  bind('changeTemplate', () => actions.change());
  bind('back', () => $('#name').focus());
  bind('saveDraft', () => {
    if (business.validate() && ready()) actions.saveDraft($('#saveDraft'));
  });
  bind('preview', () => {
    if ((person && !person.valid()) || !business.validate() || !ready()) return;
    actions.remember();
    const button = $('#preview');
    busy(button, async () => {
      form.inert = true;
      try {
        if (person && !state.partyA && !await person.save(button)) return;
        if (form.isConnected) await actions.preview(button);
      } finally { form.inert = false; }
    });
  });
  refresh();
}
