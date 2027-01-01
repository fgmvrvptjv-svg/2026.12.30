import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import libreOffice from '@matbee/libreoffice-converter/wasm/loader';

// 仅在一次性转换子进程使用。直接提供 WASM，避免再缓存一份约 141 MiB 的副本。
// 只调整内存文件系统的预装字体搜索范围。中文字体由转换器在此后单独注入。
export const wasmLoader = {
  async createModule(config) {
    const bytes = readFileSync(join(libreOffice.wasmDir, 'soffice.wasm'));
    const wasmBinary = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const module = await libreOffice.createModule({ ...config, wasmBinary });
    const fonts = '/instdir/share/fonts/truetype/';
    const fs = module.FS;
    fs.mkdir('/tmp/unused-fonts');
    for (const name of fs.readdir(fonts)) {
      if (/\.(ttf|otf)$/i.test(name) && !/^(DejaVuSans\.ttf|Liberation(Sans|Serif|Mono)-|Carlito-|Caladea-)/.test(name)) {
        fs.rename(fonts + name, '/tmp/unused-fonts/' + name);
      }
    }
    return module;
  }
};
