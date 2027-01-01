// 模板数据约定同时供表单、服务端白名单校验及纸面使用。金额始终保留输入字符串。
export const idTypes = ['居民身份证', '护照', '其他证件'];
export const periods = {
  month:['月租金', '每月租金'], quarter:['季度租金', '每季度租金'], year:['年度租金', '每年租金'],
};
export const payments = { month:'按月支付', quarter:'按季度支付', half:'按半年支付', year:'按年支付' };
const feeOptions = ['出租方', '承租方', '双方分担', '不适用'];
export function roles(d) {
  switch (d.type) {
    case 'loan': return d.ownerRole === 'borrower' ? ['借款人','出借人'] : ['出借人','借款人'];
    case 'lease': return ['出租方','承租方'];
    case 'receipt': return ['收款人','付款人'];
    case 'complaint': return ['原告','被告'];
    default: return ['甲方','乙方'];
  }
}

export function validCard(type, value) {
  if (typeof value !== 'string' || !idTypes.includes(type)) return false;
  return type === '居民身份证' ? /^\d{17}[\dXx]$/.test(value) : /^[A-Za-z0-9][A-Za-z0-9-]{2,29}$/.test(value);
}

export function mask(value) {
  if (!value) return '';
  if (value.length < 3) return '*'.repeat(value.length);
  if (value.length <= 7) return '*'.repeat(value.length - 2) + value.slice(-2);
  return value.slice(0,3) + '*'.repeat(value.length - 7) + value.slice(-4);
}

const validAmount = value => typeof value === 'string' && /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value);
export function money(value) {
  if (!value) return '____';
  if (!validAmount(value)) return value;
  const [whole, decimals] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals ? '.' + decimals : '');
}

// 按四位一组处理亿、万、元，逐字符读角、分，避免浮点舍入改变金额。
export function upperMoney(value) {
  if (!validAmount(value)) return '';
  const digits = '零壹贰叁肆伍陆柒捌玖';
  const [whole, cents = ''] = value.split('.');
  let result = '';
  const groups = whole.padStart(12, '0').match(/\d{4}/g);
  for (const [index, group] of groups.entries()) {
    if (group === '0000') continue;
    if (result && (group[0] === '0' || groups[index - 1] === '0000')) result += '零';
    let part = '', gap = false;
    for (const [place, digit] of [...group].entries()) {
      if (digit === '0') {
        if (part) gap = true;
      } else {
        part += (gap ? '零' : '') + digits[digit] + ['仟','佰','拾',''][place];
        gap = false;
      }
    }
    result += part + ['亿','万',''][index];
  }
  result = (result || '零') + '元';
  const [jiao, fen] = cents.padEnd(2,'0');
  if (jiao !== '0') result += digits[jiao] + '角';
  else if (fen !== '0' && whole !== '0') result += '零';
  return result + (fen !== '0' ? digits[fen] + '分' : '整');
}

const text = (key,label,options = {}) => ({ key,label,kind:'text',limit:200,...options });
const para = (key,label,initial = '',options = {}) =>
  text(key,label,{ kind:'paragraph', limit:2000, initial, ...options });
const select = (key,label,choices,initial = '') => text(key,label,{ kind:'select',choices,initial });
const date = (key,label) => text(key,label,{ kind:'date' });
const amount = label => text('amount',label,{ kind:'money' });
const title = (initial = '') => text('title','合同名称',{ initial,limit:80 });
const terms = (label,initial = '',options = {}) => para('terms',label,initial,{ limit:10000,...options });
const unknown = { optional:true, placeholder:'不详可留空' };
const certificate = (key,label) => text(key,label,{ ...unknown, kind:'card' });
const phone = (key,label) => text(key,label,{ ...unknown, kind:'phone' });
const fee = (key,label) => select(key,label,feeOptions);
const fees = [fee('waterFee','水费'),fee('electricityFee','电费'),fee('gasFee','燃气费'),fee('propertyFee','物业费')];
export const loanRole = select('ownerRole','我的身份',{ lender:'出借人',borrower:'借款人' },'lender');
const leaseTitles = ['房屋基本情况','租赁期限','租金','押金','其他费用及承担人','交付与返还',
  '装修装饰','设施使用维护','续租及转租约定','双方其他权利义务','变更、解除与终止','违约责任',
  '通知与送达','法律适用与争议解决','其他与补充约定'];
