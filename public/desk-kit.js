import { $, app, api, esc, toast, participant, randomId } from './ui.js';
import { validCard, idTypes, mask } from './templates.js';
import { drawSignature } from './pad.js';

export { $, app, esc, api, toast, randomId, mask };
export const flow = (op, data = {}, token) => api('flow', { ...data, op }, token);
export const fileType = type => ['file','photos'].includes(type);
export const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
export const on = (selector, fn, root) => all(selector,root).forEach(el => {
  el.onclick = e => fn(el,e);
});
export const ico = name => {
  const paths = {
    home:'M3 10 12 3l9 7v10H3zm6 10v-7h6v7', folder:'M2 6V4h7l2 3h11v13H2zm0 4h20',
    me:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21c0-9 16-9 16 0',
    back:'M15 5l-7 7 7 7',right:'m9 6 6 6-6 6',filter:'M3 4h18l-7 9v6l-4 2v-8z',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
    check:'M4 12l5 5L20 6',bell:'M10 20q2 3 4 0M4 17q2-3 2-7a6 6 0 1 1 12 0q0 4 2 7z',
    edit:'M4 20l4-1L21 6l-3-3L5 16zM15 6l3 3M12 20h9',
    shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM9 12l2 2 5-5',
    report:'M5 3h10l4 4v14H5zM9 9h4m-4 4h6m-6 4h5',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3v.1',
    file:'M5 3h9l5 5v13H5zM14 3v6h5M9 15h6m-3-3v6',copy:'M9 9h12v12H9zM15 6V3H3v12h3',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',plus:'M4 12h16m-8-8v16'
  };
  return `<svg aria-hidden="true" viewBox="0 0 24 24" class="ico"><path d="${paths[name]}"/></svg>`;
};
export function go(hash = '') {
  if (location.hash.slice(1) === hash) window.dispatchEvent(new Event('hashchange'));
  else location.hash = hash;
}

export function page(title,html,{tab, back=()=>go(),right='',kind=''}={}) {
  for (const el of all('dialog[open]')) el.close();
  document.title = title + ' · 合签个人版';
  document.body.className = (tab ? 'tabbed ' : 'sub ') + kind;
  $('#toast').hidden = true;
  $('#tabs').hidden = !tab;
  $('#tabs').innerHTML = [['home','首页',''],['folder','文件夹','folder'],['me','个人中心','me']].map(([key,label,url]) =>
    `<a href="#${url}" ${tab===key?'aria-current="page"':''}>${ico(key)}${label}</a>`).join('');
  $('#top').innerHTML = `<div class="top-inner">
    ${tab?'<span class="edition"><img src="/mark.svg" alt="">个人版</span>':'<button id="return" aria-label="返回">'+ico('back')+'</button>'}
    <h1>${esc(title)}</h1><div class="top-right">${right||'<small>本地演示</small>'}</div></div>`;
  on('#return',back);
  app.innerHTML = html;
  app.focus({preventScroll:true});
  scrollTo(0,0);
}
export async function run(btn,job) {
  if (!btn || btn.disabled) return;
  const label = btn.innerHTML;
  btn.disabled = true;
  const wait = setTimeout(()=>{ if(btn.isConnected) btn.textContent='请稍候…'; },400);
  try { return await job(); }
  catch (e) { if (btn.isConnected) toast(e.message); }
  finally {
    clearTimeout(wait);
    if (btn.textContent==='请稍候…') btn.innerHTML=label;
    btn.disabled=false;
  }
}

export function sheet(title,body,buttons=[], cancel='取消') {
  const el=document.createElement('dialog');
  el.className='sheet';
  el.setAttribute('aria-label',title);
  el.innerHTML=`<h2>${esc(title)}</h2><div class="sheet-body">${body}</div>
    <p role="alert" class="error"></p>
    <div class="sheet-buttons">${buttons.map(([text],i)=>`<button class="${i?'light':'solid'}" data-i="${i}">${esc(text)}</button>`).join('')}
    <button class="cancel">${esc(cancel)}</button></div>`;
  document.body.append(el);
  on('.cancel',()=>el.close(),el);
  on('[data-i]',async btn=>{
    if(el.busy) return;
    el.busy=true;
    btn.disabled=true;
    try {
      const result=await buttons[btn.dataset.i][1]?.(el);
      if(result!==false) el.close();
    } catch(e) { el.querySelector('.error').textContent=e.message; }
    finally { btn.disabled=el.busy=false; }
  },el);
  el.addEventListener('close',()=>el.remove(),{once:true});
  el.showModal();
  return el;
}
export function service(name) {
  const ai=name==='AI 智能起草';
  sheet(name+' · 待接入',ai?
    '<p>暂未接入，可手动起草。不会上传文书或生成候选。</p>':
    '<p>本人手写和确认仍然必需。身份验证服务暂未接入，不调用摄像头，也不会产生实名记录。</p>',
    ai&&!$('#work')?[['手动选择模板',()=>go('templates')]]:[],'返回');
}

