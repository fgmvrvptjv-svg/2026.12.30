import qrcode from 'qrcode-generator';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { ApiError, validMoney } from './validation.js';
import { sensitive, validDate } from '../public/ai-input.js';

const imageSize = 1024 * 1024;
const imagePixels = 8_000_000;

function imageError(message) {
  throw new ApiError(400, 'INVALID_IMAGE', message);
}

// 上传预检、保存预览及归档使用相同格式。只接受能解码的规范 PNG/JPEG 数据。
export function validateImages(images) {
  if (!Array.isArray(images) || images.length > 4) imageError('最多上传 4 张图片。');
  for (const url of images) {
    const prefix = typeof url === 'string' && /^data:image\/(png|jpeg);base64,/.exec(url);
    if (!prefix) imageError('仅支持 PNG 或 JPEG 图片。');
    const content = url.slice(prefix[0].length);
    if (content.length > Math.ceil(imageSize / 3) * 4) imageError('单张图片不能超过 1 MiB。');
    const bytes = Buffer.from(content, 'base64');
    if (bytes.length > imageSize) imageError('单张图片不能超过 1 MiB。');
    if (!bytes.length || bytes.toString('base64') !== content) imageError('图片内容不完整，请重新上传。');
    try {
      if (prefix[1] === 'png') {
        if (bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > imagePixels) {
          imageError('单张图片不能超过 800 万像素。');
        }
        const { width, height } = PNG.sync.read(bytes);
        if (!width || !height) imageError('图片尺寸无效。');
      } else {
        const { width, height } = jpeg.decode(bytes, {
          maxResolutionInMP: imagePixels / 1e6,
          maxMemoryUsageInMB: 160,
          tolerantDecoding: false,
        });
        if (!width || !height) imageError('图片尺寸无效。');
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      imageError('无法读取图片，请使用不超过 800 万像素的有效 PNG 或 JPEG 图片。');
    }
  }
  return images;
}

// 仅接收服务端已确认属于甲方的邀请。矩阵与 PNG 均在本机内存生成。
export async function qrDataURL(url) {
  if (typeof url !== 'string' || url.length > 256 ||
      !/^https?:\/\/[a-z0-9.:-]+\/(?:sign#|#join\/)[\w-]{43}$/i.test(url)) {
    throw new ApiError(400, 'INVALID_LINK', '请使用有效的乙方专用邀请。');
  }
  const code = qrcode(0, 'M');
  code.addData(url, 'Byte');
  code.make();
  const modules = code.getModuleCount();
  const scale = 8;
  const side = (modules + 8) * scale;
  const png = new PNG({ width: side, height: side });
  png.data.fill(255);
  for (let row = 0; row < modules; row++) {
    for (let col = 0; col < modules; col++) {
      if (!code.isDark(row, col)) continue;
      for (let dy = 0; dy < scale; dy++) {
        let pixel = ((row + 4) * scale + dy) * side + (col + 4) * scale;
        for (let dx = 0; dx < scale; dx++, pixel++) png.data.writeUInt32BE(0x000000ff, pixel * 4);
      }
    }
  }
  return 'data:image/png;base64,' + PNG.sync.write(png).toString('base64');
}

const fields = { title: 80, amount: 13, startDate: 10, endDate: 10, terms: 10000, notes: 2000 };

function validField(key, text) {
  if (!Object.hasOwn(fields, key) || typeof text !== 'string' ||
      !text.trim() || text.length > fields[key]) return false;
  if (key === 'amount') return validMoney(text);
  if (key.endsWith('Date')) return validDate(text);
  return !sensitive(text);
}

function validateSuggestions(value) {
  const valid = value?.fields && !Array.isArray(value.fields) && typeof value.fields === 'object'
    && Object.entries(value.fields).every(([key, text]) => validField(key, text))
    && Array.isArray(value.missing) && value.missing.every(key => typeof key === 'string'
      && Object.hasOwn(fields, key) && !Object.hasOwn(value.fields, key));
  if (!valid) throw new ApiError(502, 'AI_RESULT', '候选内容不可用，请手动填写。');
  return { fields: value.fields, missing: value.missing };
}

async function stub({ description }) {
  // 本地测试替身仅用于联调候选流程，不进行语义识别。
  return {
    fields: {
      title: '服务合作协议（虚构示例）',
      terms: '一、约定内容\n' + description + '\n\n二、验收方式\n双方确认交付内容后验收。',
      notes: '本地测试候选，请逐项核对。',
    },
    missing: ['amount', 'startDate', 'endDate'],
  };
}

export async function aiSuggest(body, mode = 'off', timeoutMs = 8000) {
  if (!body || Object.keys(body).length !== 1 || typeof body.description !== 'string'
      || !body.description.trim() || body.description.length > 1000 || sensitive(body.description)) {
    throw new ApiError(400, 'AI_INPUT', '仅限 1 至 1000 字的普通描述，请勿输入证件、电话、签名、人脸或图片。');
  }
  // 测试可以注入函数。配置仅识别显式的 stub，其他值全部关闭。
  const provider = typeof mode === 'function' ? mode : mode === 'stub' ? stub : null;
  if (!provider) throw new ApiError(503, 'AI_OFF', 'AI 服务待接入，请继续手动填写。');

  const controller = new AbortController();
  const expires = performance.now() + timeoutMs;
  const timeout = new ApiError(504, 'AI_TIMEOUT', '生成超时，请重试或手动填写。');
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        // 中止监听器可同步拒绝或返回备用候选，须先确定本次超时结果。
        reject(timeout);
        controller.abort();
      }, timeoutMs);
    });
    const candidate = await Promise.race([provider({ description: body.description }, controller.signal), deadline]);
    if (performance.now() >= expires) throw timeout;
    return validateSuggestions(candidate);
  } catch (err) {
    // 提供方占用事件循环时，定时器可能比实际截止点更晚执行。
    if (err === timeout || controller.signal.aborted || performance.now() >= expires) {
      controller.abort();
      throw timeout;
    }
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, 'AI_FAILED', '生成失败，请重试或手动填写。');
  } finally {
    clearTimeout(timer);
  }
}