const numbers = ['一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五'];
const articleTitle = index => '第' + numbers[index] + '条　' + leaseTitles[index];

// 每一条的可变约定和具体数值单独保存。调整金额或日期无需替换用户修改过的文字。
const leaseGroups = [
  [text('address','房屋地址'), text('area','建筑面积（㎡）',{ kind:'area' }),
    text('facilities','附属设施'), text('decoration','装修现状'), text('purpose','租赁用途')],
  [date('startDate','起租日期'), date('endDate','租期结束日期')],
  [select('period','租金计价单位',Object.keys(periods),'month'), amount('每期租金'),
    select('paymentPeriod','实际付款周期',payments,'month'), text('paymentMethod','付款方式'), text('paymentTime','付款时间')],
  [text('deposit','押金（元）',{ kind:'money' }), text('depositPay','押金支付约定'), text('depositReturn','押金退还约定')],
  [...fees, para('extraFees','分担比例或其他费用','',{ optional:true })],
  [date('deliveryDate','交房日期'), date('returnDate','退房日期'),
    para('handover','交接约定','双方据实核对房屋状况、物品清单与表计读数，结清各自应付费用并签收钥匙。')],
  [para('renovation','装修条件及恢复要求')],
  [para('maintenance','使用与维修','承租方妥善使用并及时报修。双方根据损坏原因确认维修安排和费用承担。')],
  [para('renewal','续租安排','有意续租的，双方在期满前协商并另行书面确认。'), para('sublet','转租约定')],
  [para('rights','双方权利义务','出租方应保障约定期间内房屋的正常使用。承租方应遵守物业管理要求，避免影响相邻住户。')],
  [para('termination','变更及退出方式','变更或提前解除时，双方书面确认生效时间、交接安排及结算方式。租期届满未续租的，办理返还手续。')],
  [para('breach','违约情形与违约金')],
  [para('notice','通知及信息变更','双方通过本合同所列联系方式互相通知，联系方式变更时及时告知对方。')],
  [para('dispute','适用法律与争议约定','双方约定适用中华人民共和国法律。发生争议先协商，协商不成向有管辖权的人民法院起诉。')],
  [terms('补充约定与自拟条款','未尽事项由双方另行书面确认。附件随本版合同一并核对。')],
];

export const groups = {
  lease:[
    ['', [title()]],
    ...leaseGroups.map((items,index) => [articleTitle(index),items]),
  ],
  loan:[
    ['', [loanRole,title('个人借条')]],
    ['借款安排', [text('purpose','借款用途'), amount('借款本金（元）'),
      text('rate','年利率（%）',{ kind:'rate', placeholder:'无息请填 0' }), date('startDate','出借日'), date('endDate','到期日'),
      text('paymentMethod','支付方式'), para('repayment','还款方式')]],
    ['约定', [para('dispute','争议解决约定'),terms('补充约定','',{ optional:true })]],
  ],
  receipt:[
    ['付款人资料', [text('payerName','付款人姓名',{ limit:40 }),
      select('payerIdType','付款人证件类型',idTypes,idTypes[0]), certificate('payerIdCard','付款人证件号'),
      phone('payerPhone','付款人手机号')]],
    ['收款信息', [title('个人收据'), terms('收款事由'), date('receiptDate','收款日期'), amount('收款金额（元）')]],
  ],
  complaint:[
    ['原告 · 自然人', [text('name','姓名',{ ...unknown,limit:40 }),phone('phone','手机号'),certificate('idCard','身份证号'),
      text('plaintiffAddress','住所及联系地址',unknown)]],
    ['被告 · 自然人', [text('defendantName','姓名',{ ...unknown,limit:40 }),phone('defendantPhone','手机号'),
      certificate('defendantIdCard','身份证号'),text('defendantAddress','住所及联系地址',unknown)]],
    ['诉讼请求', [text('requests','诉讼请求',{ kind:'list' })]],
    ['事实与理由', [terms('事实经过及理由','',{ optional:true })]],
    ['证据和来源', [text('evidence','证据',{ kind:'list' })]],
    ['受诉法院及落款', [text('court','受诉法院',unknown),{ ...date('fileDate','具状日期'),optional:true },
      title('民事起诉状')]],
  ],
  general:[
    ['', [title(), text('subject','合同事项'), amount('合同金额（元）'),date('startDate','开始日期'),date('endDate','结束日期')]],
    ['权利义务', [para('dutyA','甲方权利与义务','甲方说明需求，按约定验收成果并支付费用。'),
      para('dutyB','乙方权利与义务','乙方依约提交成果，双方共同确认变更与交接。'),
      terms('合同正文','一、履行事项\n双方书面确认具体交付内容。\n\n二、交付与验收\n双方约定交付计划和验收标准。\n\n三、费用结算\n双方确认付款时间、方式和结算凭据。')]],
  ],
  custom:[['', [title(), terms('合同正文','',{ placeholder:'输入或粘贴完整合同条款' })]]],
};

