import { api,esc } from './ui.js';
import { checkSize, checkSource, defaultZone, limits, pageHeight, personLabel, zoneHeight } from './file-schema.js';
import { jpegPdf } from './file-pdf.js';

export function initFile(type) {
  return { type,title:'',count:2,sources:[],pages:[],zones:[],accepted:false };
}

function save(bytes,name) {
  const link = document.createElement('a');
  link.href=URL.createObjectURL(bytes);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

export function downloadFile(content,parties=[]) {
  const pdf=jpegPdf(content.pages,content.zones,parties);
  save(new Blob([pdf],{type:'application/pdf'}),content.title+'-本地演示.pdf');
}

function read(file) {
  if (!file.size || file.size>limits.source) throw new Error('请选择不超过 8 MiB 的非空文件。');
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onerror=()=>reject(new Error('读取失败，请重新选择。'));
    reader.onload=()=>resolve({name:file.name,data:reader.result});
    reader.readAsDataURL(file);
  });
}

const pct = x=>x*100+'%';
const button=(key,label,disabled=false)=>`<button type="button" data-file="${key}" ${disabled?'disabled':''}>${label}</button>`;
const options=(list,value)=>list.map((text,i)=>`<option value="${i}" ${i===value?'selected':''}>${esc(text)}</option>`).join('');
const roles=doc=>Array.from({length:doc.count},(_,i)=>personLabel(i));

function position(node,p,z) {
  Object.assign(node.style,{left:pct(z.x),top:pct(z.y),width:pct(z.w),height:pct(zoneHeight(p,z.w))});
}

