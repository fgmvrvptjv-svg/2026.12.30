import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { catalog, roleNames, validateDocument } from '../public/catalog.js';
import { validateFile } from '../public/file-schema.js';
import { ApiError, allowFields, validateIdentity, validateSignature } from './validation.js';
import { validateImages } from './extras.js';

const month = 30 * 86400000;
const iso = time => new Date(time).toISOString();
const secret = () => randomBytes(32).toString('base64url');
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const isFile = type => type === 'file' || type === 'photos';
const reasonOps = ['reject', 'terminate', 'settle', 'decline'];

function check(condition, message) {
  if (!condition) throw new ApiError(400, 'INVALID_INPUT', message);
}

function conflict(message = '办理进度已更新，请刷新并重新核对。') {
  throw new ApiError(409, 'FLOW_CHANGED', message);
}

// 只有本人名下的草稿能命中此处。其他标签已发起且回执丢失时，也只能打开原件。
function alreadyIssued(issuedId) {
  const error = new ApiError(409, 'FLOW_CHANGED', '该草稿已发起，请查看原件或另行修订。');
  error.issuedId = issuedId;
  throw error;
}

function identityChanged(version) {
  const error = new ApiError(409, 'IDENTITY_CHANGED', '草稿资料或内容已更改，请重新核对并预览。');
  error.identityVersion = version;
  throw error;
}

function missing() {
  throw new ApiError(404, 'NOT_FOUND', '该邀请已失效或当前身份无法查看，请从自己的文件夹查阅。');
}

function identityOf(input) {
  return validateIdentity({ idType:'居民身份证', ...input }, true);
}

// 预览时只留下脱敏值。摘要包含证件类型、号码的掩码部分，x/X 统一后比较。
function prepareData(body, now) {
  const { content, parties, ownerIndex, identityVersion, previousId, expiresAt } = body;
  check(Number.isSafeInteger(identityVersion) && identityVersion > 0, '请重新核对资料版本。');
  const file = isFile(content?.type);
  check(file || (content?.type !== 'complaint' && catalog.some(item => item.type === content?.type)),
    '请选择可签署的模板。起诉状只支持个人草稿。');
  check(Array.isArray(parties) && parties.length >= 2 && parties.length <= (file ? 6 : 2),
    '请核对参与人数。');
  check(Number.isInteger(ownerIndex) && ownerIndex >= 0 && ownerIndex < parties.length,
    '请选择发起人角色。');
  check(!previousId || typeof previousId === 'string', '修订来源无效。');
  const expiry = expiresAt == null || expiresAt === '' ? null : Date.parse(expiresAt);
  check(expiry === null || (file && typeof expiresAt === 'string' && expiry > now),
    '请为自有文件选择将来的签署截止时间。');

  const roles = file ? [] : roleNames(content.type);
  const people = parties.map((party, index) => {
    allowFields(party, ['identity', 'role']);
    const role = file ? party.role ?? '签署人 ' + (index + 1) : roles[index];
    check(typeof role === 'string' && role.trim() && role.length <= 24, '请核对签署人角色名称。');
    check(file || party.role == null || role === party.role, '模板角色已更改，请重新核对。');
    check(party.identity != null || index !== ownerIndex, '请填写发起人的本人资料。');
    const person = party.identity == null ? { identity:null, fingerprint:null } : identityOf(party.identity);
    return { role:role.trim(), ...person, confirmed:index === ownerIndex, signedAt:null, signature:null };
  });
  let document;
  try {
    document = file ? validateFile(content, parties.length) : validateDocument(content);
  } catch (error) {
    throw new ApiError(400, 'INVALID_INPUT', error.message);
  }
  if (!file) validateImages(document.images);
  return { content:document, parties:people, ownerIndex, previousId:previousId || null,
    expiresAt:expiry === null ? null : iso(expiry) };
}

function nextActors(c) {
  if (c.proposal) return [1 - c.proposal.by];
  if (c.status !== 'pending') return [];
  const { parties } = c;
  // 收款人代填完整后可直接签字。付款人本人确认资料及领取均不能产生笔迹。
  if (c.type === 'receipt') {
    if (!parties[0].confirmed) return [0];
    if (!parties[1].identity || parties[0].signature) return [1];
    return [0];
  }
  const indexes = parties.map((_, i) => i);
  const empty = indexes.filter(i => !parties[i].confirmed);
  if (empty.length) return empty;
  if (!parties[c.firstSigner].signature) return [c.firstSigner];
  return indexes.filter(i => !parties[i].signature);
}

