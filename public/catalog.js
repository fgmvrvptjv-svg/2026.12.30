// 第一版个人模板。身份由流程层按业务角色映射，不能从合同字段推断发起人或签署次序。
import { groups, example, periods, payments, leaseArticles, upperMoney, money } from './templates.js';

const text = (key, label, sample, options) => ({ key, label, kind:'text', limit:200, sample, ...options });
const paragraph = (key, label, sample, options) => text(key,label,sample,{ kind:'paragraph', limit:2000, ...options });
const choose = (key, label, choices, sample, initial = '') => text(key,label,sample,{ kind:'select', choices, initial });
const toggle = (key, label, sample = '是', initial = '否') => text(key,label,sample,{ kind:'switch', initial });
const date = (key,label,sample) => text(key,label,sample,{ kind:'date' });
const cash = (label,sample) => text('amount',label,sample,{ kind:'money', unit:'元' });
const rate = (key,label,sample) => text(key,label,sample,{ kind:'rate', unit:'%', placeholder:'无息填 0' });
const terms = (initial = '', label = '其他约定') =>
  paragraph('terms',label,initial,{ limit:10000, initial, optional:!initial });
const group = (title, fields, step = 0) => ({ title, fields, step });
const dates = (start = '开始日期', end = '结束日期') =>
  [date('startDate',start,'2027-01-01'), date('endDate',end,'2027-12-31')];
const entryList = label => text('entries',label,[
  { date:'2027-01-05', item:'虚构展览展架', amount:'125.50' },
  { date:'2027-01-16', item:'材料费', amount:'70.75' },
],{ kind:'entries', initial:[] });
const spec = (type,name,scene,roles,summary,sections,steps = ['填写信息']) =>
  ({ type,name,scene,roles,summary,sections,steps });
const funds = '资金往来', housing = '房屋租赁', work = '工作服务', daily = '生活消费', extra = '合签扩展';
const trade = ['买方','卖方'];
const hiring = ['委托方','服务方'];
const renting = ['出租方','承租方'];
const reconciliation = ['出账方','对账方'];

