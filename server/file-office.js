import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createConverter } from '@matbee/libreoffice-converter/server';
import { wasmLoader } from './office-loader.js';

// 仅在独立转换进程内使用。Emscripten 的可执行名环境项只支持 ASCII，
// 中文项目路径会导致它初始化失败。输入、输出只在 WASM 虚拟文件系统内。
export async function officeConvert(input,inputFormat,outputFormat='pdf') {
  process.argv[1] = 'heqian-office.js';
  const fallback = process.platform === 'win32'
    ? join(process.env.SystemRoot || 'C:\\Windows','Fonts','simhei.ttf')
    : '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
  const font = process.env.HEQIAN_FONT || fallback;
  const data = await readFile(font).catch(()=>null);
  const fonts = data ? [{filename:basename(font),data}] : [];
  const converter = await createConverter({wasmLoader,fonts});
  try {
    const result = await converter.convert(input,{inputFormat,outputFormat},'source.'+inputFormat);
    return result.data;
  } finally {
    await converter.destroy();
  }
}
