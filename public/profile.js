import { $, esc, go, ico, local, mask, on, page, paint, run, sample, sheet, toast } from './desk-kit.js';
import { openPad } from './pad.js';

// 个人设置只影响本机这一个浏览器身份。合同和待签件始终读取各自的快照。
const labels = { name:'姓名',phone:'手机号',email:'邮箱地址' };
const defaults = { name:'',phone:'',email:'',notify:true,signature:null,revision:0 };
const settings = async () => ({ ...defaults,...await local('profile') });
const current = screen => location.hash === '#me/' + screen || (!screen && location.hash === '#me');
const emailMask = value => value.replace(/^(.).*@/,'$1***@');
const short = (key,value) => !value ? '未设置' : key === 'phone' ? mask(value) : key === 'email' ? emailMask(value) : value;
const link = (key,label,summary,icon = 'me') =>
  `<a class="menu" href="#me/${key}">${ico(icon)}<span>${label}</span><small>${esc(summary)}</small>${ico('right')}</a>`;
const sub = (title,html,parent = '') => page(title,`<div class="profile-body">${html}</div>`,
  { kind:'profile-page',back:()=>go(parent ? 'me/' + parent : 'me') });

async function save(person,changes) {
  const update = async () => {
    const latest = await settings();
    if (latest.revision !== person.revision) throw new Error('本地设置已在其他页面更改，请返回个人中心重新核对。');
    await local('profile',{ ...latest,...changes,revision:latest.revision+1 });
  };
  if (navigator.locks) await navigator.locks.request('heqian-profile',update);
  else await update();
}

function home(person) {
  page('个人中心',`<div class="profile-grid">
    <a href="#me/info" class="profile-hero">
      <div><b>${esc(person.name || '本地用户')}</b><span>演示账号</span></div>
      <small>${esc(mask(person.phone) || '手机号未设置')}</small>
      <strong>查看个人信息 ${ico('right')}</strong>
    </a>
    <section class="box profile-sign">
      <a href="#me/signature">${ico('edit')}<div>我的签名<small>${person.signature ? '查看或重写' : '添加手写样式'}</small></div>${ico('right')}</a>
      <a href="#folder">${ico('folder')}<div>我的合同<small>查看文件夹</small></div>${ico('right')}</a>
    </section>
    <section class="box">
      ${link('info','个人资料','姓名、手机与邮箱')}
      ${link('verify','签署验证方式','本人手写确认','shield')}
      ${link('notify','通知提醒',person.notify ? '首页待办已开' : '首页待办已关','bell')}
    </section>
    <section class="box">
      <a class="menu" href="#folder/report">${ico('report')}<span>签署报告</span><small>本地记录</small>${ico('right')}</a>
      ${link('help','使用帮助','新手指南','help')}
      ${link('account','账号管理','高级设置','me')}
    </section>
    <p class="footnote">资料仅保存在本机。请只填虚构信息，勿录入真实笔迹。</p>
  </div>`,{tab:'me',kind:'profile-page'});
}

function info(person) {
  sub('个人信息',`<section class="box">
    ${Object.entries(labels).map(([key,label])=>link(key,label,short(key,person[key]),'edit')).join('')}
    <div class="menu">${ico('shield')}<span>实名状态</span><small>未接入</small></div>
    </section><section class="box">
    ${link('verify','签署验证方式','本人手写确认','shield')}
    ${link('account','高级设置','账号管理')}
    </section><p class="note">发起时可选择「使用本地资料」填入姓名和手机号。证件号由本人逐份填写，历史合同保持原样。</p>`);
}