// 沿用全部 15 条可修改原文，按本轮的三步表单重新分组。
const leaseSample = example({ type:'lease', period:'month' });
const lease = groups.lease.map(([,fields]) => fields.map(field => ({
  ...field, sample:leaseSample[field.key] ?? field.initial ?? '',
})));
const [address,area,facilities,,purpose] = lease[1];
const paidBy = ['房东','租客','双方分担','不适用'];
const leaseSections = [
  group('房屋信息',[
    { ...address, sample:'虚构市青禾路 8 号', placeholder:'填写小区或街道' },
    text('room','详细地址','3 号楼 301 室',{ placeholder:'填写具体门牌号' }),
    { ...area, label:'建筑面积', unit:'平方米' },
    choose('decoration','装修风格',['毛坯','简装','精装','其他'],'简装','简装'), purpose,
  ]),
  group('设施清单',[toggle('furnished','包含家具家私'),{ ...facilities, label:'家具清单', when:'furnished' }]),
  group('租期与交接',[...lease[2],...lease[6].slice(0,2)],1),
  group('租金与支付',[
    choose('period','租金计价单位',Object.fromEntries(Object.entries(periods).map(([k,v]) => [k,v[0]])),'month','month'),
    cash('每期租金','3500'), lease[3][3], choose('paymentPeriod','实际付款周期',payments,'month','month'), lease[3][4],
  ],1),
  group('押金与退还',[{ ...lease[4][0], label:'押金', unit:'元' }, ...lease[4].slice(1)],1),
  group('房东和租客承担费用',[
    ...lease[5].slice(0,4).map(({key,label}) => choose(key,label,paidBy,key === 'propertyFee' ? '房东' : '租客')), lease[5][4],
  ],1),
  group('装修与归属',[
    toggle('renovationAllowed','租赁期间允许装修'),
    { ...choose('ownership','装修归属',['租客拆除并恢复原状','无偿归房东所有','按双方约定处理'],'租客拆除并恢复原状'), when:'renovationAllowed' },
    { ...lease[7][0], optional:true, sample:'' },
  ],2),
  group('承诺与约定',[
    choose('allowSublet','支持转租',['允许','不允许','须事先取得房东同意'],'须事先取得房东同意'),
    text('renewNotice','续租告知','期满前 30 日'),
    choose('mortgage','房屋抵押',['未抵押','已抵押','尚需核对'],'尚需核对'), ...lease[12],
  ],2),
  group('交付、使用与续租',[lease[6][2], ...lease[8],lease[9][0],{ ...lease[9][1], optional:true, sample:'' }],2),
  group('权利义务与其他约定',[...lease[10],...lease[11],...lease[13],...lease[14],...lease[15]],2),
];
const rentalDetails = () => group('租期与交还',[
  ...dates('起租日','到期日'), text('delivery','交付约定','起租当日核对现状并签收'),
  text('return','返还约定','期满当日按清单交还，双方确认使用状况'),
]);
const rentalFees = () => group('租金及押金',[
  cash('每期租金','500'), choose('paymentPeriod','实际付款周期',payments,'month','month'),
  text('payment','支付时间及方式','每期首日转账'),
  text('deposit','押金','500',{ kind:'money',unit:'元' }),
  text('refund','押金退还','结清费用后 3 日内退还余额'),
]);
const localService = (title,details) => [
  group(title,[...details, text('location','服务地点','虚构市青禾小区')]),
  group('服务安排',[...dates(),text('frequency','服务频次','每周两次'),text('hours','服务时段','周二、周五 15 时至 16 时'),
    cash('每次报酬','120'),text('payment','支付方式','完成当次服务后转账')]),
];
const account = () => group('对账期间',[...dates('起始日','截止日'),text('subject','对账事项','虚构展览材料采购')]);
const loanSections = [
  group('借款信息',[cash('借款金额','10000.35'), text('purpose','借款事由','购置演示设备'),...dates('出借日','到期日')]),
  group('还款安排',[rate('rate','约定年利率','0'), text('paymentMethod','支付方式','银行转账'),
    text('repayment','还款方式','原路径转账'), paragraph('plan','还款计划','到期一次性归还本金及约定利息')]),
  group('补充约定',[toggle('extended','补充信息'),
    { ...rate('lateRate','逾期年利率','0'), when:'extended', optional:true },
    { ...paragraph('overdue','逾期处理','发生逾期时双方及时沟通并核对未结金额。'), when:'extended', optional:true },
    paragraph('dispute','争议解决','双方先协商，协商未果另行处理。'),
    terms('','其他补充约定')]),
];
const receiptSections = [
  group('收款信息',[paragraph('reason','收款事由','虚构展览场地使用费'),cash('收款金额','10000.35'),
    toggle('itemized','记录收据明细','否'),{ ...entryList('收款明细'), when:'itemized' },
    date('receiptDate','收款日期','2027-01-16'), terms('','款项说明')]),
];

