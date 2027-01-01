import { $, app, esc, flow, go, on, run, page, sheet, toast, local, service, mask,
  randomId, fileType, bindPeople, personHTML, sample, ico } from './desk-kit.js';
import { newDocument, template, roleNames, fillExample, validateDocument, summaryRows } from './catalog.js';
import { documentPaper, mountFields } from './catalog-ui.js';
import { mountImages, gallery } from './extras.js';
import { initFile, mountFile, showFile } from './files.js';
import { validateFile } from './file-schema.js';
import { pageNumber } from './records.js';

const draftKey=d=>'draft/'+d.draftId;
const tag=(role,i)=>`<span class="role r${i}">${esc(role)}</span>`;
const stored=d=>local(draftKey(d),d);
const deadline=()=>new Date(Date.now()+30*86400000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
const clearDraft=d=>local(draftKey(d),null);
const changeText='保留后可从「文件夹 → 草稿」恢复。新稿单独填写资料，不复用原有笔迹。';
const sessions=new BroadcastChannel('heqian-draft-progress');
sessions.onmessage=async({data})=>{
  const active=app.querySelector('[data-working]');
  if(!active||active.dataset.working!==data)return;
  try{
    const {contracts}=await flow('list');
    const issued=contracts.find(c=>c.draftId===data);
    if(issued&&active.isConnected){
      await local('draft/'+data,null);
      if(active.isConnected)go('view/'+issued.id);
    }
  }catch{if(active.isConnected)toast('未能同步发起结果，请到文件夹重新查询');}
};

export async function create(type,source,index) {
  if(type==='complaint')return location.replace('/classic#complaint');
  const file=fileType(type);
  const content=source?structuredClone(source.content):file?initFile(type):newDocument(type);
  const ownerIndex=source?.ownerIndex??index??0;
  const labels=file?Array.from({length:content.count},(_,i)=>source?.parties[i].role||'签署方 '+(i+1)):roleNames(type);
  if(file)content.accepted=false;
  const d={
    draftId:randomId(),identityVersion:1,content,ownerIndex,step:0,
    parties:labels.map((role,i)=>({role,identity:i===ownerIndex?{}:null})),
    ...(file&&{expiresAt:deadline()}),
    ...(source&&{previousId:source.id,from:source.number+' · V'+source.version})
  };
  if(source||index!=null) {
    d.updated=Date.now();
    await stored(d);
    history.replaceState(null,'','#resume/'+d.draftId);
  }
  return edit(d);
}

export async function resume(id) {
  const hash=location.hash;
  const [d,list]=await Promise.all([local('draft/'+id),flow('list')]);
  if(location.hash!==hash)return;
  const issued=list.contracts.find(c=>c.draftId===id);
  if(issued) { await local('draft/'+id,null); return go('view/'+issued.id); }
  if(!d)throw new Error('此草稿已移除，请在文件夹核对原件。');
  if(d.pending)return recovery(d);
  edit(d);
}

function heading(type) {
  return fileType(type)?(type==='file'?'文件发起':'图片发起'):template(type).name;
}
function peopleUI(d,file) {
  const {parties,ownerIndex,content:{type}}=d;
  const labels=type==='loan'?['我出借','借给我']:type==='receipt'?['我收款','我付款']:parties.map(p=>'我是'+p.role);
  const mine=parties[ownerIndex];
  return `<section class="box participants">
    ${file?'':`<div class="role-tabs">${labels.map((label,i)=>`<button data-role="${i}" aria-pressed="${i===ownerIndex}">${esc(label)}</button>`).join('')}</div>`}
    <div class="row">${tag(mine.role,ownerIndex)}<b>本人信息</b><button id="samplePeople" class="text">虚构示例</button></div>
    ${personHTML(mine.identity,ownerIndex,false)}
    <div class="row"><button id="myInfo" class="text">使用本地资料</button><button class="muted" id="face">人脸识别 · 待接入 ${ico('right')}</button></div>
    ${parties.map(({identity,role},i)=>i===ownerIndex?'':`<div class="other">
      <div class="row">${tag(role,i)}<small>${identity?'须本人核对':'待对方填写'}</small>
        <div class="segment">${['对方填','由我填'].map((label,k)=>`<button data-fill="${i}" data-mode="${k}" aria-pressed="${Boolean(identity)===!!k}">${label}</button>`).join('')}</div>
      </div>${identity?personHTML(identity,i):''}</div>`).join('')}
    <small>仅用虚构资料。签署须本人手写确认，代填不代表已核验。</small>
  </section>`;
}
function fileSetup(d) {
  return `<div class="box person-fields">
    <label>合同名称<input id="file-title" value="${esc(d.content.title)}" placeholder="输入文件合同名称"></label>
    <label>签署人数<select id="file-count">${[2,3,4,5,6].map(n=>`<option value="${n}" ${n===d.content.count?'selected':''}>${n} 人</option>`).join('')}</select></label>
    <label>签署截止<input type="datetime-local" id="file-deadline" value="${esc(d.expiresAt)}"></label>
  </div>`;
}

function edit(d,focus=''){
  const {content,ownerIndex,parties,step}=d,{type}=content;
  const file=fileType(type),steps=file?['签署信息与签名位置']:template(type).steps;
  const last=step===steps.length-1;
  const back=()=>step?move(step-1):switchTo();
  const toolbar=`<button id="save">存草稿</button>`;
  page(heading(type),`<div class="steps">${steps.map((s,i)=>`<button class="${i<=step?'done':''}" data-step="${i}" ${i>step?'disabled':''}><i></i>${esc(s)}</button>`).join('')}</div>
    <div id="work" data-working="${esc(d.draftId)}" class="${file?'importing':'compose-grid'}"><div class="stack">
    ${d.from?`<p class="note">修订自 ${esc(d.from)}。原件保留，发起新版后旧待签邀请作废。</p>`:''}
    ${file?fileSetup(d):''}
    ${!step?peopleUI(d,file):''}
    <div class="row tools-row"><button class="text" id="swap">更换模板</button>
      ${file?'':'<button class="text" id="ai">AI 起草 · 待接入</button><button id="demo" class="text">填入示例</button>'}</div>
    <div id="business"></div>
    ${!file&&last?`<section class="box"><label>补充备注<textarea id="notes" placeholder="可选，其他签署方可见">${esc(content.notes)}</textarea></label>
      ${d.imageWarning?'<p class="error">上次有未完成的附件，请重选或确认现有图片。<button id="checkImages" class="text">已核对图片</button></p>':''}
      <h3>图片附件</h3><div id="pictures"></div></section>`:''}
    </div>${file?'':'<aside class="live"><small>全文预览 · 随填写更新</small><div id="live"></div></aside>'}</div>
    <div class="dock">${step?'<button id="prev" class="light">上一步</button>':''}
      <button id="next" class="solid">${last?'下一步 · 确认信息':'下一步'}</button></div>`,
    {back,right:toolbar,kind:'writing'});
  const work=$('#work');
  function paint() {
    if(!file&&work.isConnected) $('#live').innerHTML=documentPaper(content,parties.map(p=>p.identity));
  }
  function changed() {
    if(!work.isConnected)return;
    d.identityVersion++;
    d.updated=Date.now();
    history.replaceState(null,'','#resume/'+d.draftId);
    stored(d).catch(e=>toast(e.message));
    paint();
  }
  function move(n,key) {
    d.scroll||={};
    d.scroll[step]=scrollY;
    d.step=n;
    edit(d,key);
  }
  function switchTo(i) {
    const next=async keep=>{
      if(!keep)await clearDraft(d);
      else { d.updated=Date.now();await stored(d); }
      if(i!=null) return create(type,null,i);
      go('templates');
    };
    if(!d.updated&&!d.from)return next(false);
    sheet(i!=null?'切换发起身份':'更换模板',changeText,[['保留原稿',()=>next(true)],['放弃原稿',()=>next(false)]]);
  }
  const validPeople=bindPeople(parties,changed);
  let fields;
  if(file) {
    $('#file-title').oninput=e=>{content.title=e.target.value;changed();};
    $('#file-deadline').oninput=e=>{d.expiresAt=e.target.value;changed();};
    $('#file-count').onchange=e=>{
      const n=+e.target.value;
      content.count=n;
      content.accepted=false;
      content.zones=content.zones.filter(z=>z.role<n);
      parties.splice(n);
      while(parties.length<n)parties.push({role:'签署方 '+(parties.length+1),identity:null});
      changed();move(0);
    };
    mountFile($('#business'),content,()=>{if(work.isConnected){$('#file-title').value=content.title;changed();}});
  } else {
    fields=mountFields($('#business'),content,step,changed);
    paint();
    if(focus) fields.focus(focus);
  }
  const imageReady=$('#pictures')&&mountImages($('#pictures'),content.images,'所有签署方可见');
  work.addEventListener('imageschange',()=>{
    d.imageWarning=!!$('#pictures .extra-warning')||!!$('#pictures .extra-image span');
    changed();
  });
  on('#checkImages',btn=>{
    if(imageReady()){
      d.imageWarning=false;
      btn.parentElement.remove();
      changed();
    }
  });
  if($('#notes')) $('#notes').oninput=e=>{content.notes=e.target.value;changed();};
  on('[data-step]',b=>move(+b.dataset.step));
  on('#swap',()=>switchTo());
  on('[data-role]',b=>{if(+b.dataset.role!==ownerIndex)switchTo(+b.dataset.role);});
  on('#prev',back);
  on('#face',()=>service('人脸识别'));
  on('#ai',()=>service('AI 智能起草'));
  on('#demo',()=>{fillExample(content);changed();move(step);});
  on('#samplePeople',()=>{parties[ownerIndex].identity=sample(ownerIndex);changed();move(step);});
  on('#myInfo',b=>run(b,async()=>{
    const profile=await local('profile');
    if(!profile?.name&&!profile?.phone)throw new Error('请先在个人中心保存虚构资料');
    if(!work.isConnected)return;
    const person=parties[ownerIndex].identity;
    for(const key of ['name','phone'])if(profile[key])person[key]=profile[key];
    changed();move(step);
  }));
  on('[data-fill]',b=>{
    const person=parties[b.dataset.fill];
    const mode=+b.dataset.mode;
    if(Boolean(person.identity)===!!mode)return;
    const set=()=>{person.identity=mode?{}:null;changed();move(step);};
    if(person.identity?.name||person.identity?.phone||person.identity?.idCard)
      sheet('改为对方填','清除刚才的代填资料？',[['确认清除',set]]);
    else set();
  });
  on('#save',b=>run(b,async()=>{
    if(imageReady&&!imageReady())return;
    d.updated=Date.now();await stored(d);
    if(b.isConnected)go('folder/draft');
  }));
  on('#next',b=>run(b,async()=>{
    if(!validPeople()||fields&&!fields.validate()||imageReady&&!imageReady())return;
    if(last&&d.imageWarning)throw new Error('请先核对上次未完成的图片上传');
    if(!last)return move(step+1);
    if(file) {
      if(!d.expiresAt||Date.parse(d.expiresAt)<=Date.now())throw new Error('请选择未来的签署截止时间');
      validateFile(content);
    } else {
      try {validateDocument(content);}
      catch(error){
        if(error.field==='notes')$('#notes').focus();
        else if(error.field)move(error.step||0,error.field);
        toast(error.message);return;
      }
    }
    d.scroll||={}; d.scroll[step]=scrollY;
    changed();
    summary(d);
  }));
  if(!focus)scrollTo(0,d.scroll?.[step]||0);
}

function summary(d){
  const {content,parties}=d;
  const file=fileType(content.type);
  const rows=file?[
    {label:'文件页数',value:content.pages.length,step:0,group:'固定版'},
    {label:'签署区',value:content.zones.length,step:0,group:'固定版'},
    {label:'签署截止',value:d.expiresAt.replace('T',' '),step:0,group:'固定版'}
  ]:summaryRows(content);
  let group='';
  const back=()=>edit(d);
  page('确认信息',`<div class="reading stack" data-working="${esc(d.draftId)}">
    <section class="box"><h2>${ico('report')}${esc(content.title)}</h2>
      ${parties.map(({identity:p,role},i)=>`<button class="summary-row" data-locate="0">${tag(role,i)}<span>${p?esc(p.name)+'　'+esc(mask(p.phone))+'<br>'+esc(p.idType)+' · '+esc(mask(p.idCard))+(i!==d.ownerIndex?' · 待本人核对':''):'待对方补充'}</span>${ico('edit')}</button>`).join('')}
    </section><section class="box">
    ${rows.map(row=>{
      const title=group===row.group?'':`<h3>${esc(group=row.group)}</h3>`;
      return title+`<button class="summary-row" data-locate="${row.step}" data-key="${esc(row.key)}">
        <span>${esc(row.label)}</span><b>${esc(row.value)}</b>${ico('right')}</button>`;
    }).join('')}</section>
    ${file?'':`<section class="box"><button class="row" data-locate="${d.step}">备注及图片 ${ico('edit')}</button>
      <p>${esc(content.notes||'无备注')}</p>${gallery(content.images)}</section>`}
    <div class="dock"><button id="back" class="light">返回修改</button><button class="solid" id="preview">预览全文</button></div></div>`,{back,kind:'confirming'});
  on('#back',back);
  on('[data-locate]',b=>{d.step=Number(b.dataset.locate);edit(d,b.dataset.key);});
  on('#preview',btn=>run(btn,async()=>{
    const {draftId,identityVersion,ownerIndex,previousId,expiresAt}=d;
    let result;
    try {
      result=await flow('prepare',{draftId,identityVersion,ownerIndex,previousId,parties,content,
        ...(file&&{expiresAt:new Date(expiresAt).toISOString()})});
    } catch(e) {
      if(e.issuedId)return openIssued(d,btn,e.issuedId);
      if(!btn.isConnected)return;
      if(e.identityVersion!=null){
        d.identityVersion=Math.max(d.identityVersion,e.identityVersion)+1;
        d.step=0;edit(d);
        return toast('资料已变更，请重新核对身份及正文后预览');
      }
      throw e;
    }
    if(!btn.isConnected||d.identityVersion!==identityVersion)return;
    if(result.draftId!==draftId||result.identityVersion!==identityVersion||result.ownerIndex!==ownerIndex)
      throw new Error('回执与当前资料不一致，请返回重新核对');
    preview(d,result);
  }));
}

function preview(d,result) {
  const {content,parties,snapshot}=result;
  const file=fileType(content.type);
  const back=()=>summary(d);
  const instruction=content.type==='receipt'?'仅收款人签字，付款人发起时确认申请即可。':
    content.type==='loan'||file?'各方核对并补齐资料后，由发起人先签。':'对方先补充或核对资料并签字，之后轮到您签字。';
  page('全文预览',`<div class="reading stack" data-working="${esc(d.draftId)}"><p class="note">${instruction} 发起后本版内容锁定。</p>
    <div id="original">${file?'':documentPaper(content,parties.map(p=>p.identity))}</div>
    <button id="fee" class="text">本机演示免费 · 查看费用说明</button>
    <label class="consent box"><input type="checkbox" id="read">我已核对本版全文、资料和待补项</label>
    <div class="dock"><button id="back" class="light">返回修改</button><button id="issue" class="solid">${content.type==='receipt'&&d.ownerIndex===1?'确认申请':'发起签署'}</button></div></div>`,{back});
  if(file)showFile($('#original'),content,parties,d.ownerIndex);
  else pageNumber();
  on('#fee',()=>sheet('发起费用','<p>本次仅在本机生成一份演示文书，无需付费或购买额度。支付、优惠及正式签章服务均未接入。</p>',
    [['查看本次明细',()=>sheet('费用预览','<p>'+esc(content.title)+' · 1 份</p><p>本机合计 0 元。不发起支付。</p>',[],'返回全文')]]));
  on('#back',back);
  on('#issue',btn=>run(btn,async()=>{
    if(!$('#read').checked){$('#read').focus();toast('请先核对全文并勾选确认');return;}
    d.pending=snapshot;
    $('#return').disabled=$('#back').disabled=true;
    await send(d,btn,'issue');
  }));
}
function recovery(d,message='发起结果尚未确定，请查询或原样重试。') {
  page('核对发起结果',`<section class="box reading stack" data-working="${esc(d.draftId)}"><h2>${esc(d.content.title)}</h2><p role="alert">${esc(message)}</p>
    <button class="solid" id="resolve">查询发起结果</button>
    <button id="repeat" class="light">原样重试</button><a href="#folder">查看文件夹</a></section>`);
  on('#resolve,#repeat',b=>run(b,()=>send(d,b,b.id==='resolve'?'resolve':'issue')));
}
async function openIssued(d,btn,id){
  await clearDraft(d);
  sessions.postMessage(d.draftId);
  window.dispatchEvent(new Event('flowchange'));
  if(btn.isConnected) go('view/'+id);
}
async function send(d,btn,op){
  const {draftId,pending:snapshot}=d;
  const root=btn.closest('.reading');
  root.inert=true;
  try{
    await stored(d);
    const c=await flow(op,{draftId,snapshot});
    if(c.unissued) {
      delete d.pending;
      d.identityVersion++;
      await stored(d);
      if(btn.isConnected){edit(d);toast('确认未发起，旧请求已失效，请重新核对');}
      return;
    }
    await openIssued(d,btn,c.id);
  } catch(e) {
    if(e.issuedId)return openIssued(d,btn,e.issuedId);
    if(e.identityVersion!=null){
      delete d.pending;
      d.identityVersion=Math.max(d.identityVersion,e.identityVersion)+1;
      await stored(d);
      if(btn.isConnected){d.step=0;edit(d);toast('资料或版本已变更，请重新核对');}
    } else if(btn.isConnected) recovery(d,e.message+' 请查询发起结果，或原样重试。');
  } finally { root.inert=false; }
}
