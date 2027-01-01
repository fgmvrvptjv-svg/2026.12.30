import { pageHeight } from './file-schema.js';

// PDF 嵌入固定版 JPEG。页面和笔迹都从同一归一化坐标转换，保留原有宽高比。
// 所有 PDF 指令仅含内部常量和数值，文档文本、名称不会拼入指令。
const n = value => value.toFixed(4);
function ink(z, signature, width, height) {
  const x = z.x * width;
  const y = (1-z.y) * height;
  const w = z.w * width, h = w / 2.5;
  const lines = [`q ${n(x)} ${n(y-h)} ${n(w)} ${n(h)} re W n`,
    `1 J 1 j 0.09 0.17 0.26 RG ${n(h*0.013)} w`];
  for (const stroke of signature) {
    stroke.forEach(([u,v],i)=>lines.push(n(x+u*w)+' '+n(y-v*h)+(i?' l':' m')));
    if (stroke.length===1) lines.push(n(x+stroke[0][0]*w)+' '+n(y-stroke[0][1]*h)+' l');
    lines.push('S');
  }
  lines.push('Q');
  return lines.join('\n');
}

export function jpegPdf(pages,zones=null,parties=[]) {
  if (!pages?.length) throw new Error('还没有可下载的页面。');
  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [0];
  let total = 0;
  const append = data=>{
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    total += bytes.length;
  };
  const obj = (...parts)=>{
    offsets.push(total);
    append((offsets.length-1)+' 0 obj\n');
    for (const part of parts) append(part);
    append('\nendobj\n');
  };
  append('%PDF-1.4\n');
  obj('<< /Type /Catalog /Pages 2 0 R >>');
  obj('<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(4+i*3)+' 0 R').join(' ')+'] >>');
  obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((page,i)=>{
    const buff = Uint8Array.from(atob(page.data.split(',').at(-1)), c=>c.charCodeAt(0));
    const width = 595;
    const h = width*page.height/page.width;
    const height = zones ? width*pageHeight(page)/page.width : h;
    const txt = [
      'q '+width+' 0 0 '+n(h)+' 0 '+n(height-h)+' cm /Background Do Q',
    ];
    if (zones) {
      const info = zones.filter(z=>z.page===i && parties[z.role]?.signature);
      for (const z of info) txt.push(ink(z,parties[z.role].signature,width,height));
      // 提示文字画在页面下方预留，不影响原文坐标。
      txt.push('BT /Demo 7 Tf 0.3 0.4 0.4 rg 8 4 Td (HEQIAN / LOCAL DEMO   '+(i+1)+' / '+pages.length+
        '     Signed here: '+[...new Set(info.map(z=>'#'+(z.role+1)))].join(', ')+') Tj ET');
    }
    const stream = txt.join('\n');
    const k = 4+i*3;
    obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${n(height)}]
      /Resources << /XObject << /Background ${k+1} 0 R >> /Font << /Demo 3 0 R >> >> /Contents ${k+2} 0 R >>`);
    obj(`<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width ${page.width} /Height ${page.height} /Filter /DCTDecode /Length ${buff.length} >>\nstream\n`,buff,'\nendstream');
    obj('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
  });
  const start = total;
  append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for (const o of offsets.slice(1)) append(String(o).padStart(10,'0')+' 00000 n \n');
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const a of chunks) { result.set(a,offset); offset+=a.length; }
  return result;
}
