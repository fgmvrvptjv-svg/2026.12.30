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
  check(Object.keys(body).every(key => names.includes(key)), '提交内容含有不可修改的字段，请刷新后再试。');
}

function text(value, label, limit) {
  const result = typeof value === 'string' ? value.trim() : '';
  check(result.length > 0 && result.length <= limit, '请填写' + label + '，最多 ' + limit + ' 个字符。');
  return result;
}

function phone(value) {
  const result = text(value, '手机号', 11);
  check(/^1\d{10}$/.test(result), '请填写以 1 开头的 11 位手机号。');
  return result;
}

function date(value) {
  check(typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value),
  '请填写有效的合同起止日期。');
  return value;
}

export function validateDraft(body) {
  allowFields(body, ['title', 'partyA', 'contact', 'phone', 'amount', 'startDate',
    'endDate', 'terms', 'requireFace', 'previousId']);
  const draft = {
    title: text(body.title, '合同名称', 80),
    partyA: text(body.partyA, '甲方名称', 80),
    contact: text(body.contact, '联系人', 40),
    phone: phone(body.phone),
    amount: text(body.amount, '合同金额', 13),
    startDate: date(body.startDate),
    endDate: date(body.endDate),
    terms: text(body.terms, '合同条款', 10000),
    requireFace: body.requireFace,
  };
  check(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(draft.amount) && Number(draft.amount) > 0,
    '金额应为大于 0 的数字，整数部分最多 10 位，最多保留两位小数。');
  check(draft.startDate <= draft.endDate, '合同结束日期不得早于开始日期。');
  check(typeof draft.requireFace === 'boolean', '请选择是否要求人脸核验。');
  if ('previousId' in body) text(body.previousId, '原合同编号', 36);
  return draft;
}

function validateSignature(strokes) {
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

export function validateSubmission(body) {
  allowFields(body, ['partyB', 'phone', 'signature']);
  return {
    partyB: text(body.partyB, '乙方名称', 80),
    phone: phone(body.phone),
    signature: validateSignature(body.signature),
  };
}