export const catalog = [
  spec('loan','个人借条',funds,['出借人','借款人'],'约定本金、利率和还款计划',loanSections),
  spec('receipt','个人收据',funds,['收款人','付款人'],'核对款项，收款人单方签字',receiptSections),
  spec('lease','租房合同',housing,['房东','租客'],'约定房租、押金与交还条件',leaseSections,['房屋信息','租期及费用','承诺约定']),
  spec('sale','买卖合同',daily,trade,'约定商品、价款与交付验收',[
    group('交易标的',[text('goods','商品名称','虚构木制展台'),text('description','规格与成色','中号，全新'),
      text('quantity','数量及单位','两件'),cash('总价款','1500')]),
    group('交货与验收',[date('deliveryDate','交付日期','2027-03-15'),text('delivery','交付地点及方式','示例展馆，当面交付'),
      paragraph('acceptance','验收标准','到货核对尺寸、数量，板面应平整无破损。'),text('payment','付款约定','验收后一次付清')]),
    group('售后处理',[terms('卖方按约交付。买方发现不符时及时留存照片，双方协商换货或退款。')]),
  ]),
  spec('service','服务合同',work,hiring,'明确服务范围与验收付款',[
    group('服务内容',[text('subject','服务项目','虚构主题展览策划'),paragraph('scope','服务范围','制作布展方案与动线图。'),...dates()]),
    group('成果及结算',[text('output','交付成果','电子方案一份'),paragraph('acceptance','验收要求','逐项核对主题、尺寸与版式。'),
      cash('服务总价','6800'),text('payment','付款节点','验收后 3 日内付清')]),
    group('变更处理',[terms('服务方按时交付，委托方及时反馈。双方确认新增服务的报酬后再实施。')]),
  ]),
  spec('accident','交通事故和解协议',daily,['赔付方','受偿方'],'记录事故事实和赔付安排',[
    group('事故经过',[date('incidentDate','事故日期','2027-02-10'),text('place','事故地点','虚构市试验场'),
      paragraph('facts','事故事实','示例车辆停靠时刮擦，双方拍照记录。'),paragraph('loss','损失清单','示例车门表面划痕一处')]),
    group('协商赔付',[cash('赔付金额','620'),date('payDate','支付日期','2027-02-16'),
      text('payment','赔付方式','银行转账'),terms('双方核对维修清单及凭据。本次协商范围以列明的损失为限。')]),
  ]),
  spec('parttime','兼职合同',work,['用工方','兼职人员'],'工作内容、时段和计酬方式',[
    group('工作安排',[text('job','兼职岗位','展会协助员'),paragraph('tasks','工作内容','引导观展、整理材料。'),
      text('place','工作地点','虚构展馆'),...dates(),text('hours','工作时段','周六 9 时至 12 时')]),
    group('工作报酬',[choose('unit','计酬单位',['按小时','按日','按件','按次'],'按小时'),cash('单位报酬','45'),
      text('payment','结算安排','双方核对工时后每周结算'),terms('用工方说明场地安全事项，双方提前确认临时调班安排。')]),
  ]),
  spec('license','图片许可使用合同',work,['许可人','被许可人'],'列明作品和授权边界',[
    group('作品与授权',[paragraph('works','作品清单','虚构作品《雨后花园》一幅，详见清单。'),
      text('purpose','许可用途','印制活动手册'),text('scope','地域及媒介','示例市线下纸质物料'),
      choose('exclusivity','许可性质',['非独占','独占','排他'],'非独占'), ...dates('许可起始日','许可截止日')]),
    group('许可费用及署名',[cash('许可费','1000'),text('payment','支付约定','交付原图后 3 日内转账'),
      terms('被许可人按照约定署名，超出约定范围的使用及转授权应事先另行确认。')]),
  ]),
  spec('cleaning','家政服务合同',work,hiring,'家政清单、上门频次和报酬',[
    ...localService('家政服务项目',[text('service','服务项目','日常保洁'),paragraph('checklist','家政清单','地面清洁、整理桌面、清洁厨房台面。')]),
    group('服务要求',[terms('双方按清单验收。贵重物品由委托方妥善保管，特殊材质清洁前先确认方法。')]),
  ]),
  spec('shop','商铺租赁合同',housing,renting,'约定商铺用途和交还条件',[
    group('商铺情况',[text('location','商铺地址','虚构市青禾街 5 号铺'),text('area','经营面积','60',{ kind:'area', unit:'平方米' }),
      text('purpose','经营用途','零售文创用品'),text('equipment','设施情况','展示柜、照明设备')]),
    rentalDetails(),rentalFees(),group('经营约定',[terms('承租方按约定用途经营，双方事先核对装修改造范围及退租恢复方式。')]),
  ]),
  spec('goods','物品租赁合同',daily,renting,'明确租用物品及归还标准',[
    group('物品及状态',[paragraph('items','物品清单','虚构样机一套，配充电线和便携包。'),text('condition','交付状态','外观无划痕，功能正常'),
      text('purpose','使用用途','展会演示')]),rentalDetails(),rentalFees(),
    group('保管约定',[terms('承租方妥善保管物品和配件。归还时共同测试，按记录核对缺件或损坏。')]),
  ]),
  spec('parking','车位租赁合同',housing,renting,'关联车位、车辆和通行约定',[
    group('车位与车辆',[text('location','车位地址','虚构市青禾停车场'),text('bay','车位标识','示例 B 区 07 号'),
      text('vehicle','车辆信息','虚构演示车辆，白色小型车')]),rentalDetails(),rentalFees(),
    group('通行管理',[terms('车位仅用于约定车辆停放。车辆变更提前通知，退租时交还通行凭证。')]),
  ]),
  spec('decoration','装饰装修合同',housing,['业主','施工方'],'约定施工范围、工期与分期款',[
    group('施工安排',[text('location','施工地点','虚构市示例展厅'),paragraph('scope','施工范围','展墙翻新、灯具安装。'),
      text('materials','材料约定','双方核对样板后由施工方采购'),...dates('开工日','竣工日')]),
    group('分期付款与验收',[cash('工程总价','30000'),paragraph('installments','分期付款计划','开工、隐蔽工程验收、竣工验收后依次支付 30%、40%、30%。'),
      paragraph('acceptance','验收标准','分项检查平整度、灯具及接线，记录整改项目。'),
      terms('施工变更须确认工程量、价款和工期。交接时双方核对保修范围与联系方式。')]),
  ]),
  spec('gift','赠与合同',daily,['赠与人','受赠人'],'记录赠与物与交付方式',[
    group('赠与事项',[text('item','赠与标的','虚构藏书一套'),text('quantity','数量及状态','十册，品相完好'),
      text('condition','所附条件','无附加条件')]),
    group('交付与接收',[date('deliveryDate','交付日期','2027-04-08'),text('delivery','交付地点及方式','示例书屋，当面交接'),
      terms('赠与人说明物品现状，受赠人确认接受意愿。双方在实际交付时另行核对清单。')]),
  ]),
  spec('statement','对账单',funds,reconciliation,'逐笔记账并核对合计',[
    account(),group('往来明细',[entryList('对账明细'),cash('确认合计','196.25'),
      terms('双方核对本期明细和合计。异议项目另行列明，对账结果不代表款项已经支付。')]),
  ]),
  spec('simple','简易对账单',funds,reconciliation,'直接确认期间和总金额',[
    account(),group('对账确认',[cash('确认金额','196.25'),terms('本期以双方核对的总额为准，具体凭据各自留存备查。')]),
  ]),
  spec('pet','上门喂养宠物服务合同',work,['宠物主人','照护人'],'约定上门时段和照护要求',[
    ...localService('宠物照护',[text('pet','宠物情况','虚构宠物猫一只'),text('service','服务项目','喂食、换水、清洁猫砂'),
      paragraph('care','照护要求','按分装份量喂食，进出检查门窗。')]),
    group('异常处理',[terms('发现宠物异常时立即告知宠物主人。双方另行确认就医及费用安排。')]),
  ]),
  spec('pasture','草场流转合同',housing,['流出方','流入方'],'确认地块边界、用途和费用',[
    group('地块情况',[text('plot','地块位置及四至','虚构示例草场东区，以双方确认的示意图为准'),
      text('area','地块面积','75',{ kind:'area', unit:'亩' }),text('purpose','流转用途','季节性放牧')]),
    group('流转期限与费用',[...dates('流转开始日','流转截止日'),cash('流转总费用','15000'),text('payment','支付约定','首日转账'),
      terms('双方确认地块边界及使用条件，约定保护植被，期满共同核查地块状况并交还。')]),
  ]),
  spec('general','通用合同',extra,['甲方','乙方'],'从通用权利义务框架起草',[
    group('履行事项',[text('subject','合同事项','虚构主题插画设计'),cash('合同金额','6800'),...dates()]),
    group('权利义务',groups.general[1][1]),
  ]),
  spec('custom','自定义合同',extra,['甲方','乙方'],'空白标题和正文，自由拟定',[
    group('自由起草',[paragraph('terms','合同正文','双方在示例书屋交换书籍，交接时共同确认品相和数量。',
      { limit:10000,placeholder:'输入或粘贴完整合同条款' })]),
  ]),
  spec('complaint','民事起诉状',extra,['原告','被告'],'本人保存和重开文书草稿',[]),
];