// 列表、详情和写入校验都走同一决策，不能靠页面的按钮判断权限。
function actions(c, me) {
  const owner = me === c.ownerIndex;
  const self = c.parties[me];
  const result = [];
  if (c.proposal) return c.proposal.by === me ? ['cancel','remind'] : ['approve','decline'];
  const engaged = c.parties.some((p, i) => i !== c.ownerIndex && (c.type === 'receipt' ? p.confirmed : p.signature));
  // 发出修订版会停止旧待办，不能绕过对方已签字或收据已被对方办理的撤销限制。
  if (owner && !c.superseded && !['settled','terminated'].includes(c.status) &&
      !(c.status === 'pending' && engaged)) result.push('revise');
  if (c.status === 'signed') {
    if (c.parties.length === 2) result.push('terminate');
    if (c.type === 'loan') {
      result.push('settle');
      if (me === 0) result.push('repay');
    }
    return result;
  }
  if (c.status !== 'pending') return result;
  const next = nextActors(c);
  if (owner && !engaged) result.push('revoke');
  if (!owner && (!self.confirmed || !c.parties.some(p => p.signature))) result.push('fill');
  if (next.includes(me) && self.confirmed) {
    result.push(c.type === 'receipt' && me === 1 ? 'claim' : 'sign');
  }
  // 已确认申请的付款人既不签字也不领取，不能借「拒绝」撤回已被收款人办理的申请。
  // 发起人仍须本人签字时，允许其在对方已办理后明确拒签，例如房东或收款人。
  if (!self.signature && (!owner || (engaged && next.includes(me)))) result.push('reject');
  if (self.confirmed && !next.includes(me) && next.length) result.push('remind');
  return result;
}

function transition(c, me, body, at) {
  const self = c.parties[me];
  const { op } = body;
  switch (op) {
    case 'fill': {
      if (body.identity != null) {
        if (c.parties.some(p => p.signature)) {
          conflict('已有签字，不能直接更改资料。请拒绝并说明更正内容，由发起人修订后重新签署。');
        }
        Object.assign(self, identityOf(body.identity));
      }
      check(self.identity, '请补充本人信息。');
      self.confirmed = true;
      break;
    }
    case 'sign':
      self.signature = validateSignature(body.signature);
      self.signedAt = at;
      if (c.type === 'receipt' ? c.ownerIndex === 1 : c.parties.every(p => p.signature)) {
        c.status = 'signed';
      }
      break;
    case 'claim': c.status = 'signed'; break;
    case 'reject': c.status = 'rejected'; break;
    case 'revoke': c.status = 'revoked'; break;
    case 'terminate':
    case 'settle':
      c.proposal = { by:me, op, reason:body.reason.trim() };
      c.status = op === 'terminate' ? 'terminating' : 'settling';
      break;
    case 'cancel':
    case 'decline':
      c.status = 'signed';
      c.proposal = null;
      break;
    case 'approve':
      c.status = c.proposal.op === 'terminate' ? 'terminated' : 'settled';
      c.proposal = null;
      break;
    case 'remind':
    case 'repay':
      // 只追加本地时间线，不代发短信，也不改变签约结果。
      break;
    default: check(false, '操作无效。');
  }
}

