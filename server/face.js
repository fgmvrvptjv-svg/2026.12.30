import { ApiError } from './validation.js';

// 仅供本地演示。真实适配器必须验证服务商已确认的角色、会话、资料版本及合同绑定，
// 不得使用用户选择的场景作为真实身份凭据。
const mock = {
  mode: 'mock',
  verify({ outcome }) {
    switch (outcome) {
      case 'pass': return true;
      case 'fail': throw new ApiError(422, 'FACE_FAILED', '模拟核验未通过，请重新核验。');
      case 'cancel': throw new ApiError(422, 'FACE_CANCELLED', '已取消模拟核验，可重新核验。');
      case 'timeout': throw new ApiError(422, 'FACE_TIMEOUT', '模拟核验已超时，请重试。');
      case 'expired': throw new ApiError(422, 'FACE_EXPIRED', '模拟核验已过期，请重新核验。');
      case 'off': return faceUnavailable();
      default: throw new ApiError(400, 'INVALID_INPUT', '请选择模拟核验场景。');
    }
  },
};

const off = {
  mode: 'off',
  verify: faceUnavailable,
};

export function faceUnavailable() {
  throw new ApiError(503, 'FACE_UNAVAILABLE', '核验服务未配置，暂时无法签署，配置后请重试。');
}

export function faceProvider(mode) {
  return mode === 'mock' ? mock : off;
}
