import { ApiError, allowFields } from './validation.js';

// 仅供本地演示。生产适配器必须自行向供应商核实与此合同及会话绑定的结果，
// 不能将下列由用户选择的场景作为真实身份凭据。
const mock = {
  mode: 'mock',
  verify({ body }) {
    allowFields(body, ['outcome']);
    switch (body.outcome) {
      case 'pass': return true;
      case 'fail': throw new ApiError(422, 'FACE_FAILED', '模拟核验未通过，请重新核验。');
      case 'cancel': throw new ApiError(422, 'FACE_CANCELLED', '已取消模拟核验，可重新核验。');
      case 'timeout': throw new ApiError(422, 'FACE_TIMEOUT', '模拟核验已超时，请重试。');
      default: throw new ApiError(400, 'INVALID_INPUT', '请选择模拟核验场景。');
    }
  },
};

const off = {
  mode: 'off',
  verify: faceUnavailable,
};

export function faceUnavailable() {
  throw new ApiError(503, 'FACE_UNAVAILABLE', '核验服务未配置，暂时无法签署，请联系甲方。');
}

export function faceProvider(mode) {
  return mode === 'mock' ? mock : off;
}