// 新版与旧邀请、收据、起诉状使用不同的表。正文只在发起事务插入一次。
export function openFlows({ dbPath, now = Date.now }) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS flow_originals (
      id TEXT PRIMARY KEY, number TEXT NOT NULL, version INTEGER NOT NULL,
      previous_id TEXT UNIQUE REFERENCES flow_originals(id),
      document TEXT NOT NULL, state TEXT NOT NULL, UNIQUE(number, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS flow_previews (
      owner TEXT NOT NULL, draft TEXT NOT NULL, identity_version INTEGER NOT NULL,
      fingerprint TEXT NOT NULL, snapshot TEXT, payload TEXT,
      issued TEXT UNIQUE REFERENCES flow_originals(id), PRIMARY KEY(owner, draft)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS flow_people (
      contract TEXT NOT NULL REFERENCES flow_originals(id), position INTEGER NOT NULL,
      actor TEXT, token TEXT UNIQUE, PRIMARY KEY(contract, position), UNIQUE(actor, contract)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS flow_events (
      contract TEXT NOT NULL REFERENCES flow_originals(id), revision INTEGER NOT NULL,
      event TEXT NOT NULL, request_key TEXT, PRIMARY KEY(contract, revision)
    ) STRICT;
  `);

  function event(c, by, op, reason, key) {
    const item = { by, op, at:iso(now()), ...(reason && { reason }) };
    c.revision++;
    db.prepare('UPDATE flow_originals SET state=? WHERE id=?').run(JSON.stringify(c), c.id);
    db.prepare('INSERT INTO flow_events VALUES (?,?,?,?)')
      .run(c.id, c.revision, JSON.stringify(item), key ?? null);
  }

  function load(id) {
    if (typeof id !== 'string') missing();
    const row = db.prepare('SELECT state FROM flow_originals WHERE id=?').get(id);
    if (!row) missing();
    const c = JSON.parse(row.state);
    if (c.status === 'pending' && Date.parse(c.expiresAt) <= now()) {
      c.status = 'expired';
      event(c, null, 'expire');
    }
    return c;
  }

  function member(actor, id, token) {
    const row = token
      ? db.prepare('SELECT * FROM flow_people WHERE token=?').get(token)
      : typeof id === 'string' && db.prepare('SELECT * FROM flow_people WHERE actor=? AND contract=?').get(actor, id);
    if (!row || (id != null && row.contract !== id) || (row.actor && row.actor !== actor)) missing();
    const c = load(row.contract);
    if (!row.actor && (c.status !== 'pending' ||
      db.prepare('SELECT 1 FROM flow_people WHERE contract=? AND actor=?').get(c.id, actor))) missing();
    return { c, me:row.position, bound:!!row.actor };
  }

  function timeline(id) {
    return db.prepare('SELECT event FROM flow_events WHERE contract=? ORDER BY revision').all(id)
      .map(row => JSON.parse(row.event));
  }

  function present(c, me, { bound = true, list = false } = {}) {
    const owner = c.ownerIndex === me;
    const full = bound && c.parties[me].confirmed;
    const invitations = owner && !list && c.status === 'pending'
      ? db.prepare('SELECT token FROM flow_people WHERE contract=? ORDER BY position').all(c.id) : [];
    const parties = c.parties.map((p, i) => ({
      role:p.role, identity:full || i === me || i === c.ownerIndex ? p.identity : null,
      confirmed:p.confirmed, signedAt:p.signedAt,
      ...(!list && full && { signature:p.signature }),
      ...(invitations[i]?.token && { token:invitations[i].token }),
    }));
    const { draftId, ...metadata } = c;
    return {
      ...metadata, ...(owner && { draftId }), me, parties, actions:actions(c, me), next:nextActors(c),
      ...(!list && {
        content:full ? JSON.parse(db.prepare('SELECT document FROM flow_originals WHERE id=?').get(c.id).document) : null,
        events:bound ? timeline(c.id) : [],
      }),
    };
  }

  function previous(actor, data) {
    if (!data.previousId) return null;
    const { c, me } = member(actor, data.previousId);
    if (!actions(c, me).includes('revise') || c.type !== data.content.type) {
      conflict('无法继续修订此版本，请查看最新原件。');
    }
    return c;
  }

  function prepare(actor, body, row) {
    allowFields(body, ['op','draftId','identityVersion','content','ownerIndex','parties','expiresAt','previousId']);
    const { draftId, identityVersion } = body;
    if (row?.issued) alreadyIssued(row.issued);
    if (row && row.identity_version > identityVersion) identityChanged(row.identity_version);
    const data = prepareData(body, now());
    const prior = previous(actor, data);
    data.previousRevision = prior?.revision ?? null;
    const key = digest(data);
    const same = row?.identity_version === identityVersion;
    if (same && row.fingerprint !== key) identityChanged(row.identity_version);
    const snapshot = same && row.payload ? row.snapshot : secret();
    db.prepare(`INSERT INTO flow_previews(owner,draft,identity_version,fingerprint,snapshot,payload)
      VALUES (?,?,?,?,?,?) ON CONFLICT(owner,draft) DO UPDATE SET
      identity_version=excluded.identity_version, fingerprint=excluded.fingerprint,
      snapshot=excluded.snapshot, payload=excluded.payload`)
      .run(actor, draftId, identityVersion, key, snapshot, JSON.stringify(data));
    return {
      draftId, identityVersion, snapshot, ownerIndex:data.ownerIndex, content:data.content,
      parties:data.parties.map(({ fingerprint, ...party }) => party),
    };
  }

  function issue(actor, body, row) {
    allowFields(body, ['op','draftId','snapshot']);
    const { draftId, snapshot } = body;
    check(typeof snapshot === 'string' && snapshot.length === 43, '请重新预览合同。');
    if (!row) missing();
    if (row.issued && (body.op === 'resolve' || row.snapshot === snapshot)) {
      const c = load(row.issued);
      return present(c, c.ownerIndex);
    }
    if (row.issued) alreadyIssued(row.issued);
    if (snapshot !== row.snapshot) identityChanged(row.identity_version);
    // 查询与发起串行。未发起结果必须先作废同一预览，避免迟到的旧请求复活。
    if (body.op === 'resolve') {
      db.prepare('UPDATE flow_previews SET payload=NULL WHERE owner=? AND draft=?')
        .run(actor, draftId);
      return { unissued:true };
    }
    if (!row.payload) identityChanged(row.identity_version);
    const data = JSON.parse(row.payload);
    const prior = previous(actor, data);
    if (prior && data.previousRevision !== prior.revision) identityChanged(row.identity_version);
    const start = now();
    if (data.expiresAt && Date.parse(data.expiresAt) <= start) {
      conflict('已超过签署截止时间，请返回修改后重新预览。');
    }
    const { ownerIndex, parties, content } = data;
    const { type, title } = content;
    const c = {
      id:randomUUID(), draftId, number:prior?.number ?? 'HQ-' + randomUUID().slice(0,13).toUpperCase(),
      version:(prior?.version || 0) + 1, previousId:data.previousId, identityVersion:row.identity_version,
      type, title, ownerIndex, parties, status:'pending', revision:0, proposal:null,
      firstSigner:type === 'receipt' ? 0 : type === 'loan' || isFile(type) ? ownerIndex : 1 - ownerIndex,
      createdAt:iso(start), expiresAt:data.expiresAt || iso(start + month),
    };
    db.prepare('INSERT INTO flow_originals VALUES (?,?,?,?,?,?)')
      .run(c.id, c.number, c.version, c.previousId, JSON.stringify(content), JSON.stringify(c));
    for (let i = 0; i < parties.length; ++i) {
      db.prepare('INSERT INTO flow_people VALUES (?,?,?,?)')
        .run(c.id, i, i === ownerIndex ? actor : null, i === ownerIndex ? null : secret());
    }
    db.prepare('UPDATE flow_previews SET payload=NULL,issued=? WHERE owner=? AND draft=?')
      .run(c.id, actor, draftId);
    event(c, ownerIndex, 'issue');
    if (prior) {
      prior.superseded = true;
      if (prior.status === 'pending') prior.status = 'revoked';
      event(prior, prior.ownerIndex, 'revise', '已另发修订版 V' + c.version + '，本版原件保留。');
    }
    return present(c, ownerIndex);
  }

  function change(actor, body, { c, me, bound }) {
    const { op, revision } = body;
    const needsReason = reasonOps.includes(op);
    const extra = needsReason ? ['reason'] : op === 'fill' ? ['identity'] : op === 'sign' ? ['signature'] : [];
    allowFields(body, ['op','id','revision', ...extra]);
    check(body.id === c.id && Number.isSafeInteger(revision) && revision > 0, '请重新打开对应版本。');
    check(op !== 'revise', '请另建修订草稿并预览。');
    const key = digest([actor, body]);
    if (c.revision !== revision) {
      const accepted = db.prepare('SELECT request_key FROM flow_events WHERE contract=? AND revision=?')
        .get(c.id, revision + 1);
      if (bound && accepted?.request_key === key) return present(c, me);
      conflict();
    }
    if (!actions(c, me).includes(op)) conflict('该操作不适用于当前身份或进度，请刷新后查看。');
    if (needsReason) {
      check(typeof body.reason === 'string' && body.reason.trim() && body.reason.length <= 500,
        '请填写 1 至 500 字的原因。');
    }
    if (op === 'remind' || op === 'repay') {
      const last = timeline(c.id).findLast(e => e.op === op && e.by === me);
      if (last && now() - Date.parse(last.at) < 60000) conflict('已记录站内提醒，请间隔一分钟再试。');
    }
    transition(c, me, body, iso(now()));
    if (!bound) {
      db.prepare('UPDATE flow_people SET actor=? WHERE contract=? AND position=?').run(actor, c.id, me);
    }
    event(c, me, op, needsReason && body.reason.trim(), key);
    return present(c, me);
  }

  function dispatch(actor, body, token) {
    check(typeof actor === 'string' && /^[\w-]{43}$/.test(actor), '请使用有效的本地身份。');
    check(typeof body?.op === 'string', '请选择办理动作。');
    if (body.op === 'list') {
      allowFields(body, ['op']);
      const rows = db.prepare('SELECT contract,position FROM flow_people WHERE actor=? ORDER BY rowid DESC').all(actor);
      return { contracts:rows.map(row => present(load(row.contract), row.position, { list:true })) };
    }
    if (['prepare','issue','resolve'].includes(body.op)) {
      check(typeof body.draftId === 'string' && /^[\w-]{8,80}$/.test(body.draftId), '草稿标识无效。');
      const row = db.prepare('SELECT * FROM flow_previews WHERE owner=? AND draft=?')
        .get(actor, body.draftId);
      return body.op === 'prepare' ? prepare(actor, body, row) : issue(actor, body, row);
    }
    const access = member(actor, body.id, token);
    if (body.op === 'get') {
      allowFields(body, ['op','id']);
      return present(access.c, access.me, access);
    }
    return change(actor, body, access);
  }

  function request(actor, body, token = '') {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = dispatch(actor, body, token);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { request, close:() => db.close() };
}