export function template(type) {
  const found = catalog.find(item => item.type === type);
  if (!found) throw new Error('请选择已支持的模板。');
  return found;
}

export const roleNames = type => [...template(type).roles];
export const visible = (field, values) => !field.when || values[field.when] === '是';
export const emptyEntry = () => ({ date:'', item:'', amount:'' });

export function newDocument(type, sample = false) {
  const { name,sections } = template(type);
  const values = {};
  for (const { fields } of sections) {
    for (const field of fields) {
      values[field.key] = structuredClone(field.initial ?? '');
    }
  }
  // 明细对账单始终至少一行，收据明细可选。
  if (type === 'statement') values.entries = [emptyEntry()];
  const content = { edition:1,type,title:type === 'custom' ? '' : name,values,notes:'',images:[] };
  if (sample) {
    if (type === 'lease') values.furnished = values.renovationAllowed = '是';
    if (type === 'loan') values.extended = '是';
    fillExample(content);
  }
  return content;
}

export function fillExample(content) {
  const { type,values } = content;
  if (!content.title.trim()) content.title = type === 'custom' ? '虚构图书交换协议' : template(type).name;
  for (const { fields } of template(type).sections) {
    for (const field of fields) {
      const key = field.key;
      if (!visible(field,values)) continue;
      if (field.kind === 'entries') {
        if (!values.entries.some(row => Object.values(row).some(Boolean))) values.entries = structuredClone(field.sample);
      } else if (type === 'lease' && key === 'amount') {
        if (!values.amount) values.amount = example({ type,period:values.period }).amount;
      } else if (!values[key]) values[key] = field.sample ?? '';
    }
  }
  return content;
}

