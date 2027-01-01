import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileTask } from '../server/file-task.js';
import { PDFiumLibrary } from '@hyzyla/pdfium';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { convertFile } from '../server/files.js';
import { defaultZone, validateFile, pageHeight } from '../public/file-schema.js';
import { jpegPdf } from '../public/file-pdf.js';

const src=(ext,bytes)=>({name:'本地演示.'+ext,data:'data:application/octet-stream;base64,'+Buffer.from(bytes).toString('base64')});
const page=(width,height,r)=>({width,height,data:Buffer.alloc(width*height*4,r)});
function doc(sources,pages,type='photos') {
  const file={type,title:'本地演示',count:3,sources,pages,accepted:true};
  file.zones=[0,1,2].map(i=>defaultZone(file,i));
  return validateFile(file);
}
const sample=()=>src('jpg',jpeg.encode(page(240,300,238)).data);

test('004 导入 · 本地 LibreOffice 将 DOC、DOCX 和带数字的 XLSX 逐页转换为可签版',async()=>{
  const samples=await fileTask(new URL('./file-office-example.js',import.meta.url),{});
  for(const ext of ['doc','docx','xlsx']) {
    const source=src(ext,samples[ext]);
    const {pages}=await convertFile(source);
    const file=doc([source],pages,'file');
    assert.equal(file.pages.length,1);
    assert.equal(file.sources[0].data===source.data,true);
    const {width,height,data}=jpeg.decode(Buffer.from(pages[0].data,'base64'));
    let visible=0;
    for(let y=Math.floor(height*.06);y<height*.25;y++) {
      for(let x=0;x<width;x++) if(data[4*(y*width+x)]<100) visible++;
    }
    assert.ok(visible>150,ext+' 页面上应有实际内容');
  }
});

test('004 导入 · JPG / PNG 原件和固定版分离，跨页、跨签署人笔迹导出后 PDFium 重开并复查位置',async()=>{
  const second=page(400,200,255);
  for(let i=0;i<second.data.length;i+=4) second.data[i]=70;
  const sources=[sample(),src('png',PNG.sync.write(second))];
  const pages=[];
  for(const source of sources) pages.push(...(await convertFile(source)).pages);
  const file=doc(sources,pages);
  file.zones[0]=defaultZone(file,0,0);
  file.zones[2]={page:1,role:2,w:.19,x:.36,y:.4};
  const parties=[{signature:[[[0,0],[1,1]]]},{},{signature:[[[1,0],[0,1]]]}];
  const bytes=jpegPdf(file.pages,file.zones,parties);
  const pdfium=await PDFiumLibrary.init();
  let pdf;
  try {
    pdf=await pdfium.loadDocument(bytes);
    assert.equal(pdf.getPageCount(),2);
    for (const [index,zone] of [[0,file.zones[0]],[1,file.zones[2]]]) {
      const p=pdf.getPage(index);
      const {data,width,height}=await p.render({scale:2});
      assert.ok(Math.abs(width/height-pages[index].width/pageHeight(pages[index]))<0.002);
      function hasInk(z,u,v) {
        const x=Math.round(width*(z.x+z.w*u));
        const y=Math.round(height*z.y+width*z.w*v/2.5);
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++) {
          const k=((y+dy)*width+x+dx)*4;
          if(data[k]<110 && data[k+1]<110 && data[k+2]<110) return true;
        }
        return false;
      }
      assert.ok(hasInk(zone,index ? .75 : .25,.25));
      assert.equal(hasInk(zone,index ? .25 : .75,.25),false);
      if(index===1) {
        assert.equal(hasInk(file.zones[1],.5,.5),false);
        assert.ok(data[0]<100 && data[1]>220,'第二页仍为青色图片');
      }
      p.close();
    }
  } finally {
    pdf?.destroy();
    pdfium.destroy();
  }
  const imported=await convertFile(src('pdf',bytes));
  assert.equal(imported.pages.length,2);
  assert.ok(imported.pages[0].width<imported.pages[0].height);
  assert.ok(imported.pages[1].width>imported.pages[1].height);
});

test('004 导入 · 拒绝无效格式、错页、空缺人员、页面尺寸漂移、区域越界重叠或未确认',async()=>{
  const source=sample();
  await assert.rejects(convertFile({...source,name:'示例.xlsx'}),/格式与内容不一致/);
  await assert.rejects(convertFile(src('pdf',Buffer.from('%PDF-1.4'))),/无法读取/);
  const {pages}=await convertFile(source);
  const file=doc([source],pages);
  for(const corrupt of [
    d=>d.zones[0].page=5,d=>d.zones[0].role=6,d=>d.zones.pop(),d=>d.pages[0].height++,
    d=>d.zones[0].x=-.1,d=>d.zones[0].y=.99,d=>d.zones[1].x=d.zones[0].x,
    d=>d.zones[0].w=.5,d=>d.accepted=false,d=>d.sources.length=0,
  ]) {
    const invalid=structuredClone(file);
    corrupt(invalid);
    assert.throws(()=>validateFile(invalid));
  }
  assert.throws(()=>validateFile(file,4),/人数/);
});
