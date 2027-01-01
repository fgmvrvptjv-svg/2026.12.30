import { createHash } from 'node:crypto';
import { idTypes, leaseArticles, mask, validCard, validateTemplate } from '../public/templates.js';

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

export function validateIdentity(identity, receipt = false) {
  allowFields(identity, receipt ? ['name', 'phone', 'idCard', 'idType'] : ['name', 'phone', 'idCard']);
  const name = text(identity.name, '姓名', 40);
  const phone = text(identity.phone, '手机号', 11);
  const idType = receipt ? identity.idType : '居民身份证';
  check(idTypes.includes(idType), '请选择有效的证件类型。');
  const raw = text(identity.idCard, '证件号', 30);
  check(/^1\d{10}$/.test(phone), '请填写以 1 开头的 11 位手机号。');
  check(validCard(idType, raw), idType === '居民身份证'
    ? '请填写 18 位身份证号，末位可为 X。' : '请核对证件类型和证件号。');
  const idCard = raw.toUpperCase();
  // 用全部字段判断资料是否变化。合同和草稿只留脱敏显示值，摘要仅供内部比较。
  const fields = [name, phone, idCard];
  if (receipt) fields.push(idType);
  const fingerprint = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  return {
    fingerprint,
    identity: { name, phone: mask(phone), idCard: mask(idCard), ...(receipt && { idType }) },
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

function checkDraftId(id) {
  check(typeof id === 'string' && /^[\w-]{8,80}$/.test(id), '请重新建立草稿。');
}

export function validateDraft(body) {
  allowFields(body, ['draftId', 'identity', 'requireFace', 'previousId', 'identityVersion', 'type', 'ownerRole']);
  if (body.type !== undefined || body.identityVersion !== undefined) {
    check(Number.isSafeInteger(body.identityVersion) && body.identityVersion > 0, '甲方资料版本无效，请重新核对。');
  }
  checkDraftId(body.draftId);
  check(typeof body.requireFace === 'boolean', '请选择是否要求双方人脸核验。');
  if (body.previousId != null) text(body.previousId, '原合同编号', 80);
  check(body.type === undefined || ['general', 'lease', 'loan', 'receipt', 'custom'].includes(body.type),
    '请选择可签署的模板。起诉状仅可保存为草稿。');
  if (body.type === 'loan') {
    check(['lender', 'borrower'].includes(body.ownerRole), '请选择发起人的借贷角色。');
  } else check(body.ownerRole === undefined, '当前模板不适用借贷角色。');
  const receipt = body.type === 'receipt';
  check(!receipt || !body.requireFace, '收据由收款人开具，不启用双方核验。');
  return validateIdentity(body.identity, receipt);
}

function checkTemplate(body, type) {
  check(body?.type === type, '模板已变化，请重新选择模板并核对内容。');
  const error = validateTemplate(body);
  if (error) throw new ApiError(400, 'INVALID_INPUT', error.message);
}

export function validateComplaint(body) {
  allowFields(body, ['draftId', 'revision', 'content']);
  checkDraftId(body.draftId);
  check(Number.isSafeInteger(body.revision) && body.revision >= 0, '请核对文书草稿保存版本。');
  checkTemplate(body.content, 'complaint');
}

// 类型、借贷方向来自建立草稿时的服务端记录，不接受预览时重选角色。
export function validateContent(body, type, ownerRole) {
  if (!type) return legacyContent(body);
  checkTemplate(body, type);
  if (type === 'loan') check(body.ownerRole === ownerRole, '借贷角色已变化，请另建借条。');
  if (type === 'lease') return { ...body, articles: leaseArticles(body) };
  if (type === 'receipt') {
    return { ...body, payerPhone: mask(body.payerPhone), payerIdCard: mask(body.payerIdCard.toUpperCase()) };
  }
  return body;
}

// 旧客户端未提交模板，仍仅允许原来的通用与租赁字段，不能借此生成单方文书。
function legacyContent(body) {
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