const validDate = value => /^[1-9]\d{3}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().startsWith(value);
const validMoney = value => typeof value === 'string' && !!upperMoney(value);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (object, allowed) => isObject(object) && Object.keys(object).every(key => allowed.includes(key));
const fail = (field,message,step = 0) => { throw Object.assign(new Error(message),{ field,step }); };

// 每笔最多 10 位整数和两位小数，最多 40 行。累加整数分始终在安全整数范围内。
function cents(value) {
  const [units,fraction = ''] = value.split('.');
  return Number(units) * 100 + Number(fraction.padEnd(2,'0'));
}

export const entryLimit = 40;
export function totalEntries(entries) {
  let total = 0;
  for (const row of entries) {
    if (!validMoney(row?.amount)) return '';
    total += cents(row.amount);
  }
  return Math.floor(total / 100) + '.' + String(total % 100).padStart(2,'0');
}

function checkEntries(values,rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > entryLimit) fail('entries','请填写 1 至 40 行明细。');
  for (const [index,row] of rows.entries()) {
    const prefix = 'entries-' + index + '-';
    if (!only(row,['date','item','amount']) || typeof row.date !== 'string' || !validDate(row.date)) {
      fail(prefix + 'date','请填写有效的明细日期。');
    }
    if (values.startDate && (row.date < values.startDate || row.date > values.endDate)) {
      fail(prefix + 'date','明细日期须在本次对账期间内。');
    }
    if (typeof row.item !== 'string' || !row.item.trim() || row.item.length > 200) fail(prefix + 'item','请填写明细事项，最多 200 字。');
    if (!validMoney(row.amount) || !cents(row.amount)) fail(prefix + 'amount','明细金额须大于零，整数最多 10 位，小数最多 2 位。');
  }
  const total = totalEntries(rows);
  if (!validMoney(total)) fail('entries','明细合计超出 10 位整数，请核对金额。');
  if (!validMoney(values.amount) || cents(total) !== cents(values.amount)) {
    fail('amount','金额与明细合计不一致，请核对后填写 ' + total + ' 元。');
  }
}

function fieldError({kind,label,key,choices,optional,limit}, value) {
  if (typeof value !== 'string' || (!optional && !value.trim())) return '请填写' + label + '。';
  if (value.length > limit) return label + '最多 ' + limit + ' 字，已保留原文，请修改。';
  if (!value) return '';
  if (kind === 'select' && !(Array.isArray(choices) ? choices.includes(value) : Object.hasOwn(choices,value))) return '请选择' + label + '。';
  if (kind === 'switch' && !['是','否'].includes(value)) return '请选择' + label + '。';
  if (kind === 'date' && !validDate(value)) return '请填写有效的' + label + '。';
  if (kind === 'rate' && !/^(0|[1-9]\d{0,5})(\.\d{1,4})?$/.test(value)) return label + '应为非负数，整数最多 6 位，小数最多 4 位。';
  if ((kind === 'money' || kind === 'area') && (!validMoney(value) || (!cents(value) && key !== 'deposit'))) {
    return label + (key === 'deposit' ? '应为非负数' : '应大于零') + '，整数最多 10 位，小数最多 2 位。';
  }
  return '';
}

