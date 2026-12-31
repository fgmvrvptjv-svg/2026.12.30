// 页面描述、服务端描述和候选文本共用。只在校验副本中区分日期，不改变用户原文。
export function validDate(value) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

const range = /(?<!\d)(\d{4}([.-])\d{2}\2\d{2})\s*(?:-|至)\s*(\d{4}([.-])\d{2}\4\d{2})(?!\d)/g;

export function sensitive(text) {
  const normalized = text.normalize('NFKC');
  // 仅在两个有效日历日期间保留分界。两端的数字仍参与长串检查。
  const separated = normalized.replace(range, (_, from, _separator, to) => {
    const valid = validDate(from.replaceAll('.', '-')) && validDate(to.replaceAll('.', '-'));
    return from + (valid ? '至' : '') + to;
  });
  const compact = separated.replace(/[\s().-]/g, '');
  return /\d{11}|身份证|证件号|手机号|联系电话|人脸|签名|data:|base64|https?:|[<>]/i.test(compact);
}
