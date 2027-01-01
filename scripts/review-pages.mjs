// 可重做的本机效果图检查。不使用日常数据库或既有浏览器身份。
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, cp, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { fits, landscape, portrait } from '../e2e/fixtures.js';
import { issue, invitation, fill, sign, refresh, action } from '../e2e/desk004-helpers.js';

const root=resolve(import.meta.dirname,'..');
const tmp=join(root,'tmp');
await mkdir(tmp,{recursive:true});
const dir=await mkdtemp(join(tmp,'esign004-screen-'));
for(const name of ['server.js','public','server','package.json']){
  await cp(join(root,name),join(dir,name),{recursive:true});
}
const photos=join(dir,'pages');
await mkdir(photos);
let processHandle,port=0,origin;
async function stop(){
  if(processHandle&&processHandle.exitCode===null){
    const end=once(processHandle,'exit');
    processHandle.kill();
    await end;
  }
}
async function start(){
  await stop();
  processHandle=spawn(process.execPath,['server.js'],{cwd:dir,windowsHide:true,stdio:['ignore','pipe','ignore'],
    env:{...process.env,PORT:String(port),AI_MODE:'off',FACE_MODE:'off',LAN_HOST:''}});
  const result=await Promise.race([once(processHandle.stdout,'data'),once(processHandle,'exit')]);
  const match=String(result[0]).match(/http:\/\/127\.0\.0\.1:(\d+)/);
  if(!match)throw new Error('未能启动本机独立服务');
  origin=match[0];
  port=Number(match[1]);
}
const browser=await chromium.launch({channel:process.env.E2E_CHANNEL||'msedge'});
const index=[];
let errors=0,external=0;
const desktop={width:1440,height:900};
async function user(viewport){
  const p=await browser.newPage({viewport,hasTouch:viewport!==desktop,isMobile:viewport!==desktop,locale:'zh-CN'});
  p.on('pageerror',()=>errors++);
  p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin+'/'))external++;});
  return p;
}
const goto=async(p,hash,target)=>{
  await p.goto(origin+'/#'+hash);
  await p.locator(target).first().waitFor();
};
async function snap(p,key,caption){
  const {width,height}=p.viewportSize();
  await p.evaluate(()=>document.fonts.ready);
  await fits(p);
  // 屏蔽所有链接、签约码、参与人信息、手写画布及文件签名。仅输出本地演示。
  const file=width+'-'+key+'.png';
  const privateFields=p.locator('.qr, [data-link],canvas,.file-zone.ink,.cat-person,.party-row,.person-fields input:not(:placeholder-shown),.summary-row:has(.role) b,.summary-row:has(.role)>span:nth-child(2)');
  await p.screenshot({path:join(photos,file),animations:'disabled',mask:[privateFields],maskColor:'#ddebe9'});
  index.push({width,height,file,caption});
}
const color=new PNG({width:520,height:400});
color.data.fill(255);
for(let y=48;y<200;y+=25) for(let x=34;x<430;x++){
  for(let i=0;i<5;i++) color.data.writeUInt32BE(0x82c9beff,((y+i)*520+x)*4);
}
const diagram={name:'虚构色板.png',mimeType:'image/png',buffer:PNG.sync.write(color)};
try{
  await start();
  const owner=await user(desktop), peer=await user(portrait);
  for(const p of [owner,peer]){
    for(const [key,path,el,label] of [
      ['home','','#counts b','首页'],['library','templates','#catalog a','模板库'],
      ['paper','template/receipt','#begin','空白收据预览'],['lease','create/lease','.participants','房屋信息'],
      ['loan','create/loan','.participants','个人借条'],['receipt','create/receipt','.participants','个人收据'],
      ['profile','me','.profile-hero','个人中心'],['file','create/file','#file-title','文件发起']
    ]){
      await goto(p,path,el);
      await snap(p,key,label);
    }
    await goto(p,'create/photos','[data-import=picker]');
    await p.locator('[data-import=picker]').setInputFiles(diagram);
    await p.locator('.file-zone').first().waitFor();
    await p.locator('.file-sheet').first().scrollIntoViewIfNeeded();
    await snap(p,'zones','图片签署区定位');
    if(p===peer){
      await p.setViewportSize(landscape);
      await p.locator('.file-zone').first().scrollIntoViewIfNeeded();
      await snap(p,'rotated','横屏签署区');
      await p.setViewportSize(portrait);
    }
    await goto(p,'create/lease','#samplePeople');
    await p.click('#samplePeople');
    await p.click('#demo');
    await p.click('#next');
    await p.locator('#doc-period').waitFor();
    await p.selectOption('#doc-paymentPeriod','year');
    await snap(p,'rent','月价年付');
    await p.click('#next');
    await p.locator('#notes').waitFor();
    await snap(p,'terms','承诺约定');
    await p.click('#next');
    await p.locator('#preview').waitFor();
    await snap(p,'summary','确认信息');
    if(p===peer)await p.goto(origin+'/');
  }
  const id=await issue(owner);
  await owner.locator('.qr img').waitFor();
  await snap(owner,'share','分享与进度');
  const url=await invitation(owner,1);
  await goto(peer,url.split('#')[1],'#confirmFill');
  await snap(peer,'invitation','接收人补充资料');
  await fill(peer,url);
  await snap(peer,'read','接收人全文核对');
  await peer.click('#jumpSign');
  await snap(peer,'sign','本人签署区');
  await peer.check('#agree');
  await peer.click('#write');
  await peer.setViewportSize(landscape);
  await snap(peer,'pad','横屏手写空白画布');
  await peer.click('.pad-cancel');
  await peer.setViewportSize(portrait);
  await sign(peer);
  await refresh(owner);
  await sign(owner);
  await refresh(peer);
  await snap(peer,'signed','已签署原件');
  await action(peer,'terminate','演示协商完成');
  await refresh(owner);
  await snap(owner,'after','解除申请与待办');
  await action(owner,'approve');
  await start();
  for(const p of [owner,peer]){
    await goto(p,'folder/all','a.record[href="#view/'+id+'"]');
    await snap(p,'folder','重启后的文件夹');
    await p.click('a.record[href="#view/'+id+'"]');
    await expect(p.locator('.status')).toContainText('已解除');
    await expect(p.locator('#original canvas')).toHaveCount(2);
    await expect(p.locator('#original')).toContainText('按年支付');
    await snap(p,'ended','已解除与原件保留');
  }
  if(errors+external)throw new Error('有页面异常或非本机请求');
  const html=`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>合签个人版 · 本地实测</title><style>body{font:16px system-ui;margin:0;background:#edf6f4;color:#153630}header{background:#069d93;color:white;padding:22px}main{display:flex;flex-wrap:wrap;gap:15px;align-items:start;padding:16px}a{width:min(100%,360px);color:inherit;text-decoration:none;padding:12px;background:white;border-radius:12px}img{width:100%;display:block;margin-top:9px}small{color:#5b7473}</style>
  <header>合签个人版　·　实际运行页面 ${index.length} 张<br>仅本机演示，手机为 Edge 模拟。浅灰绿色色块遮盖身份、签名与邀请。点击查看原图。</header><main>${index.map(o=>`<a href="${o.file}">${o.caption}　<small>${o.width} × ${o.height}</small><img src="${o.file}"></a>`).join('')}</main></html>`;
  await writeFile(join(photos,'index.html'),html);
  console.log('实际页面',index.length,'独立服务重启及双方查档通过。页面异常',errors,'对外请求',external);
  console.log('本机相册',dir.split(/[\\/]/).pop()+'/pages/index.html');
}finally{
  await browser.close();
  await stop();
  for(const suffix of ['','-wal','-shm','-journal'])await unlink(join(dir,'data','esign.sqlite'+suffix)).catch(()=>{});
}