export function validateStep(content,step) {
  const { title,type,values } = content;
  if (step === 0 && (typeof title !== 'string' || !title.trim() || title.length > 80 || /[\r\n]/.test(title))) {
    fail('title','请填写标题，最多 80 字，不能换行。');
  }
  for (const section of template(type).sections) {
    if (section.step !== step) continue;
    for (const field of section.fields) {
      if (!visible(field,values)) continue;
      const value = values[field.key];
      if (field.kind === 'entries') checkEntries(values,value);
      else {
        const error = fieldError(field,value);
        if (error) fail(field.key,error,step);
      }
    }
  }
  if (step === (type === 'lease' ? 1 : 0)) {
    if (values.endDate < values.startDate) fail('endDate','结束日期不得早于开始日期。',step);
    if (values.returnDate < values.deliveryDate) fail('returnDate','退房日期不得早于交房日期。',step);
    if (values.payDate < values.incidentDate) fail('payDate','赔付日期不得早于事故日期。',step);
  }
}

export function validateDocument(content) {
  if (!only(content,['edition','type','title','values','notes','images']) ||
      (content.edition !== undefined && content.edition !== 1) || content.type === 'complaint') {
    fail('type','请选择支持签署的模板和版本。');
  }
  const { type,values,title,notes,images } = content;
  const clean = newDocument(type);
  if (!only(values,Object.keys(clean.values))) fail('type','含其他模板或不允许的字段。');
  const { steps,sections } = template(type);
  for (const step of steps.keys()) validateStep(content,step);
  if (typeof notes !== 'string' || notes.length > 2000) fail('notes','备注最多 2000 字。',steps.length - 1);
  if (!Array.isArray(images) || images.length > 4 || images.some(url => typeof url !== 'string'
    || !/^data:image\/(png|jpeg);base64,/.test(url))) fail('images','请提供最多 4 张 PNG 或 JPEG 图片。',steps.length - 1);
  // 关闭可选字段时允许在本机保留编辑现场，签发快照只保存画面实际展示的项。
  for (const { fields } of sections) {
    for (const field of fields) {
      if (visible(field,values)) clean.values[field.key] = structuredClone(values[field.key]);
    }
  }
  return { ...clean,title,notes,images:[...images] };
}

export function displayValue(field,value) {
  if (!value) return '';
  if (field.kind === 'entries') return value.map(row => [row.date,row.item,money(row.amount) + ' 元'].join('　')).join('\n');
  if (field.kind === 'select' && !Array.isArray(field.choices)) return field.choices[value] || '';
  return (field.kind === 'money' ? money(value) : value) + (field.unit ? ' ' + field.unit : '');
}

export function summaryRows(content) {
  const { values,type } = content;
  const rows = [{ step:0,key:'title',label:'文书标题',value:content.title,group:'基本信息' }];
  for (const { title,fields,step } of template(type).sections) {
    for (const field of fields) {
      if (!visible(field,values)) continue;
      const { label,key } = field;
      const value = displayValue(field,values[key]);
      if (value) rows.push({ step,key,label,value,group:title });
    }
  }
  return rows;
}

// 租赁新增字段与对应原条款合并，输出 15 组分级段落，保留用户改写内容。
export function rentalArticles(values) {
  const articles = leaseArticles({
    ...values,
    address:[values.address,values.room].filter(Boolean).join(' '),
    facilities:values.furnished === '是' ? values.facilities : '不含家具家私',
    renovation:values.renovationAllowed === '是'
      ? '允许装修。装修归属约定为' + (values.ownership || '____') + '。' : '不允许装修。',
  });
  articles[0].parts.push('房屋抵押情况　' + (values.mortgage || '____'));
  if (values.renovation) articles[6].parts.push(values.renovation);
  articles[8].parts = ['续租告知　' + (values.renewNotice || '____'),values.renewal,
    '转租条件　' + (values.allowSublet || '____'),values.sublet].filter(Boolean);
  return articles;
}
