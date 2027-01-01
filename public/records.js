import { $, app, api, esc, on, run, go, page, sheet, flow, draftList, fileType, ico, toast,
  bindPeople, personHTML, paint } from './desk-kit.js';
import { time } from './ui.js';
import { openPad } from './pad.js';
import { catalog } from './catalog.js';
import { documentPaper } from './catalog-ui.js';
import { showFile } from './files.js';
import { create } from './compose.js';
import { services } from './after.js';

const stateText={draft:'草稿',pending:'待签署',signed:'已签署',rejected:'已拒绝',revoked:'已撤销',
  expired:'已过期',terminated:'已解除',settled:'已结清',terminating:'待解除',settling:'待结清',issued:'收据已开具'};
const labels={fill:'确认资料',sign:'签署',issue:'发起',claim:'确认领取',remind:'催办',reject:'拒签',revoke:'撤销',
  terminate:'申请解除',settle:'申请结清',cancel:'取消申请',decline:'拒绝申请',approve:'确认申请',repay:'还款提醒',revise:'发起修订'};
function status(c){
  if(c.type==='receipt'&&c.status==='signed')return '收据已完成';
  if(c.proposal)return (c.proposal.by===c.me?'待对方':'待我')+'确认'+(c.status==='settling'?'结清':'解除');
  if(!c.next?.length) return stateText[c.status];
  const me=c.next.includes(c.me);
  const person=c.parties[me?c.me:c.next[0]];
  if(c.type==='receipt'&&c.parties[0].signedAt)return me?'待我领取':'待付款人领取';
  if(!person.confirmed)return me?'待我补充资料':'待'+person.role+'补充资料';
  return me?'待我签署':'待'+person.role+'签署';
}
const role=c=>c.parties?.[c.me]?.role||(c.role==='owner'?'发起人':'签署人');
const people=c=>(c.parties?c.parties.map(p=>p.identity?.name):[c.partyA?.name,c.partyB?.name]).filter(Boolean).join('、');
const title=c=>c.title||c.content?.title||'未命名文书';
const nameOf=type=>catalog.find(t=>t.type===type)?.name||({file:'文件合同',photos:'图片合同'}[type]||'历史合同');
const remaining=c=>{
  if(c.status!=='pending')return '';
  const mins=Math.max(0,Math.ceil((Date.parse(c.expiresAt)-Date.now())/60000));
  return mins>=1440?'剩 '+Math.ceil(mins/1440)+' 天':'剩 '+Math.floor(mins/60)+' 时 '+mins%60+' 分';
};
export function pageNumber(){
  const el=$('#original');
  if(!el)return;
  const badge=document.createElement('span');
  badge.className='page-count';
  el.before(badge);
  const update=()=>{
    if(!badge.isConnected){
      window.removeEventListener('scroll',update);observer.disconnect();return;
    }
    const h=Math.max(400,el.clientWidth*1.414);
    const total=Math.max(1,Math.ceil(el.offsetHeight/h));
    const current=Math.max(1,Math.ceil((innerHeight*.65-el.getBoundingClientRect().top)/h));
    badge.textContent=Math.min(total,current)+' / '+total;
  };
  const observer=new ResizeObserver(update);
  observer.observe(el);
  window.addEventListener('scroll',update,{passive:true});
  update();
}