export function blank(type = 'general') {
  const data = { type,notes:'',images:[] };
  for (const [,items] of groups[type]) {
    for (const {key,initial} of items) data[key] = initial ?? '';
  }
  if (type === 'complaint') {
    data.requests = [''];
    data.evidence = [{ item:'', source:'' }];
  }
  return data;
}

export function example(d) {
  const dates = { startDate:'2027-01-01',endDate:'2027-12-31' };
  switch (d.type) {
    case 'lease': return {
      ...dates,title:'房屋租赁合同', address:'示例市晴川路 8 号 301 室（虚构）',
      area:'80',facilities:'空调、冰箱及餐桌各一',decoration:'简装',purpose:'居住',
      amount:{ month:'3500', quarter:'10200', year:'39000' }[d.period],deposit:'3500',
      paymentMethod:'转账',paymentTime:'每次付款周期开始前五日',
      depositPay:'交房前转账支付',depositReturn:'退房结清费用后五日内退回余额',
      waterFee:'承租方',electricityFee:'承租方',gasFee:'承租方',propertyFee:'出租方',
      deliveryDate:'2027-01-01',returnDate:'2027-12-31',
      renovation:'装修方案须事先由双方书面确认，退房时按确认的方案恢复。',
      sublet:'转租前先取得出租方书面同意。',
      breach:'逾期付款时先书面提醒，违约金及赔偿按双方另行确认的约定处理。',
    };
    case 'general': return { ...dates,title:'品牌插画设计服务合同',subject:'创作一套虚构主题插画',amount:'6800' };
    case 'loan': return { ...dates,purpose:'购置演示设备',amount:'10000.35',rate:'0',paymentMethod:'转账',
      repayment:'到期一次性归还本息',dispute:'协商解决，未能协商一致时向有管辖权的人民法院起诉。' };
    case 'receipt': return { payerName:'示例小禾',receiptDate:'2027-01-01',amount:'10000.35',terms:'虚构展览场地使用费' };
    case 'complaint': return { name:'示例原告', requests:['请列明申请法院判决的事项及金额（待核对）'] };
    case 'custom': return { title:'虚构图书交换协议',terms:'双方约定在示例书屋交换书籍，交接时共同确认品相和数量。' };
  }
}

export function leaseArticles(d) {
  const f = value => value || '____';
  const lines = [
    ['地址为' + f(d.address) + '，建筑面积 ' + f(d.area) + ' 平方米，用途为' + f(d.purpose) + '。',
      '附属设施为' + f(d.facilities) + '。装修现状为' + f(d.decoration) + '。房屋照片见文末附件（如有）。'],
    ['租期自 ' + f(d.startDate) + ' 至 ' + f(d.endDate) + '。'],
    [periods[d.period][1] + '为人民币 ' + money(d.amount) + ' 元。',
      '租金' + payments[d.paymentPeriod] + '，付款方式为' + f(d.paymentMethod) + '。付款时间为' + f(d.paymentTime) + '。'],
    ['押金为人民币 ' + money(d.deposit) + ' 元。', '支付约定　' + f(d.depositPay), '退还约定　' + f(d.depositReturn)],
    [fees.map(({ key,label }) => {
      const value = f(d[key]);
      return label + (value === '不适用' || value === '双方分担' ? ' ' + value : '由' + value + '承担');
    }).join('，') + '。',d.extraFees],
    ['交房日期为 ' + f(d.deliveryDate) + '，退房日期为 ' + f(d.returnDate) + '。',d.handover],
    [d.renovation], [d.maintenance], ['续租　' + f(d.renewal),'转租　' + f(d.sublet)],
    [d.rights], [d.termination], [d.breach], [d.notice], [d.dispute], [d.terms],
  ];
  return lines.map((parts,i) => ({ heading:articleTitle(i), parts:parts.filter(Boolean) }));
}