export function personHTML(p,i,canSample=true) {
  return `<div class="person-fields" data-person="${i}">
    ${canSample?'<button type="button" class="text use-sample">填入虚构资料</button>':''}
    <label>姓名<input data-k="name" required value="${esc(p.name)}" placeholder="请输入姓名"></label>
    <label>证件类型<select data-k="idType">${idTypes.map(t=>`<option ${p.idType===t?'selected':''}>${t}</option>`).join('')}</select></label>
    <label>证件号<input data-k="idCard" required value="${esc(p.idCard)}" placeholder="请输入证件号码"></label>
    <label>手机号<input type="tel" inputmode="numeric" data-k="phone" required value="${esc(p.phone)}" placeholder="请输入 11 位手机号"></label>
  </div>`;
}
export const sample = i => ({name:['示例小宇','示例小舟','示例小溪','示例小桥','示例小路','示例小河'][i],
  phone:'1'+'0'.repeat(9)+(i+1),idCard:'0'.repeat(16)+(i+1)+'X',idType:idTypes[0]});
export function bindPeople(people,changed) {
  for (const row of all('[data-person]')) {
    const i=Number(row.dataset.person), p=people[i].identity;
    p.idType ||= idTypes[0];
    const inputs=all('[data-k]',row);
    for (const el of inputs) el.oninput=()=>{
      p[el.dataset.k]=el.value;
      inputs.forEach(e=>e.setCustomValidity(''));
      changed();
    };
    on('.use-sample',()=>{
      Object.assign(p,sample(i));
      inputs.forEach(el=>{el.value=p[el.dataset.k];el.setCustomValidity('');});
      changed();
    },row);
  }
  return ()=>{
    for (const row of all('[data-person]')) {
      const p=people[row.dataset.person].identity;
      for (const el of all('[data-k]',row)) {
        const key=el.dataset.k, v=p[key]?.trim();
        el.setCustomValidity(!v?'请填写完整资料':key==='name'&&v.length>40?'姓名最多 40 个字符':
          key==='phone'&&!/^1\d{10}$/.test(v)?'请输入以 1 开头的 11 位手机号':
          key==='idCard'&&!validCard(p.idType,v)?'请检查证件类型和号码，身份证应为 18 位，末位可为 X':'');
        if(!el.reportValidity()) return false;
      }
    }
    return true;
  };
}

// 浏览器的本地身份分区与旧版本一致。单独存放编辑中的副本，避免改变旧库结构。
const localDB=new Promise((resolve,reject)=>{
  const req=indexedDB.open('heqian-private',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('desk');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(new Error('请允许本地存储后重试'));
});
export async function local(key, value) {
  const [db,actor]=await Promise.all([localDB,participant]);
  if(!actor) throw new Error('无法读取本地身份');
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('desk',value===undefined?'readonly':'readwrite');
    const store=tx.objectStore('desk');
    const full=actor+'/'+key;
    const read=value===undefined?store.get(full):value===null?store.delete(full):store.put(value,full);
    tx.oncomplete=()=>resolve(read.result);
    tx.onabort=()=>reject(new Error('本机存储失败，请检查可用空间'));
  });
}
export async function draftList(){
  const [db,actor]=await Promise.all([localDB,participant]);
  if(!actor) throw new Error('无法读取本地身份');
  return new Promise((resolve,reject)=>{
    const req=db.transaction('desk').objectStore('desk').getAll(IDBKeyRange.bound(actor+'/draft/',actor+'/draft/\uffff'));
    req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.updated-a.updated));
    req.onerror=()=>reject(new Error('无法读取草稿'));
  });
}
export function paint(canvas,ink) {
  if(!canvas||!ink) return;
  const resize=()=>drawSignature(canvas,ink);
  const obs=new ResizeObserver(()=>{
    if(!canvas.isConnected) obs.disconnect();
    else resize();
  });
  obs.observe(canvas);
  resize();
}
export function download(data,name,type='text/plain;charset=utf-8'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type}));
  a.download=name.replace(/[\\/:*?"<>|]/g,'-');
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