// 所有分享入口共用写入顺序。离开对话框或切换版本后不再启动过期操作。
let copying=Promise.resolve(),sequence=0;
export function shareBox(el,url,name,index='template'){
  const template=index==='template';
  const hint='仅复制或打开分享面板不代表送达';
  el.innerHTML=`<input data-link="${index}" readonly value="${esc(url)}" aria-label="${template?'模板':'专用邀请'}链接">
    <div class="two"><button class="light copy">复制链接</button><button class="solid send">发给对方</button></div>
    <small role="status" data-share-state>${hint}</small>`;
  const feedback=el.querySelector('small');
  function start(){
    // 多人邀请同时可见，换人复制时同步撤下上一人的等待或成功提示。
    for(const node of document.querySelectorAll('[data-share-state]'))node.textContent=hint;
    feedback.textContent='';
    return ++sequence;
  }
  function active(id){return id===sequence&&feedback.isConnected&&!feedback.closest('dialog:not([open])');}
  on('.copy',()=>{
    const id=start();
    feedback.textContent='正在复制…';
    copying=copying.then(async()=>{
      if(!active(id))return;
      try{
        await navigator.clipboard.writeText(url);
        if(active(id))feedback.textContent='已复制'+name+'链接';
      }catch{
        if(active(id)){
          el.querySelector('input').select();
          feedback.textContent='自动复制不可用，请手动复制上方链接';
        }
      }
    });
  },el);
  on('.send',async()=>{
    const id=start();
    try {
      if(!navigator.share)throw new Error();
      await navigator.share({title:'合签 · '+name,url});
      if(active(id))feedback.textContent='已返回，请自行确认是否送达。';
    } catch(e) {
      if(active(id))feedback.textContent=e.name==='AbortError'?'已取消分享':'系统分享不可用，请复制链接后在微信中自行发送。';
    }
  },el);
}

