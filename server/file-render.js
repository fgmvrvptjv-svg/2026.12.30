import { once } from 'node:events';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { limits } from '../public/file-schema.js';

const [{ bytes,ext }] = await once(process,'message');
const input = Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
class ConversionError extends Error {}
function check(condition,message) {
  if (!condition) throw new ConversionError(message);
}
function size(w,h) {
  check(w > 0 && h > 0 && w/h >= 0.15 && w/h <= 6,
    '页面过窄或过长，请拆分为正常比例的单页。');
  return Math.min(1,2000/Math.max(w,h));
}
function fixed({width,height,data}) {
  return {width,height,data:jpeg.encode({width,height,data:Buffer.from(data)},92).data.toString('base64')};
}

// 拍照时写入 EXIF 的方向在落笔前归一。透明像素置于白底，避免导出后变黑。
async function image() {
  let bitmap;
  if (ext==='png') {
    check(input.length>=24 && input.readUInt32BE(16)*input.readUInt32BE(20)<=24000000,'图片请压缩到 2400 万像素内。');
    bitmap=PNG.sync.read(input);
  } else {
    bitmap=jpeg.decode(input,{maxResolutionInMP:24,maxMemoryUsageInMB:420,tolerantDecoding:false});
  }
  const { width:w, height:h, data:src } = bitmap;
  const { default:exifr } = await import('exifr');
  const orientation = await exifr.orientation(input).catch(()=>1) || 1;
  const scale = size(w,h), a=Math.max(1,Math.round(w*scale)), b=Math.max(1,Math.round(h*scale));
  const swap=orientation>=5 && orientation<=8;
  const width=swap ? b : a, height=swap ? a : b;
  const flipX=[2,3,7,8].includes(orientation), flipY=[3,4,6,7].includes(orientation);
  const data=Buffer.alloc(width*height*4,255);
  for (let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const col=Math.floor((swap?y:x)*w/a), row=Math.floor((swap?x:y)*h/b);
    const offset=((flipY?h-1-row:row)*w+(flipX?w-1-col:col))*4;
    const alpha=src[offset+3]/255;
    for(let k=0;k<3;k++) data[(y*width+x)*4+k]=Math.round(255+(src[offset+k]-255)*alpha);
  }
  return [fixed({width,height,data})];
}

async function render(pdf) {
  const { PDFiumLibrary } = await import('@hyzyla/pdfium');
  const lib = await PDFiumLibrary.init();
  let doc;
  const pages=[];
  try {
    doc = await lib.loadDocument(pdf);
    check(doc.getPageCount()>0 && doc.getPageCount()<=limits.pages,'单份文书最多 20 页，请拆分后再试。');
    let encodedBytes=0;
    for(const p of doc.pages()) {
      try {
        const { originalWidth:w,originalHeight:h } = p.getOriginalSize();
        const scale=size(w*2.5,h*2.5)*2.5;
        const pixels=await p.render({scale,renderFormFields:true,colorSpace:'RGBA'});
        const page=fixed(pixels);
        encodedBytes+=page.data.length;
        check(encodedBytes*0.75+input.length <= limits.total,'原文件与固定版合计超过 24 MiB，请压缩或分份。');
        pages.push(page);
      } finally {
        p.close();
      }
    }
  } finally {
    doc?.destroy();
    lib.destroy();
  }
  return pages;
}

async function convert() {
  if (['jpg','jpeg','png'].includes(ext)) return image();
  if (ext==='pdf') return render(input);
  if (ext==='docx' || ext==='xlsx') {
    const {unzipSync} = await import('fflate');
    const main=ext==='docx' ? 'word/document.xml' : 'xl/workbook.xml';
    let total=0, found=false;
    unzipSync(input,{filter(entry){
      total+=entry.originalSize;
      check(total<=64*1024*1024 && !/(?:vbaProject\.bin|externalLinks\/)/i.test(entry.name),
        '请移除宏和外部链接，或将文档另存为 PDF 后导入。解压后最多 64 MiB。');
      if(entry.name===main) found=true;
      return false;
    }});
    check(found,'文件内容与扩展名不一致，请重新保存。');
  }
  const { officeConvert } = await import('./file-office.js');
  return render(await officeConvert(input,ext));
}

try {
  process.send({pages:await convert()});
} catch (error) {
  if (error instanceof ConversionError) process.send({error:error.message});
  else throw error;
}
