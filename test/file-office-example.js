import { once } from 'node:events';
import { createConverter } from '@matbee/libreoffice-converter/server';
import { wasmLoader } from '../server/office-loader.js';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

// 在内存构造真实的二进制 Word、OpenXML 文档及含数值的工作表。
await once(process,'message');
process.argv[1]='sample.js';
const converter=await createConverter({wasmLoader});
try {
  const samples={};
  for (const format of ['doc','docx','xlsx']) {
    const inputFormat=format==='xlsx'?'csv':'txt';
    const text='\uFEFFHEQIAN presentation / sample table 004\nDemo row 123\n';
    const out=await converter.convert(Buffer.from(text),{inputFormat,outputFormat:format},'sample.'+inputFormat);
    if (format!=='xlsx') samples[format]=out.data;
    else {
      const archive=unzipSync(out.data);
      const filename='xl/worksheets/sheet1.xml';
      const cells='<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>HEQIAN</t></is></c><c r="D1"><v>12345</v></c></row></sheetData>';
      archive[filename]=strToU8(strFromU8(archive[filename]).replace(/<sheetData(?:\s*\/>|>.*?<\/sheetData>)/s,cells));
      samples.xlsx=zipSync(archive);
    }
  }
  process.send(samples);
} finally {
  await converter.destroy();
}