const opt=(value,label)=>`<option value="${esc(value)}">${esc(label)}</option>`;
const groups={all:'全部',todo:'待办理',draft:'草稿',owner:'已发起',signed:'已签署',ended:'已结束'};
const completed=['signed','terminating','settling','terminated','settled','issued'];
let cache={category:'all',search:'',type:'',status:'',order:'new',days:''};
export async function folder(category){
  const report=category==='report';
  if(Object.hasOwn(groups,category)) cache={category,search:'',type:'',status:'',order:'new',days:''};
  if(report) cache={category:'signed',search:'',type:'',status:'',order:'new',days:''};
  const f=cache;
  page('文件夹',`<div class="folder-bar">
    <div class="query">${ico('search')}<input id="search" type="search" placeholder="搜索标题、签署方或编号" value="${esc(f.search)}"></div>
    <button id="filters">${ico('filter')}筛选</button></div>
    <div class="chips">${Object.entries(groups).map(([k,v])=>`<button data-cat="${k}">${v}</button>`).join('')}</div>
    <div class="row"><small id="total"></small><button class="text" id="reset">清除筛选</button></div>
    ${report?'<p class="note">选择已完成的文书，在签后服务中查看本地签署报告。</p>':''}
    <div id="docs">正在读取…</div>`,{tab:'folder',kind:'folder'});
  const box=$('#docs');
  let docs=[],timer,request=0;
  function draw(){
    if(!box.isConnected)return;
    const list=docs.filter(c=>{
      const cat=f.category;
      if(cat==='draft'&&c.status!=='draft'||cat==='owner'&&(!c.mine||c.status==='draft')||
        cat==='todo'&&!c.next?.includes(c.me)||cat==='signed'&&!completed.includes(c.status)||
        cat==='ended'&&!['expired','settled','rejected','revoked','terminated'].includes(c.status))return false;
      if(f.status&&f.status!==c.status||f.type&&f.type!==c.type)return false;
      if(f.days&&Date.now()-Date.parse(c.createdAt)>+f.days*86400000)return false;
      return [title(c),c.number,people(c),role(c)].join(' ').toLowerCase().includes(f.search.trim().toLowerCase());
    }).sort((a,b)=>(Date.parse(b.createdAt)-Date.parse(a.createdAt))*(f.order==='new'?1:-1));
    on('[data-cat]',b=>{f.category=b.dataset.cat;draw();});
    for(const b of app.querySelectorAll('[data-cat]'))b.setAttribute('aria-pressed',b.dataset.cat===f.category);
    $('#total').textContent=[list.length+' 份',f.type&&nameOf(f.type),stateText[f.status],f.days&&'最近 '+f.days+' 天',f.order==='old'?'最早优先':'最新优先'].filter(Boolean).join(' · ');
    box.innerHTML=list.map(c=>`<a class="record ${c.next?.includes(c.me)?'mine':''}" href="${esc(c.href)}">
      <div class="strip"><span>${esc(nameOf(c.type))}</span><small>${remaining(c)}</small><strong>${esc(status(c))} ›</strong></div>
      <div class="body"><h3>${esc(title(c))} <small>${c.version?'V'+c.version:''}</small></h3>
      <p>${esc(role(c))}　${esc(people(c)||'资料待补充')}</p>
      <small>${time(c.createdAt)}　${esc(c.number||'本机草稿')}</small></div></a>`).join('')
      ||'<div class="empty box">暂无匹配文件<br><a class="text" href="#templates">去选模板</a></div>';
  }
  async function refresh(){
    clearTimeout(timer);
    if(!box.isConnected)return;
    const ticket=++request;
    try {
      const [{contracts:flows},{contracts:classic},drafts]=await Promise.all([flow('list'),api('contracts'),draftList()]);
      if(ticket!==request||!box.isConnected)return;
      docs=[...flows.map(c=>({...c,mine:c.ownerIndex===c.me,href:'#view/'+c.id})),
        ...classic.map(c=>({...c,mine:c.role==='owner',type:c.content?.type||c.type,href:'/classic#contract/'+c.id})),
        ...drafts.filter(d=>!flows.some(c=>c.draftId===d.draftId)).map(d=>({
          href:'#resume/'+d.draftId,title:(d.pending?'查询发起结果 · ':'')+d.content.title,
          type:d.content.type,role:'owner',status:'draft',createdAt:new Date(d.updated).toISOString()
        }))];
      draw();
    } catch {
      if(box.isConnected&&ticket===request)box.innerHTML='<div class="empty">读取失败，正在重新连接…</div>';
    }
    if(ticket===request&&box.isConnected)timer=setTimeout(refresh,3200);
  }
  window.addEventListener('flowchange',refresh);
  window.addEventListener('hashchange',()=>{clearTimeout(timer);window.removeEventListener('flowchange',refresh);},{once:true});
  $('#search').oninput=e=>{f.search=e.target.value;draw();};
  on('#filters',()=>{
    const dlg=sheet('筛选文件',`<div class="person-fields">
      <label>文书类型<select name="type">${opt('','全部类型')+catalog.map(t=>opt(t.type,t.name)).join('')+opt('file','文件合同')+opt('photos','图片合同')}</select></label>
      <label>办理状态<select name="status">${opt('','全部状态')+Object.entries(stateText).map(([k,v])=>opt(k,v)).join('')}</select></label>
      <label>发起时间<select name="days">${opt('','全部时间')+opt(7,'最近一周')+opt(30,'最近 30 天')+opt(180,'最近半年')}</select></label>
      <label>时间排序<select name="order">${opt('new','最新优先')+opt('old','最早优先')}</select></label></div>`,
      [['确认筛选',el=>{el.querySelectorAll('select').forEach(s=>{f[s.name]=s.value;});draw();}]]);
    dlg.querySelectorAll('select').forEach(s=>{s.value=f[s.name];});
  });
  on('#reset',()=>go('folder/all'));
  await refresh();
}
export function inspect(){
  sheet('合同验真',`<p>按编号和版本对照本机历史原件。第三方验真未接入。</p>
    <label>合同编号<input name="number" placeholder="输入完整编号"></label><label>版本<input type="number" min="1" name="version" value="1"></label>`,
    [['查找本机原件',async el=>{
      const number=el.querySelector('input').value.trim(),version=Number(el.querySelector('[name=version]').value);
      if(!number||!Number.isInteger(version)||version<1)throw new Error('请填写编号和有效版本');
      const [{contracts},{contracts:old}]=await Promise.all([flow('list'),api('contracts')]);
      const match=c=>c.number===number&&c.version===version;
      const c=contracts.find(match);
      const other=old.find(match);
      if(!c&&!other)throw new Error('本人文件夹未找到该版本，请检查编号');
      if(!el.open)return;
      if(c)go('view/'+c.id);else location.href='/classic#contract/'+other.id;
    }],['打开文件夹',()=>go('folder')]]);
}

const closing=c=>c.status==='settling'?'结清':'解除';
function actionName(op,c){
  if(op==='reject'&&c.type==='receipt'&&c.me===1)return c.parties[0].signedAt?'拒绝领取':'拒绝办理';
  if(['cancel','approve','decline'].includes(op)) return ({cancel:'取消',approve:'确认',decline:'拒绝'})[op]+closing(c);
  return labels[op]||'到期';
}
const pretty=(p,i)=>`<div class="party-row"><span class="role r${i}">${esc(p.role)}</span>
  <div>${esc(p.identity?.name||'待补充资料')}<small>${esc(p.identity?.phone)}　${esc(p.identity?.idCard)}</small></div>
  <small>${p.signedAt?'已签字':p.confirmed?'已核对':p.identity?'待本人核对':'待填写'}</small></div>`;