function strokes(signature) {
  const paths=signature.map(line=>{
    const points=line.map(([x,y])=>Number(x)*250+','+Number(y)*100);
    if(points.length===1)points.push(points[0]);
    return 'M'+points.join(' L');
  });
  return `<svg viewBox="0 0 250 100" role="img" aria-label="本次手写笔迹" width="100%" height="100%">
    <path d="${paths.join(' ')}" fill="none" stroke="#172b42" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function sheets(doc,parties,myIndex,editable) {
  return doc.pages.map((page,k)=>{
    const source=doc.sources[doc.type==='file'?0:k];
    const regions=doc.zones.map(({role,page:index},i)=>{
      if(k!==index) return '';
      const ink=parties[role]?.signature;
      const label=personLabel(role)+(myIndex===role?' · 我':'');
      const tag=editable?'button':'div';
      return `<${tag} ${editable?'type="button"':''} class="file-zone ${ink?'ink':''} ${role===myIndex?'my':''}"
        data-zone="${i}" data-role="${role}" aria-label="${label}签署区" title="${label}">
        ${ink ? strokes(ink) : label}</${tag}>`;
    }).join('');
    return `<section class="file-sheet" data-page="${k}">
      <header><span>${esc(source.name)}</span><b>第 ${k+1} / ${doc.pages.length} 页</b></header>
      <div class="file-paper" style="aspect-ratio:${page.width} / ${pageHeight(page)}">
        <img src="data:image/jpeg;base64,${page.data}" draggable="false" alt="第 ${k+1} 页原文" style="height:${pct(page.height/pageHeight(page))}">
        ${regions}
      </div>
      ${editable && doc.type==='photos'?`<footer>${button('up','上移',!k)}${button('down','下移',k===doc.pages.length-1)}${button('remove','移除本页')}</footer>`:''}
    </section>`;
  }).join('');
}

function reader(container,doc,{parties=[],myIndex=-1,edit=false,scale=1}={}) {
  const root=container.querySelector('.file-reader');
  const pageOptions=doc.pages.map((_,i)=>'第 '+(i+1)+' 页');
  root.innerHTML=`<div class="file-tools">
      <select aria-label="跳至页面" data-jump>${options(pageOptions,0)}</select>
      ${button('minus','缩小') }<span data-scale></span>${button('plus','放大')}
      ${!edit && myIndex>=0?button('mine','定位我的签名'):''}
    </div>
    <div class="file-scroll" tabindex="0" aria-label="固定版文书"><div class="file-stack">
      ${sheets(doc,parties,myIndex,edit)}</div></div>`;
  const scroll=root.querySelector('.file-scroll');
  const find=sel=>root.querySelector(sel);
  const jump=find('[data-jump]');
  const regions=[...root.querySelectorAll('[data-zone]')];
  for(const el of regions) {
    const z=doc.zones[el.dataset.zone];
    position(el,doc.pages[z.page],z);
  }
  const zoom=factor=>{
    const x=(scroll.scrollLeft+scroll.clientWidth/2)/(scroll.scrollWidth||1);
    const y=(scroll.scrollTop+scroll.clientHeight/2)/(scroll.scrollHeight||1);
    scale=Math.min(3,Math.max(1,factor));
    find('.file-stack').style.width=pct(scale);
    find('[data-scale]').textContent=pct(scale);
    find('[data-file=minus]').disabled=scale===1;
    find('[data-file=plus]').disabled=scale===3;
    scroll.scrollLeft=x*scroll.scrollWidth-scroll.clientWidth/2;
    scroll.scrollTop=y*scroll.scrollHeight-scroll.clientHeight/2;
  };
  const reveal=node=>{
    const r=node.getBoundingClientRect(),s=scroll.getBoundingClientRect();
    scroll.scrollLeft+=r.left-s.left+(r.width-scroll.clientWidth)/2;
    scroll.scrollTop+=r.top-s.top+Math.min(0,(r.height-scroll.clientHeight)/2);
  };
  let current=0;
  const mine=regions.filter(el=>Number(el.dataset.role)===myIndex);
  const locate=find('[data-file=mine]');
  if (locate) locate.onclick=()=>{
    if(mine.length) reveal(mine[current++%mine.length]);
  };
  jump.onchange=()=>reveal(find('[data-page="'+jump.value+'"]'));
  scroll.onscroll=()=>{
    const top=scroll.getBoundingClientRect().top+scroll.clientHeight/2;
    const current=[...root.querySelectorAll('[data-page]')].find(el=>el.getBoundingClientRect().bottom>top);
    if(current) jump.value=current.dataset.page;
  };
  find('[data-file=minus]').onclick=()=>zoom(scale-0.25);
  find('[data-file=plus]').onclick=()=>zoom(scale+0.25);
  zoom(scale);
  return {root,scroll,regions,reveal,zoom:()=>scale};
}

export function showFile(el,doc,parties=[],myIndex=0) {
  el.innerHTML=`<div class="file-box">
    <div class="file-reader"></div>
    <div class="file-tools">${button('pdf','下载 PDF')}
      <details><summary>导入原件（${doc.sources.length}）</summary>
        ${doc.sources.map((s,i)=>button('source-'+i,'下载 '+esc(s.name))).join('')}</details></div>
    <small>本机演示 · PDF 保留固定版及本次已确认笔迹。导入原件不含新增签名。</small>
  </div>`;
  reader(el,doc,{parties,myIndex});
  el.querySelector('[data-file=pdf]').onclick=()=>downloadFile(doc,parties);
  doc.sources.forEach((s,i)=>{
    el.querySelector('[data-file=source-'+i+']').onclick=()=>{
      const bytes=Uint8Array.from(atob(s.data.split(',')[1]),c=>c.charCodeAt(0));
      save(new Blob([bytes],{type:'application/octet-stream'}),s.name);
    };
  });
}

function clamp(z,p) {
  z.w=Math.max(0.13,Math.min(0.46,z.w));
  z.x=Math.min(1-z.w,Math.max(0,z.x));
  z.y=Math.min(1-zoneHeight(p,z.w),Math.max(0,z.y));
}

function dragZone(el,doc,z,select,changed) {
  let drag;
  function move(x,y) {
    z.x=x; z.y=y;
    clamp(z,doc.pages[z.page]);
    position(el,doc.pages[z.page],z);
  }
  el.onpointerdown=e=>{
    if(e.button || !e.isPrimary) return;
    select();
    el.setPointerCapture(e.pointerId);
    drag={pointer:e.pointerId,rect:el.parentElement.getBoundingClientRect(),
      x:e.clientX,y:e.clientY,initialX:z.x,initialY:z.y};
  };
  el.onpointermove=e=>{
    if(e.pointerId!==drag?.pointer) return;
    move(drag.initialX+(e.clientX-drag.x)/drag.rect.width,drag.initialY+(e.clientY-drag.y)/drag.rect.height);
  };
  el.onlostpointercapture=e=>{
    if(e.pointerId!==drag?.pointer) return;
    const moved=drag.initialX!==z.x || drag.initialY!==z.y;
    drag=null;
    if(moved) changed();
  };
  el.onkeydown=e=>{
    const delta={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!delta) return;
    e.preventDefault();
    move(z.x+delta[0]/100,z.y+delta[1]/100);
    changed();
  };
  el.onclick=select;
}

export function mountFile(el,doc,onChange=()=>{}) {
  const photos=doc.type==='photos';
  el.innerHTML=`<section class="file-box">
    <h3>${photos?'图片发起':'文件发起'}</h3>
    <div class="file-pick">
      <label>${photos?'从相册选择图片':'选择本机文件'}
        <input data-import="picker" type="file" ${photos?'accept=".jpg,.jpeg,.png" multiple':'accept=".pdf,.doc,.docx,.xlsx"'}></label>
      ${photos?'<label>拍照<input data-import="camera" type="file" accept="image/jpeg,image/png" capture="environment"></label>':''}
    </div>
    <small>${photos?'JPG / PNG · 可多选，拍照取决于设备支持':'PDF / DOC / DOCX / XLSX · 在本机转换，重新选择会替换原页'}<br>
    单个文件 ≤ 8 MiB，合计最多 20 页。请仅使用虚构资料。</small>
    <div class="file-progress" role="status" tabindex="-1"></div>
    <div class="file-editor"></div>
  </section>`;
  const status=el.querySelector('.file-progress');
  const box=el.querySelector('.file-editor');
  const find=sel=>box.querySelector(sel);
  let selected=0, view;
  function change() {
    doc.accepted=false;
    const consent=find('#file-consent');
    if(consent) consent.checked=false;
    onChange(doc);
  }
  function repaint(focus=false) {
    const scale=view?.zoom()||1;
    if(!doc.pages.length) {box.innerHTML=''; view=null; return}
    box.innerHTML=`<h3>指定签署区域</h3>
      <small>拖动彩色区域即可定位，建议放在文末留白。选中后可调大小或移动到其他页。</small>
      <div class="file-reader"></div>
      <div class="file-presets">${roles(doc).map((label,i)=>button('add-'+i,'＋ '+label)).join('')}</div>
      <div class="file-adjust"></div>
      <label class="file-check"><input id="file-consent" type="checkbox" ${doc.accepted?'checked':''}>
      <span>已核对固定版内容、页序和签署区，确认没有遮挡正文。签署人会看到导入原件及固定版。本机演示不提供认证或存证。</span></label>`;
    view=reader(box,doc,{edit:true,scale});
    const {regions,reveal,scroll}=view;
    const select=i=>{
      selected=i;
      regions.forEach((node,k)=>node.classList.toggle('active',Number(node.dataset.zone)===i));
      const z=doc.zones[i];
      const bar=find('.file-adjust');
      if(!z) {bar.textContent='请添加签署区，每位签署人至少一个。';return}
      bar.innerHTML=`<div class="file-tools"><b>${personLabel(z.role)}</b>
        <select aria-label="移动签署区至" data-target>${options(doc.pages.map((_,k)=>'移至第 '+(k+1)+' 页'),z.page)}</select>
        ${button('locate','定位')}${button('delete','删除')}</div>
        <label>大小<input aria-label="签署区大小" type="range" min="13" max="46" value="${Math.round(z.w*100)}"></label>`;
      const zone=find('[data-zone="'+i+'"]');
      find('[data-target]').onchange=e=>{
        z.page=Number(e.target.value);
        clamp(z,doc.pages[z.page]);
        change(); repaint(true);
      };
      find('[data-file=locate]').onclick=()=>reveal(zone);
      find('[data-file=delete]').onclick=()=>{
        doc.zones.splice(i,1); selected=Math.max(0,i-1); change(); repaint(true);
      };
      const slider=find('input[type=range]');
      slider.oninput=()=>{
        z.w=Number(slider.value)/100;
        clamp(z,doc.pages[z.page]);
        position(zone,doc.pages[z.page],z); change();
      };
    };
    regions.forEach(node=>{
      const i=Number(node.dataset.zone);
      dragZone(node,doc,doc.zones[i],()=>select(i),change);
    });
    roles(doc).forEach((_,i)=>{
      find('[data-file=add-'+i+']').onclick=()=>{
        if(doc.zones.length>=100){status.textContent='每份合同最多 100 个签署区。';return}
        const z=defaultZone(doc,i,Number(find('[data-jump]').value));
        if(doc.zones.some(p=>p.page===z.page && p.x===z.x && p.y===z.y)) z.y=0.45;
        doc.zones.push(z);
        selected=doc.zones.length-1;
        change(); repaint(true);
      };
    });
    if(photos) for(const btn of box.querySelectorAll('.file-sheet footer button')) {
      btn.onclick=()=>{
        const i=Number(btn.closest('[data-page]').dataset.page);
        const op=btn.dataset.file;
        if(op==='remove') {
          doc.sources.splice(i,1); doc.pages.splice(i,1);
          doc.zones=doc.zones.filter(z=>z.page!==i);
          for(const zone of doc.zones) if(zone.page>i) zone.page--;
          selected=0;
        } else {
          const j=op==='up'?i-1:i+1;
          for (const arr of [doc.sources,doc.pages]) [arr[i],arr[j]]=[arr[j],arr[i]];
          for (const z of doc.zones) z.page=z.page===i?j:z.page===j?i:z.page;
        }
        change(); repaint();
        const target=find('[data-page="'+Math.max(0,Math.min(i,doc.pages.length-1))+'"]');
        if(target) view.reveal(target);
      };
    }
    find('#file-consent').onchange=e=>{
      doc.accepted=e.target.checked;
      onChange(doc);
    };
    select(selected);
    if(focus) {
      const zone=find('[data-zone="'+selected+'"]');
      if(zone) reveal(zone);
    } else scroll.scrollTop=0;
  }
  function updateRoles() {
    doc.zones=doc.zones.filter(z=>z.role<doc.count);
    if(!doc.pages.length)return;
    for(let i=doc.positioned||0;i<doc.count;i++) {
      if(!doc.zones.some(z=>z.role===i)) doc.zones.push(defaultZone(doc,i));
    }
    doc.positioned=doc.count;
  }
  const inputs=el.querySelectorAll('[data-import]');
  async function upload(files) {
    if(!files.length) return;
    const count=(photos?doc.pages.length:0)+files.length;
    if(count>limits.pages){status.textContent='合计最多 20 页，请减少图片。';return}
    const active=()=>status.isConnected;
    const sources=photos?[...doc.sources]:[], pages=photos?[...doc.pages]:[];
    try {
      // 选取结束后先收起资料输入键盘，避免点击排序时页面突然改变高度。
      status.focus({preventScroll:true});
      inputs.forEach(input=>input.disabled=true);
      box.inert=true;
      change();
      for(const [i,file] of files.entries()) {
        status.textContent='正在本机转换 '+(i+1)+' / '+files.length+'，请稍候…';
        const source=await read(file);
        if(!active()) return;
        checkSource(source,doc.type);
        const out=await api('convert',source);
        if(!active()) return;
        sources.push(source);
        pages.push(...out.pages);
        checkSize({pages,sources});
      }
      if(!photos||!doc.pages.length) {
        doc.zones=[];
        doc.positioned=0;
      }
      Object.assign(doc,{sources,pages});
      if(!doc.title.trim()) doc.title=sources[0].name.replace(/\.[^.]+$/,'').slice(0,80);
      updateRoles();
      selected=0;
      status.textContent='已导入 '+pages.length+' 页，请逐页核对。';
      change(); repaint();
    } catch(error) {
      if(!active()) return;
      const retry=document.createElement('button');
      retry.type='button'; retry.textContent='重试'; retry.onclick=()=>upload(files);
      status.textContent=error.message+' 已有页面保持不变。';
      status.append(retry);
    } finally {
      if(active()) {
        inputs.forEach(input=>input.disabled=false);
        box.inert=false;
      }
    }
  }
  for(const input of inputs) input.onchange=()=>{
    const files=[...input.files];
    input.value='';
    upload(files);
  };
  updateRoles();
  repaint();
}