export const listLimit = 40;
const problem = (field,message) => ({ field,message });
const isText = (value,limit) => typeof value === 'string' && value.length <= limit;
function listProblem(key,list) {
  if (!Array.isArray(list) || list.length > listLimit) return problem(key,'每组最多 ' + listLimit + ' 项。');
  for (const [i,entry] of list.entries()) {
    const field = key + '-' + i;
    if (key === 'requests') {
      if (!isText(entry,2000)) return problem(field,'单项请求最多 2000 字。');
    } else {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 2 ||
          !isText(entry.item,2000)) return problem(field + '-item','每条证据最多 2000 字。');
      if (!isText(entry.source,500)) return problem(field + '-source','每条证据来源最多 500 字。');
    }
  }
  return null;
}

function fieldProblem(d,{ key,kind,label,choices,limit,optional }) {
  const value = d[key];
  if (kind === 'list') return listProblem(key,value);
  const fail = message => problem(key,message);
  if (typeof value !== 'string' || (!optional && !value.trim())) return fail('请填写' + label + '。');
  if (value.length > limit) return fail(label + '最多 ' + limit + ' 个字符，已保留原文，请修改。');
  if (optional && !value) return null;
  switch (kind) {
    case 'select':
      if (!(Array.isArray(choices) ? choices.includes(value) : Object.hasOwn(choices,value)))
        return fail('请选择有效的' + label + '。');
      break;
    case 'date':
      if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value))
          || !new Date(value).toISOString().startsWith(value)) return fail('请输入有效的' + label + '。');
      break;
    case 'money': {
      const allowZero = key === 'deposit';
      if (!validAmount(value) || (!allowZero && Number(value) === 0))
        return fail('金额' + (allowZero ? '不能为负' : '应大于零') + '，整数最多 10 位，小数最多 2 位。');
      break;
    }
    case 'rate':
      if (!/^(0|[1-9]\d{0,5})(\.\d{1,4})?$/.test(value)) return fail('年利率应为非负数，整数最多 6 位，小数最多 4 位。');
      break;
    case 'area':
      if (!validAmount(value) || Number(value) === 0) return fail('建筑面积应大于零，整数最多 10 位，小数最多 2 位。');
      break;
    case 'phone':
      if (!/^1\d{10}$/.test(value)) return fail('请填写以 1 开头的 11 位手机号。');
      break;
    case 'card': {
      const type = key === 'payerIdCard' ? d.payerIdType : idTypes[0];
      if (!validCard(type,value)) return fail(type === idTypes[0] ? '请输入 18 位身份证号，末位可为 X 或 x。' :
        '请填写 3 至 30 位证件号，可用字母、数字及中间的连字符。');
      break;
    }
  }
  return null;
}

// 所有模板均使用显式白名单。图片内容由服务端图片模块逐张核对。
export function validateTemplate(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d) || typeof d.type !== 'string' || !Object.hasOwn(groups,d.type))
    return problem('type','请选择文书模板。');
  const schema = blank(d.type);
  if (Object.keys(d).some(key => !Object.hasOwn(schema,key))) return problem('type','文书含有不属于本模板的字段。');
  for (const [,items] of groups[d.type]) {
    for (const item of items) {
      const error = fieldProblem(d,item);
      if (error) return error;
    }
  }
  if (d.endDate && d.endDate < d.startDate) return problem('endDate','结束日期不得早于开始日期。');
  if (d.type === 'lease' && d.returnDate < d.deliveryDate) return problem('returnDate','退房日期不得早于交房日期。');
  if (!isText(d.notes,2000)) return problem('notes','合同备注最多 2000 个字符，已保留原文，请修改。');
  if (!Array.isArray(d.images)) return problem('images','请检查图片附件。');
  return null;
}
