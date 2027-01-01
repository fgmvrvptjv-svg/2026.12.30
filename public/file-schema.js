// 发起、确认与下载均使用固定版的同一坐标系（左上角为原点，按页归一化）。
export const limits = { source:8 * 1024 * 1024, total:24 * 1024 * 1024, pages:20, persons:6 };
export const kinds = {
  pdf:'JVBERi0', doc:'0M8R4KGxGu', docx:'UEsDB', xlsx:'UEsDB',
  png:'iVBORw0KGgo', jpg:'/9j/', jpeg:'/9j/',
};
const check = (condition, message) => { if (!condition) throw new Error(message); };
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const encoded = (data, prefix) => typeof data === 'string' && data.startsWith(prefix) &&
  data.length % 4 === 0 && !/[^A-Za-z0-9+/]/.test(data.slice(0,-2)) && /^(?:[A-Za-z0-9+/][A-Za-z0-9+/=]|==)$/.test(data.slice(-2));

// 固定版由本机统一编码为基线 JPEG，头部中的像素尺寸必须匹配坐标底图。
function matchesJpeg(data,width,height) {
  if (!encoded(data,'/9j/') || !atob(data.slice(-8)).endsWith('\xff\xd9')) return false;
  const head = atob(data.slice(0,1024));
  const word = p => head.charCodeAt(p)*256+head.charCodeAt(p+1);
  for (let i=2;i+10<head.length;) {
    if (head.charCodeAt(i)!==255 || word(i+2)<2) return false;
    if (head.charCodeAt(i+1)===0xc0) return word(i+5)===height && word(i+7)===width;
    i+=2+word(i+2);
  }
  return false;
}

export function checkSource({name,data} = {}, expected) {
  check(typeof name === 'string' && name.length <= 140 && /^[^\\/:*?"<>|\x00-\x1f]+\.[\w]+$/.test(name), '文件名不可用，请简化文件名。');
  const ext = name.split('.').at(-1).toLowerCase();
  const type = ['jpg','jpeg','png'].includes(ext) ? 'photos' : 'file';
  check(Object.hasOwn(kinds,ext) && (!expected || expected === type), '请选择 PDF、DOC、DOCX、XLSX 文件，或使用图片发起选择 JPG / PNG。');
  check(typeof data === 'string' && data.length < limits.source * 4 / 3 + 150, '单个文件最多 8 MiB，请压缩后重选。');
  const comma = data.indexOf(',');
  check(comma < 120 && /^data:[\w+./-]*;base64,$/.test(data.slice(0,comma+1)) &&
    encoded(data.slice(comma+1), kinds[ext]), '文件格式与内容不一致，请重新导出后再选。');
  return ext;
}

export const personLabel = role => role === 0 ? '发起人' : '签署方 ' + (role+1);

// 原图下方保留三行签署留白，默认放置六个区域也不会遮住正文。
export function pageHeight(page) {
  return page.height + page.width * 0.4;
}
export function zoneHeight(page, width) {
  return width * page.width / (2.5 * pageHeight(page));
}
export function defaultZone(doc, role, page=doc.pages.length-1) {
  const p = doc.pages[page];
  return {
    role, page, w:0.24, x:role%2 ? 0.63 : 0.13,
    y:(p.height + (0.035 + Math.floor(role / 2) * 0.123) * p.width) / pageHeight(p),
  };
}

export function checkSize({pages,sources}) {
  check(Array.isArray(pages) && pages.length && pages.length <= limits.pages, '请导入 1 至 20 页。');
  check(Array.isArray(sources) && sources.length && sources.length <= limits.pages, '请先导入文件或图片。');
  check([...pages,...sources].reduce((n,v)=>n+(v?.data?.length || 0),0) <= limits.total * 4 / 3,
    '原始文件与固定版合计不得超过 24 MiB，请压缩或分份签署。');
}

export function validateFile(doc={}, partyCount=doc.count) {
  const { type, title, count, sources, pages, zones, accepted } = doc;
  check(['file','photos'].includes(type), '请选择文件或图片发起。');
  check(typeof title === 'string' && title.trim() && title.length <= 80, '请填写不超过 80 字的合同名称。');
  check(Number.isInteger(count) && within(count,2,limits.persons) && partyCount === count, '签署方人数不一致，请重新核对。');
  checkSize(doc);
  check(sources.length === (type === 'file' ? 1 : pages.length), '原文件与固定版页数不一致，请重新导入。');
  const cleanSources = sources.map(source=>{
    checkSource(source, type);
    return { name:source.name, data:source.data };
  });
  const cleanPages = pages.map(({width,height,data})=>{
    check(Number.isInteger(width) && Number.isInteger(height) && within(width,1,2400) && within(height,1,2400) &&
      within(width / height,0.15,6) && matchesJpeg(data,width,height),
      '固定版页面格式异常，请重新导入。');
    return { width,height,data };
  });
  check(Array.isArray(zones) && zones.length <= 100, '签署区最多 100 个。');
  const cleanZones = [];
  for (const {page, role, w, x, y} of zones) {
    check(Number.isInteger(page) && !!pages[page] &&
      Number.isInteger(role) && within(role,0,count-1) &&
      within(w,0.13,0.46) && within(x,0,1-w+1e-8) &&
      within(y,0,1-zoneHeight(pages[page],w)+1e-8), '签署区超出页面或不属于当前签署人。');
    for (const z of cleanZones) {
      if (page !== z.page) continue;
      check(x+w <= z.x || z.x+z.w <= x || y+zoneHeight(pages[page],w) <= z.y ||
        z.y+zoneHeight(pages[page],z.w) <= y, '第 '+(page+1)+' 页签署区重叠，请拖动分开。');
    }
    cleanZones.push({page,role,w,x,y});
  }
  for (let i=0;i<count;i++) check(zones.some(z=>z.role === i), '请为'+personLabel(i)+'添加签署区。');
  check(accepted === true, '请先核对固定版、页序和签署区，阅读并勾选提示。');
  return {type,title:title.trim(),count,sources:cleanSources,pages:cleanPages,zones:cleanZones,accepted};
}