function documentHTML(c){
  if(fileType(c.type))return '';
  const signatures=c.parties.map((p,i)=>p.signature?`<canvas data-ink="${i}"></canvas><small>${time(p.signedAt)}</small>`:'');
  return documentPaper(c.content,c.parties.map(p=>p.identity),{signatures});
}
function showInvitation(c,i,el){
  const p=c.parties[i];
  const url=location.origin+'/#join/'+p.token;
  el.innerHTML=`<h3>发给${esc(p.role)}</h3><div class="qr" aria-live="polite">正在本机生成…</div>
    <small>${['localhost','127.0.0.1','[::1]'].includes(location.hostname)?
      '仅本机演示，可在另一个浏览器身份打开。手机扫码需配置局域网地址。':'请使用同一局域网访问。'} 请勿公开邀请。</small><div class="share-controls"></div>`;
  shareBox(el.querySelector('.share-controls'),url,'V'+c.version+' '+p.role,i);
  const qr=el.querySelector('.qr');
  api('invite-qr',{id:c.id,index:i}).then(r=>{
    if(r.url!==url)throw new Error('邀请地址已改变');
    qr.innerHTML=`<img src="${esc(r.image)}" alt="${esc(p.role)}本地签约码">`;
  }).catch(()=>{qr.textContent='制码失败，请刷新或复制下方专用链接';});
}
export async function detail(key,invitation=false){
  const hash=location.hash;
  page('办理详情','<div class="box empty">正在查询最新进度…</div>',{back:()=>go('folder')});
  const marker=app.firstElementChild;
  const token=invitation?key:undefined;
  const data=await flow('get',invitation?{}:{id:key},token);
  if(!marker.isConnected||location.hash!==hash)return;
  show(data,token);
}
function show(c,token){
  const {id,revision,actions,parties,me,content}=c;
  const can=op=>actions.includes(op);
  const self=parties[me];
  const selfFill=can('fill')&&!self.confirmed;
  const pending=c.status==='pending';
  const invites=parties.map((p,i)=>p.token&&!p.signedAt&&(!p.confirmed||c.next.includes(i))?i:-1).filter(i=>i>=0);
  const ordinaryActions=actions.filter(op=>!['fill','sign'].includes(op));
  const original=content?`<div id="original">${documentHTML(c)}</div>`:'';
  const wait=invites.length>0;
  const back=()=>go('folder');
  page(selfFill?'补充签署信息':wait?'分享与进度':'文书详情',`<div class="reading stack" id="detail">
    <div class="progress"><h2 class="status">${ico(completed.includes(c.status)?'check':'report')}${esc(status(c))}</h2>
    <small>${pending?'签署截止 '+time(c.expiresAt)+' · '+remaining(c):'合签个人版 · 仅本机演示'}</small></div>
    <section class="box overview"><h2>${esc(c.title)}</h2>
      <small>${esc(c.number)} · V${c.version} · 我是${esc(role(c))}</small>
      ${parties.map(pretty).join('')}
      ${pending?`<p>发起人是${esc(parties[c.ownerIndex].role)}，${c.type==='receipt'?'仅收款人签字。':'由'+esc(parties[c.firstSigner].role)+'先签。'}发起不代表签署完成。</p>`:''}
      ${c.type==='loan'?'<p>签署及提醒均不能证明转账或还款。</p>':''}
      ${c.proposal?`<p class="note">${esc(parties[c.proposal.by].role)}申请${closing(c)} · ${esc(c.proposal.reason)}</p>`:''}
      <div class="row">${content?'<button id="jumpPaper" class="text">查看全文</button>':''}
        <button class="text" id="refresh">刷新进度</button><span id="network"></span></div>
    </section>
    ${selfFill?'<section class="box" id="fill"></section>':''}
    ${invites.map(i=>`<section class="box invitation" id="invite-${i}"></section>`).join('')}
    <div class="inline-actions">
      ${content&&!invites.length&&c.next.some(i=>i!==me)?'<button id="backLink" class="light">发给对方</button>':''}
      ${can('fill')&&!selfFill?'<button class="light" id="correct">更正本人资料</button>':''}
      ${ordinaryActions.map(op=>`<button data-op="${op}" class="${['approve','claim'].includes(op)?'solid':'light'}">${actionName(op,c)}</button>`).join('')}
    </div>
    ${original}
    ${can('sign')?`<section id="ink" class="box stack">
      <h2>${esc(self.role)}签署区</h2>
      <label class="consent"><input type="checkbox" id="agree">本人已阅读并确认本版完整内容及资料</label>
      <canvas id="myInk" hidden></canvas><button id="write" class="light">手写签名</button>
      <small>本地演示 · 未进行实名认证，请仅使用模拟笔迹。</small>
      <button id="sign" disabled class="solid">确认签署</button></section>
      <div class="dock"><button class="light" id="readTop">返回全文</button><button class="solid" id="jumpSign">到签署区</button></div>`:''}
    ${c.events.length?`<section class="box"><h2>办理记录</h2><ol class="timeline">${c.events.map(e=>`<li>${esc(parties[e.by]?.role||'系统')} · ${esc(labels[e.op]||'已到期')} <small>${time(e.at)}</small>${e.reason?`<p>${esc(e.reason)}</p>`:''}</li>`).join('')}</ol>
      ${c.previousId&&c.me===c.ownerIndex?`<a class="text" href="#view/${c.previousId}">查看上一版本</a>`:''}
      </section>`:''}
    ${content?'<section class="box" id="after"></section>':''}
    <a href="#folder" class="light">返回文件夹</a></div>`,
    {kind:'detail'+(can('sign')?' signing':''),back,right:'<a href="#folder">文件夹</a>'});
  const root=$('#detail');
  on('#backLink',()=>{
    const dlg=sheet('分享办理入口','<p>仅已确认资料的参与人能在原浏览器身份中打开该版本，不会新增签署人。</p><div id="memberLink"></div>',[],'返回');
    shareBox(dlg.querySelector('#memberLink'),location.origin+'/#view/'+id,'V'+c.version+' 办理入口','member');
  });
  const identities=parties.map(()=>({identity:{}}));
  let submitting=false,writing=false,refreshTicket=0;
  async function apply(op,extra={}){
    if(submitting||!root.isConnected)return;
    submitting=true;
    // 在途时冻结整份详情，避免确认后仍可在旧表单更正资料或改写笔迹。
    root.inert=true;
    try{
      const latest=await flow(op,{id,revision,...extra},token);
      if(!root.isConnected)return;
      if(token) history.replaceState(null,'','#view/'+id);
      show(latest);
      if(op==='remind'||op==='repay')toast('已记录站内提醒，未发送短信。');
    }catch(error){
      if(!root.isConnected)return;
      const msg=error.code?error.message:'未收到结果，请刷新进度或原样重试。';
      $('#network').textContent=msg;
      throw new Error(msg);
    }finally{
      root.inert=false;
      submitting=false;
    }
  }
  function fill(changing=false){
    writing=true;
    let box=$('#fill');
    if(!box){
      box=document.createElement('section');box.id='fill';box.className='box';
      $('.overview').after(box);
    }
    const accept=self.identity&&!changing;
    box.innerHTML=`<h2>核对${esc(self.role)}本人资料</h2>
      ${accept?'<p>以上资料由发起人代填，请本人核对。'+(parties.some(p=>p.signedAt)?
        '收款人已签字，资料不符请拒绝并说明更正原因。':'资料不符可更正或拒绝。')+'</p>':personHTML(identities[me].identity,me)}
      <div class="inline-actions">
        ${accept&&!parties.some(p=>p.signedAt)?'<button class="light" id="changeFill">更正资料</button>':''}
        <button id="confirmFill" class="solid">确认本人资料并查看全文</button></div>`;
    const validate=bindPeople(identities,()=>{});
    on('#changeFill',()=>fill(true));
    on('#confirmFill',b=>run(b,async()=>{
      if(validate())await apply('fill',accept?{}:{identity:identities[me].identity});
    }));
    if(changing)box.scrollIntoView({block:'center'});
  }
  if(selfFill)fill();
  on('#correct',()=>{
    if($('#ink')){
      $('#myInk').hidden=true;
      $('#sign').disabled=true;
      $('#agree').checked=false;
      $('#ink').hidden=true;
    }
    $('#correct').hidden=true;
    if($('.dock'))$('.dock').hidden=true;
    fill(true);
    const cancel=document.createElement('button');
    cancel.className='light';
    cancel.textContent='取消更正';
    cancel.onclick=()=>show(c,token);
    $('#fill .inline-actions').append(cancel);
  });
  invites.forEach(i=>showInvitation(c,i,$('#invite-'+i)));
  if(content){
    if(fileType(c.type))showFile($('#original'),content,parties,me);
    else parties.forEach((p,i)=>paint($('[data-ink="'+i+'"]'),p.signature));
    services(c,$('#after'));
  }
  on('#readTop,#jumpPaper',()=>$('#original').scrollIntoView({block:'start'}));
  on('#jumpSign',()=>$('#ink').scrollIntoView({block:'center'}));
  on('[data-op]',btn=>{
    const op=btn.dataset.op;
    if(op==='revise'){
      sheet('发起修订','新版本需各方重新核对签字。原件保留，尚未签完的旧邀请会在新版发起时失效。',[['另起新版本',()=>create(c.type,c)]]);
      return;
    }
    const needs=['reject','terminate','settle','decline'].includes(op);
    const hint={claim:'请核对原件，领取不产生付款人签名或资金流水。',
      remind:'本机记录催办提醒，短信服务未接入。',repay:'仅记录本次还款提醒，不会自动结清或发送短信。',
      approve:'双方确认后状态将变更，原件和办理记录保留。',cancel:'撤销本次申请，保留原件和历史记录。',
      revoke:'撤销后原邀请失效，不能继续签署。',reject:'拒绝后将终止本次办理。请说明原因或更正要求。'}[op];
    sheet(actionName(op,c),`<p>${esc(hint||'请核对双方约定，操作将记入办理记录。')}</p>
      ${c.proposal?`<p>${esc(c.proposal.reason)}</p>`:''}
      ${needs?'<textarea name="reason" placeholder="请输入原因（1 至 500 字）"></textarea>':''}`,
      [['确认'+actionName(op,c).replace(/^确认/,''),dlg=>apply(op,needs?{reason:dlg.querySelector('textarea').value}:{})]]);
  });
  let ink;
  on('#write',()=>{
    if(!$('#agree').checked){$('#agree').focus();return toast('请先阅读并确认本版全文');}
    writing=true;
    openPad({signature:ink,onConfirm:strokes=>{
      if(!root.isConnected)return;
      ink=strokes;
      $('#myInk').hidden=false;
      paint($('#myInk'),ink);
      $('#sign').disabled=false;
      $('#write').textContent='重新手写';
    }});
  });
  on('#sign',b=>run(b,()=>{
    if(!$('#agree').checked||!ink)throw new Error('请本人确认全文后签字');
    if($('#fill'))throw new Error('请先完成资料更正，重新核对后签署');
    return apply('sign',{signature:ink});
  }));
  async function refresh(manual=false){
    if(!root.isConnected||submitting)return;
    const ticket=++refreshTicket;
    try{
      const latest=await flow('get',{id},token);
      if(!root.isConnected||submitting||ticket!==refreshTicket)return;
      if(latest.revision!==revision){
        if(!manual&&(writing||document.querySelector('dialog[open]'))){
          $('#network').textContent='进度有更新，请刷新并重新核对。';return;
        }
        return show(latest,token);
      }
      $('#network').textContent=manual?'已是最新':'';
    }catch(e){if(root.isConnected)$('#network').textContent=e.message;}
  }
  on('#refresh',()=>refresh(true));
  if((pending||c.proposal)&&!selfFill){
    const poll=async()=>{
      if(!root.isConnected)return;
      if(!document.hidden&&!writing)await refresh();
      if(root.isConnected)setTimeout(poll,fileType(c.type)?5000:2200);
    };
    setTimeout(poll,2300);
  }
}
