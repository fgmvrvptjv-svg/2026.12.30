import { createHash } from 'node:crypto';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function check(condition, message) {
  if (!condition) throw new ApiError(400, 'INVALID_INPUT', message);
}

export function allowFields(body, names) {
  check(body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every(key => names.includes(key)),
    '提交内容缺失或含有不可修改的字段，请刷新后再试。');
}

function text(value, label, limit, optional = false) {
  check(typeof value === 'string' && (optional || value.trim()), '请填写' + label + '。');
  check(value.length <= limit, label + '最多 ' + limit + ' 个字符，请修改后再试。');
  return value;
}

export function validateIdentity(identity) {
  allowFields(identity, ['name', 'phone', 'idCard']);
  const name = text(identity.name, '姓名', 40);
  const phone = text(identity.phone, '手机号', 11);
  const idCard = text(identity.idCard, '身份证号', 18).toUpperCase();
  check(/^1\d{10}$/.test(phone), '请填写以 1 开头的 11 位手机号。');
  check(/^\d{17}[\dX]$/.test(idCard), '请填写 18 位身份证号，末位可为 X。');
  // 用全部字段判断资料是否变化。合同和草稿只留脱敏显示值，摘要仅供内部比较。
  const fingerprint = createHash('sha256').update(JSON.stringify([name, phone, idCard])).digest('hex');
  return {
    fingerprint,
    identity: { name, phone: phone.slice(0, 3) + '****' + phone.slice(-4),
      idCard: idCard.slice(0, 3) + '***********' + idCard.slice(-4) },
  };
}

function date(value, label) {
  check(value, '请填写' + label + '。');
  check(typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value),
  '请填写有效的' + label + '。');
  return value;
}

export function validMoney(value, zeroAllowed = false) {
  return typeof value === 'string' && /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value)
    && (zeroAllowed || Number(value) > 0);
}

function money(value, label, zeroAllowed = false) {
  text(value, label, 13);
  check(validMoney(value, zeroAllowed),
    label + (zeroAllowed ? '不能为负' : '应大于零') + '，整数部分最多 10 位，最多保留两位小数。');
  return value;
}

export function validateDraft(body) {
  allowFields(body, ['draftId', 'identity', 'requireFace', 'previousId', 'identityVersion']);
  if (body.identityVersion !== undefined) {
    check(Number.isSafeInteger(body.identityVersion) && body.identityVersion > 0, '甲方资料版本无效，请重新核对。');
  }
  check(typeof body.draftId === 'string' && /^[\w-]{8,80}$/.test(body.draftId), '请重新建立草稿。');
  check(typeof body.requireFace === 'boolean', '请选择是否要求双方人脸核验。');
  if (body.previousId != null) text(body.previousId, '原合同编号', 80);
  return validateIdentity(body.identity);
}

export function validateContent(body) {
  const lease = body?.type === 'lease';
  const fields = ['type', 'title', 'amount', 'startDate', 'endDate', 'terms', 'notes', 'images'];
  if (lease) fields.push('address', 'period', 'deposit');
  allowFields(body, fields);
  check(lease || body.type === 'general', '请选择合同模板。');
  const content = {
    type: body.type,
    title: text(body.title, '合同名称', 80),
    amount: money(body.amount, lease ? '每期租金' : '合同金额'),
    startDate: date(body.startDate, '开始日期'),
    endDate: date(body.endDate, '结束日期'),
    terms: text(body.terms, '合同条款', 10000),
    notes: text(body.notes, '合同备注', 2000, true),
    images: body.images,
  };
  check(content.startDate <= content.endDate, '合同结束日期不得早于开始日期。');
  if (lease) {
    check(['month', 'quarter', 'year'].includes(body.period), '请选择月租金、季度租金或年度租金。');
    content.period = body.period;
    content.address = text(body.address, '房屋地址', 200);
    content.deposit = money(body.deposit, '押金', true);
  }
  return content;
}

export function validateSignature(strokes) {
  check(Array.isArray(strokes) && strokes.length > 0, '请先在签名区手写签名。');
  const tooLong = '笔迹过多，请清除后重新签名。';
  check(strokes.length <= 128, tooLong);
  let points = 0;
  let hasStroke = false;
  for (const stroke of strokes) {
    check(Array.isArray(stroke) && stroke.length > 0, '签名笔迹不完整，请重新签名。');
    points += stroke.length;
    check(points <= 8000, tooLong);
    for (const point of stroke) {
      check(Array.isArray(point) && point.length === 2 &&
        point.every(n => Number.isFinite(n) && n >= 0 && n <= 1), '签名坐标无效，请重新签名。');
      if (Math.hypot(point[0] - stroke[0][0], point[1] - stroke[0][1]) >= 0.02) hasStroke = true;
    }
  }
  check(hasStroke, '签名笔迹太短，请重新签名。');
  return strokes;
}
