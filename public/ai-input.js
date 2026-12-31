// 页面描述、服务端描述和候选文本共用。只在校验副本中区分日期，不改变用户原文。
export function validDate(value) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

const range = /(?<!\d)(\d{4}([.-])\d{2}\2\d{2})\s*(?:-|至)\s*(\d{4}([.-])\d{2}\4\d{2})(?!\d)/g;
const rentAfterDate = /^\s+\d{1,10}(?:\.\d{1,2})?\s*元/;

export function sensitive(text) {
  const normalized = text.normalize('NFKC');
  const separated = normalized.replace(range, (match, from, _separator, to, _endSeparator, offset) => {
    const valid = validDate(from.replaceAll('.', '-')) && validDate(to.replaceAll('.', '-'));
    if (!valid) return from + to;
    // 仅为有效租期后以空白分隔的元金额保留边界，金额本身仍完整参与长数字检查。
    const rent = rentAfterDate.test(normalized.slice(offset + match.length));
    return from + '至' + to + (rent ? '，' : '');
  });
  const compact = separated.replace(/[\s().-]/g, '');
  return /\d{11}|身份证|证件号|手机号|联系电话|人脸|签名|data:|base64|https?:|[<>]/i.test(compact);
}
