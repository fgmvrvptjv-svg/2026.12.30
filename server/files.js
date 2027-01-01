import { fileTask } from './file-task.js';
import { checkSource, limits } from '../public/file-schema.js';
import { ApiError } from './validation.js';

let pending = 0;
function invalid(message) {
  return new ApiError(422,'FILE_CONVERSION',message);
}

export async function convertFile(body) {
  let ext;
  try {
    ext = checkSource(body);
  } catch (error) {
    throw invalid(error.message);
  }
  const bytes = Buffer.from(body.data.slice(body.data.indexOf(',')+1),'base64');
  if (!bytes.length || bytes.length > limits.source) throw invalid('文件为空或超过 8 MiB，请重新选择。');
  if (pending >= 2) throw invalid('本地正在转换其他文件，请稍后重试。');
  pending++;
  try {
    const result=await fileTask(new URL('./file-render.js',import.meta.url),{bytes,ext});
    if(result.error)throw invalid(result.error);
    return result;
  } catch(error) {
    if(error instanceof ApiError)throw error;
    if(error.message==='TIMEOUT')throw invalid('转换超过 60 秒，请压缩文档或先导出为 PDF。');
    throw invalid(['doc','docx','xlsx'].includes(ext)
      ? '本地 Office 转换失败。请检查文件类型、密码或嵌入对象，确认已安装依赖，或另存为 PDF 导入。'
      : '无法读取文件。请检查图片或 PDF 是否完整、加密或已损坏，重新导出后再选。');
  } finally {
    pending--;
  }
}
