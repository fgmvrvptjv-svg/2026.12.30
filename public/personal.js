import { $, api, flow, draftList, esc, go, on, ico, page, sheet, service, local } from './desk-kit.js';
import { art } from './art.js';
import { catalog, template, newDocument } from './catalog.js';
import { documentPaper } from './catalog-ui.js';
import { create, resume } from './compose.js';
import { folder, detail, shareBox, pageNumber, inspect } from './records.js';
import { profile } from './profile.js';

const common=[['loan','借条'],['receipt','收据'],['sale','买卖'],['lease','租房']];
const scenarios=[
  ['做生意','买卖合同 · 商铺租赁','sale shop statement simple parttime','shop'],
  ['找服务','家政服务 · 上门喂养','service cleaning pet decoration license','cleaning'],
  ['住与行','租房合同 · 车位租赁','lease parking accident goods pasture','lease'],
  ['资金往来','借条 · 收据 · 对账','loan receipt gift statement simple','simple']
];
const libraryState={scene:'全部',search:'',y:0};
let returnTo='';
async function home(){
  returnTo='';
  page('合签',`<div class="home-grid">
    <section class="box quick"><h2>快速发起合同</h2><div class="quick-grid">
    ${[['templates','模板发起'],['file','文件发起'],['photos','图片发起'],['ai','AI 发起']].map(([key,text])=>
      `<button data-quick="${key}">${art(key)}${text}${key==='ai'?'<small>待接入</small>':''}</button>`).join('')}</div></section>
    <section class="box common"><h2>合同模板发起 <small class="tag">合签模板</small></h2>
      <div class="two">${common.map(([type,text])=>`<a href="#template/${type}" class="${type}">${text}<em>${art(type)}</em></a>`).join('')}</div>
      <a class="all-templates" href="#templates">全部合同模板${ico('right')}</a></section>
    <section class="box scenes"><h2>合同场景</h2><div class="two">
      ${scenarios.map(([name,desc,_,key],i)=>`<button data-scene="${i}"><strong>${name} ${ico('right')}</strong>
      <small>${desc}</small>${art(key)}</button>`).join('')}</div></section>
    <aside class="box pending"><h2>我的办理<a class="text" href="#folder">文件夹 ${ico('right')}</a></h2>
      <div class="two" id="counts"><a href="#folder/draft">继续草稿<b>·</b></a><a href="#folder/todo">待处理<b>·</b></a></div>
      <div id="recent"></div></aside>
    <section class="box tools"><h2>特色服务</h2>
      ${[['shield','合同验真','与本人档案核对'],['report','签署报告','查看本地过程记录'],['help','使用帮助','了解签约步骤']].map(([key,label,desc])=>`<button class="menu" data-tool="${key}">${ico(key)}<span>${label}<small>${desc}</small></span>${ico('right')}</button>`).join('')}</section>
    </div><p class="footnote">合签个人版 · 本地演示，请勿填写真实身份或合同</p>`,{tab:'home',kind:'home'});
  on('[data-quick]',el=>{
    const k=el.dataset.quick;
    if(k==='ai')return service('AI 智能起草');
    go(k==='templates'?k:'create/'+k);
  });
  on('[data-tool]',el=>{
    const t=el.dataset.tool;
    if(t==='help') go('me/help');
    else if(t==='shield') inspect();
    else go('folder/report');
  });
  on('[data-scene]',el=>go('templates/'+el.dataset.scene));
  const box=$('#counts');
  try {
    const [drafts,{contracts},{contracts:old},settings]=await Promise.all([draftList(),flow('list'),api('contracts'),local('profile')]);
    if(!box.isConnected) return;
    const todo=contracts.filter(c=>c.next.includes(c.me));
    const active=drafts.filter(d=>!contracts.some(c=>c.draftId===d.draftId));
    const [draftCount,todoCount]=box.querySelectorAll('b');
    draftCount.textContent=active.length+old.filter(c=>c.status==='draft').length;
    todoCount.textContent=todo.length;
    $('#recent').innerHTML=(settings?.notify===false?[]:todo).slice(0,3).map(c=>
      `<a class="menu" href="#view/${c.id}">${ico('bell')}<span>${esc(c.title)}<small>${esc(c.parties[c.me].role)} · 待我办理</small></span>${ico('right')}</a>`).join('');
  } catch { if(box.isConnected) box.after('未能读取数量，请进入文件夹重试'); }
}
function templates(scene){
  const state=libraryState;
  if(scenarios[scene]) Object.assign(state,{scene:scenarios[scene][0],search:'',y:0});
  else if(returnTo!=='templates') Object.assign(state,{scene:'全部',search:'',y:0});
  returnTo='templates';
  const choices=['全部',...new Set(catalog.map(t=>t.scene))];
  if(!choices.includes(state.scene))choices.splice(1,0,state.scene);
  page('合同模板库',`<div class="query">${ico('search')}<input type="search" id="find" placeholder="搜索合同模板" value="${esc(state.search)}"></div>
    <div class="chips">${choices.map(c=>`<button>${c}</button>`).join('')}</div>
    <div id="catalog"></div>`,{kind:'templates-page'});
  const render=()=>{
    const subset=scenarios.find(x=>x[0]===state.scene);
    const items=catalog.filter(t=>(state.scene==='全部'||(subset?subset[2].split(' ').includes(t.type):t.scene===state.scene))&&
      (t.name+t.summary+t.roles.join('')).includes(state.search.trim()));
    $('#catalog').innerHTML=[false,true].map(extra=>{
      const cards=items.filter(t=>(t.scene==='合签扩展')===extra);
      return cards.length?`<h2>${extra?'合签扩展':'常用模板'} <small>${cards.length}</small></h2><div class="tile-grid">
        ${cards.map(t=>`<a data-type="${t.type}" href="#template/${t.type}">${art(t.type,true)}<b>${t.name}</b></a>`).join('')}</div>`:'';
    }).join('')||'<div class="empty">没有匹配的模板，换个名称试试。</div>';
    on('[data-type]',()=>{state.y=scrollY;});
    for (const b of document.querySelectorAll('.chips button')) b.setAttribute('aria-pressed',b.textContent===state.scene);
  };
  on('.chips button',el=>{state.scene=el.textContent;render();});
  $('#find').oninput=e=>{state.search=e.target.value;render();};
  render();
  scrollTo(0,state.y);
}
function preview(type) {
  const {name,summary}=template(type);
  const label={loan:'借条',receipt:'收据',complaint:'草稿'}[type]||'合同';
  const back=()=>go(returnTo);
  page('预览模板',`<div class="reading"><p class="note">${esc(name)} · ${esc(summary)}</p>
    <div id="original">${documentPaper(newDocument(type))}</div>
    <div class="dock"><button id="shareTemplate" class="light">分享模板</button><button id="begin" class="solid">创建${label}</button></div></div>`,{back});
  pageNumber();
  on('#shareTemplate',()=>{
    const url=location.origin+'/#template/'+type;
    const modal=sheet('分享空白模板','<p>仅含模板名称和公开模板入口，不包含填写内容或签署邀请。</p><div id="blankLink"></div>',[],'返回');
    shareBox(modal.querySelector('#blankLink'),url,name);
  });
  on('#begin',()=>{
    const createNow=()=>go('create/'+type);
    if(type==='loan'||type==='receipt') sheet('填写须知',type==='loan'?
      '仅用于演示双方约定，签署不能证明资金已到账或已还清。请核对借贷方向、金额和期限。':'本地演示不产生收款流水。仅收款人签名，请核对付款方向。',[['我已理解，继续',createNow]]);
    else createNow();
  });
}
async function route(){
  const current=location.hash;
  const [path,key]=current.slice(1).split('/');
  try {
    if(path==='templates') return templates(key);
    if(path==='template') return preview(key);
    if(path==='create') return await create(key);
    if(path==='resume') return await resume(key);
    if(path==='view'||path==='join') return await detail(key,path==='join');
    if(path==='folder'||path==='records') return await folder(key);
    if(path==='contract') return location.replace('/classic'+current);
    if(path==='me') return await profile(key);
    await home();
  } catch(e) {
    if(current!==location.hash)return;
    page('暂时无法打开',`<div class="box empty"><p role="alert">${esc(e.message)}</p>
      <button class="solid" id="again">重新加载</button> <a class="light" href="#folder">进入文件夹</a></div>`);
    on('#again',route);
  }
}
function keepVisible(){
  const el=document.activeElement;
  if(!el?.matches('input, textarea, select')) return;
  const r=el.getBoundingClientRect(),v=visualViewport;
  if(r.bottom>v.offsetTop+v.height-88||r.top<v.offsetTop+60) el.scrollIntoView({block:'center'});
}
window.addEventListener('resize',keepVisible);
window.visualViewport?.addEventListener('resize',keepVisible);
history.scrollRestoration='manual';
window.addEventListener('hashchange',route);
route();