function edit(person,key) {
  const label = labels[key];
  const demo = key === 'email' ? 'demo@example.invalid' : sample(0)[key];
  const detail = {
    name:'更新姓名后，原签名样式将停用。进行中的文书不会自动更名。如需更正已发起的文书，请查看原件并发起新版本。',
    phone:'请填写以 1 开头的 11 位虚构手机号。短信验证未接入，不会发送验证码。',
    email:'请填写虚构邮箱。邮件验证未接入，本系统不会发送邮件或附件。',
  }[key];
  sub('变更' + label,`<section class="box profile-editor">
    <p>当前${label}　${esc(short(key,person[key]))}</p><p class="note">${detail}</p>
    <label for="profile-value">新${label}</label>
    <input id="profile-value" type="${key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}"
      placeholder="请输入${label}" autocomplete="off" required>
    <button class="text" id="profile-sample">填入虚构示例</button>
    <p class="error" role="alert" id="profile-error"></p>
    <button class="solid" id="review-profile">核对变更</button>
    </section><a class="menu box" href="#folder/todo">查看待办理文件 ${ico('right')}</a>`,'info');
  const input = $('#profile-value');
  const error = $('#profile-error');
  input.oninput = () => { error.textContent=''; };
  on('#profile-sample',()=>{input.value=demo;input.focus();error.textContent='';});
  function check() {
    const value = input.value.trim();
    if (!value) return '请填写新' + label;
    if (value === person[key]) return '与当前' + label + '相同，请重新填写';
    if (key === 'name' && value.length > 40) return '姓名最多 40 个字符';
    if (key === 'phone' && !/^1\d{10}$/.test(value)) return '请输入以 1 开头的 11 位手机号';
    if (key === 'email' && (!input.validity.valid || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) {
      return '请输入完整的邮箱地址';
    }
    return '';
  }
  on('#review-profile',()=>{
    error.textContent=check();
    if(error.textContent) return input.focus();
    const value=input.value.trim();
    sheet('确认变更' + label,`<p>新的${label}　<b>${esc(short(key,value))}</b></p><p>${detail}</p>
      <p>仅更新本机演示资料，不进行身份认证。</p>`,[['确认保存',async()=>{
      await save(person,{[key]:value,...(key==='name'&&person.signature ? {signature:null,retired:true} : {})});
      if(current(key)) go('me/info');
    }]]);
  });
}

function signature(person) {
  sub('我的签名',`<section class="box profile-editor">
    <h2>手写样式</h2><p>仅用于本机查看。每份合同都须本人当次手写并主动确认。</p>
    ${person.signature ? '<canvas id="my-ink" aria-label="本地签名样式"></canvas>' :
      `<p class="profile-no-ink">${person.retired?'姓名已更改，请重新手写样式':'还没有保存签名样式'}</p>`}
    <button class="solid" id="write">${person.signature?'重新手写':'添加签名样式'}</button>
    ${person.signature ? '<button class="light" id="remove-ink">移除样式</button>' : ''}
    <div class="error" id="signature-error" role="alert"></div>
  </section>`);
  if (person.signature) paint($('#my-ink'),person.signature);
  async function update(signature) {
    await save(person,{ signature,retired:false });
    if(current('signature')) go('me/signature');
  }
  on('#write',()=>openPad({onConfirm:async ink=>{
    if (!current('signature')) return;
    try { await update(ink); }
    catch (error) { if (current('signature')) $('#signature-error').textContent=error.message; }
  }}));
  on('#remove-ink',()=>sheet('移除本地样式','既有签署记录和合同原件不会改变。',[['确认移除',()=>update(null)]]));
}

function verify() {
  const methods = [
    ['人脸识别','需要接入本人身份验证服务。当前不会唤起摄像头或采集人脸。'],
    ['面容 ID','需要设备支持和本人授权。当前不会申请读取设备的面容信息。'],
    ['指纹验证','需要设备支持和本人授权。当前不会录入指纹。'],
    ['签署密码','需要完成身份认证再设置签署密码。当前不会要求输入或保存密码。'],
  ];
  sub('签署验证方式',`<section class="box">
    <div class="menu">${ico('check')}<span>本人手写并确认</span><small>当前方式</small></div>
    ${methods.map(([name],i)=>`<button class="menu" data-method="${i}">${ico('shield')}<span>${name}</span>
      <small>待接入</small>${ico('right')}</button>`).join('')}
    </section><p class="note">普通演示合同无需刷脸。已明确要求核验的历史待签件仍遵循原约定，无法在此取消核验。</p>`);
  on('[data-method]',button=>{
    const [label,description]=methods[button.dataset.method];
    sheet(label + ' · 待接入',`<p>${description}</p>
      <p>外部认证未接入，仍使用本人手写并确认。</p>`,[['查看手写样式',()=>go('me/signature')]],'返回');
  });
}

function notify(person) {
  sub('通知提醒',`<section class="box">
    <button class="menu" id="home-reminder" role="switch" aria-checked="${person.notify}">
      ${ico('bell')}<span>首页显示待办详情</span><i></i></button>
    <a class="menu" href="#folder/todo">${ico('folder')}<span>查看待处理</span>${ico('right')}</a>
    <button class="menu" data-alert="短信通知">${ico('bell')}<span>短信通知</span><small>待接入</small>${ico('right')}</button>
    <button class="menu" data-alert="邮件通知">${ico('bell')}<span>邮件通知</span><small>待接入</small>${ico('right')}</button>
    </section><p class="note">关闭首页详情仍保留待办数量和文件夹记录。催办和还款提醒请进入对应合同查看。</p>`);
  on('#home-reminder',button=>run(button,async()=>{
    await save(person,{notify:!person.notify});
    if(!button.isConnected) return;
    person.notify=!person.notify;
    person.revision++;
    button.setAttribute('aria-checked',String(person.notify));
    toast(person.notify ? '首页将显示待办详情' : '已隐藏首页待办详情');
  }));
  on('[data-alert]',button=>{
    const key=button.dataset.alert==='短信通知'?'phone':'email';
    const target=short(key,person[key]);
    sheet(button.dataset.alert,`<p>本机登记的${labels[key]}　${esc(target)}</p>
      <p>投递服务未接入，不会向外发送。可改用站内待办。</p>`,
      [['查看待办',()=>go('folder/todo')],['变更' + labels[key],()=>go('me/'+key)]],'返回');
  });
}

function account() {
  sub('账号管理',`<section class="box">
    ${link('info','个人信息','本地资料')}
    ${link('verify','签署验证方式','本人手写确认','shield')}
    ${link('cancel','账号注销','模拟操作')}
    </section><p class="note">当前为隔离演示身份。切换浏览器、访问地址或清除网站数据，会影响您查阅原有记录。</p>
    <a class="menu box" href="#folder">进入文件夹核对原件 ${ico('right')}</a>`);
}

function simulate() {
  sub('账号注销',`<section class="box profile-editor">
    <h2>注销前请先核对</h2>
    <p>请先查看待办、已签文件和本机资料。真实服务中的账号注销可能影响后续访问。</p>
    <a class="menu" href="#folder/todo">查看待处理文件 ${ico('right')}</a>
    <p class="note">这里只演示确认步骤，不会提交注销申请、清空账号或删除任何资料。</p>
    <button id="simulate" class="light">模拟注销</button>
  </section>`,'account');
  on('#simulate',()=>{
    sheet('确认模拟注销',`<p>本机资料、签名样式、草稿及历史合同将全部保留。</p>
      <label class="profile-consent"><input type="checkbox">我已了解这只是演示</label>`,
      [['确认模拟',dialog=>{
        if (!dialog.querySelector('input').checked) throw new Error('请先勾选确认。');
        sub('模拟结果',`<section class="box profile-editor"><h2>确认流程演示结束</h2>
          <p>没有实际注销，原有资料和档案均已保留。</p>
          <a class="solid" href="#me">返回个人中心</a></section>`,'account');
      }]]);
  });
}

const topics = [
  ['如何体验双方签署？','用两个独立浏览器身份分别扮演签署人。第一方发起后在另一浏览器打开邀请，核对角色、补齐本人资料，按页面显示的顺序阅读全文并手写。请勿将邀请码发送给真人。'],
  ['发起成功就是签署成功吗？','发起后请查看合同进度。租房由接收方先签，借条需双方分别签署，收据只有收款人签字。签署不能证明款项已实际转移。'],
  ['如何使用自有文件？','选择文件或图片发起，核对页序和内容，按角色放置签名区。无法转换时可在本机另存 PDF 再导入。不要上传真实文件。'],
  ['怎么修改已发起的合同？','草稿可直接修改。已发起的文书请进入文件夹核对当前状态，按可用操作撤销或修订。修订须另行签署，已签原件保持不变。'],
  ['怎么解除或结清？','从已完成的两方合同查看可用操作。申请解除或借条结清需要对方确认。待确认期间可取消，对方可以拒绝。'],
  ['为什么无法使用认证或 AI？','人脸、AI 和外部投递均未接入。请手动起草并亲自手写确认。旧版要求核验的合同仍需要原验证方式。'],
  ['如何找回原合同？','使用原浏览器身份、相同地址与端口打开文件夹。保留本机数据库和网站数据。关闭全部隐私窗口后可能无法再次访问其临时身份。'],
];
function help() {
  sub('使用帮助',`<section class="box profile-help">
    <h2>新手指南</h2>
    ${topics.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}
  </section><a class="solid" href="#templates">查看合同模板</a>`);
}

export async function profile(key) {
  const views = { info,signature,verify,account,notify,help,cancel:simulate };
  const route=location.hash;
  const person=await settings();
  if(location.hash!==route) return;
  if(Object.hasOwn(labels,key)) return edit(person,key);
  if(Object.hasOwn(views,key)) return views[key](person);
  home(person);
}
