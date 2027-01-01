import { esc, on, download, fileType, sheet, run, flow } from './desk-kit.js';
import { time } from './ui.js';
import { jpegPdf } from './file-pdf.js';
import { downloadFile } from './files.js';

async function renderer(){
  if(!window.html2canvas)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='/vendor/html2canvas.js';
    script.onload=resolve;
    script.onerror=()=>reject(new Error('请检查本机依赖后再下载'));
    document.head.append(script);
  });
  return window.html2canvas;
}

// 按当前锁定文书渲染，不把整个页面、邀请或菜单写入下载内容。
// 分段渲染长文，在目标边界附近优先沿空白行分页。
export async function exportPDF(c){
  if(fileType(c.type))return downloadFile(c.content,c.parties);
  const el=document.querySelector('#original .catalog-paper');
  const render=await renderer();
  await Promise.all(Array.from(el.querySelectorAll('img'),img=>img.decode()));
  const width=el.offsetWidth,height=el.offsetHeight,pages=[];
  const h=Math.round(width*1.414),scale=2;
  if(!width)throw new Error('请重新打开原件后下载');
  for(let y=0;y<height;){
    if(!el.isConnected)throw new Error('已离开文书');
    const block=await render(el,{logging:false,scale,width,height:Math.min(h,height-y),y,backgroundColor:'#fff'});
    const ctx=block.getContext('2d');
    let end=block.height;
    if(y+h<height) {
      const scan=Math.floor(end*.15);
      const data=ctx.getImageData(0,end-scan,block.width,scan).data;
      for(let row=scan-1;row>0;row--){
        const start=row*block.width*4;
        let blank=true;
        for(let x=start;x<start+block.width*4;x+=4) if(data[x]<224){blank=false;break;}
        if(blank){ end-=scan-row;break; }
      }
    }
    const page=document.createElement('canvas');
    page.width=width*scale;page.height=(h+40)*scale;
    const out=page.getContext('2d');
    out.fillStyle='#fff';out.fillRect(0,0,page.width,page.height);
    out.drawImage(block,0,0,block.width,end,0,0,block.width,end);
    out.fillStyle='#526560';out.font='22px sans-serif';
    out.fillText('合签 · 本地演示   '+c.number+'   V'+c.version+'   '+(pages.length+1),24,page.height-24);
    pages.push({width:page.width,height:page.height,data:page.toDataURL('image/jpeg',.93)});
    y+=Math.max(1,Math.floor(end/scale));
  }
  download(jpegPdf(pages),c.title+'-V'+c.version+'.pdf','application/pdf');
}
const names={issue:'发起',sign:'签字',claim:'领取',fill:'补充或确认资料',remind:'催办',reject:'拒绝',revoke:'撤销',
  expire:'过期',revise:'修订',terminate:'申请解除',settle:'申请结清',cancel:'取消',decline:'拒绝申请',approve:'确认申请',repay:'还款提醒'};
function report(c){
  return ['合签 · 本地签署过程记录','数据来源为本机演示数据库。未认证、未公证，不能作为第三方出证。',c.title,
    c.number+' · V'+c.version,...c.events.map(e=>[time(e.at),c.parties[e.by]?.role||'系统',names[e.op],e.reason].filter(Boolean).join('　'))].join('\n');
}
const saveReport=c=>download(report(c),c.number+'-V'+c.version+'-演示记录.txt');
function delivery(c,proof){
  const title=proof?'申请出证报告':'发送至邮箱';
  sheet(title,`<p>仅演示地址核对和附件预览。邮件和正式出证未接入，不会扣费。</p>
    <label>收件邮箱<input name="email" type="email" placeholder="demo@example.invalid" required></label>`,
    [['预览附件',el=>{
      const input=el.querySelector('input');
      if(!input.reportValidity())return false;
      sheet(title+' · 核对',`<p>收件人　${esc(input.value)}</p><p>${esc(c.title)} · V${c.version}</p>
        ${proof?'<pre>'+esc(report(c))+'</pre>':'<p>附件为下方原件的本地演示 PDF。</p>'}`,
        [['确认并检查服务',()=>sheet('服务未接入','未发送邮件、未购买服务或出证。可在本机保存演示附件。',
          [['下载到本机',()=>proof?saveReport(c):exportPDF(c)]],'返回')],['返回修改',()=>delivery(c,proof)]]);
    }]]);
}
export function services(c,root){
  const ready=['signed','settled','terminated','terminating','settling'].includes(c.status);
  const map={
    pdf:['下载 PDF',()=>exportPDF(c)],
    report:['签署报告',()=>sheet('本地签署记录','<pre>'+esc(report(c))+'</pre>',[['下载演示记录',()=>saveReport(c)]],'返回')],
    compare:['原件核对',async()=>{
      const saved=await flow('get',{id:c.id});
      const same=c.version===saved.version&&JSON.stringify(c.content)===JSON.stringify(saved.content)&&
        c.parties.every((p,i)=>JSON.stringify(p.signature)===JSON.stringify(saved.parties[i].signature));
      if(!root.isConnected)return;
      sheet('本地历史对照','<p>'+esc(c.number)+' · V'+c.version+'</p><p>'+(same?'与本机该版本的正文、附件及签名一致。':'记录有更新，请刷新后重新核对。')+'第三方验真未接入。</p>',[],'返回');
    }],
    mail:['发送至邮箱',()=>delivery(c,false)],
    certificate:['签署证书',()=>sheet('证书信息','<p>未接入数字证书服务。可保存本机过程记录，记录不具备证书效力。</p>',
      [['保存过程记录',()=>saveReport(c)]],'返回')],
    proof:['申请出证',()=>delivery(c,true)],
    law:['法律服务',()=>sheet('法律服务说明','<p>第三方咨询未接入，资料不会外发。请核对办理记录后自行选择渠道。</p><label class="consent"><input type="checkbox" required>我已了解</label>',
      [['检查服务',el=>{if(!el.querySelector('input').reportValidity())return false;
        sheet('服务未接入','当前无法转接。可在本机下载过程记录。',[['下载记录',()=>saveReport(c)]]);} ]])]
  };
  root.innerHTML=`<h2>${ready?'签后服务':'文书工具'}</h2><div class="inline-actions">
    ${Object.entries(map).filter(([key])=>ready||['report','compare'].includes(key)).map(([key,[label]])=>
      `<button class="light" data-service="${key}">${label}</button>`).join('')}</div>
    ${!ready?'<p>签署完成后可使用签后服务。</p>':''}
    ${ready&&c.parties.length>2?'<p>多人文件不支持直接解除，请与所有参与人另拟解除协议。</p>':''}`;
  on('[data-service]',b=>run(b,()=>map[b.dataset.service][1]()),root);
}
