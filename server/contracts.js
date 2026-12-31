import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ApiError, allowFields, validateContent, validateDraft, validateIdentity, validateSignature } from './validation.js';
import { faceUnavailable } from './face.js';
import { validateImages } from './extras.js';

const iso = value => new Date(value).toISOString();
const verificationTtl = 5 * 60 * 1000;
export const newToken = () => randomBytes(32).toString('base64url');

function notFound() {
  throw new ApiError(404, 'NOT_FOUND', '当前身份下没有找到这份合同或草稿。');
}

function conflict() {
  throw new ApiError(409, 'SIGNED_CONFLICT', '这份合同已签字，本次提交未生效。请查看已保存的合同。');
}

function identityChanged(row) {
  const error = new ApiError(409, 'IDENTITY_CHANGED', '甲方资料已变更，请重新核对本人信息和核验选项，再确认合同并签字。');
  error.identityVersion = row.identity_version;
  throw error;
}

function checkIdentityVersion(row, { identityVersion = 0 }) {
  if (identityVersion !== row.identity_version) identityChanged(row);
}

function status(completed, expires, time) {
  return completed ? 'signed' : expires <= time ? 'expired' : 'pending';
}

// 老库没有可供恢复的甲方笔迹、证件号或乙方持久身份。保持原表不动，按旧归属只读展示。
function legacyContract(row, now, role) {
  const { partyA, phone, contact, requireFace, ...content } = JSON.parse(row.draft);
  const result = row.result && JSON.parse(row.result);
  const mask = value => value ? value.slice(0, 3) + '****' + value.slice(-4) : '';
  return {
    id: row.id, number: row.id, version: row.version, role, legacy: true, requireFace,
    createdAt: iso(row.created), expiresAt: iso(row.expires), faceMode: 'off',
    status: status(result, row.expires, now), contact,
    content: { type: 'general', notes: '', images: [], ...content },
    partyA: { name: partyA, phone: mask(phone), idCard: '', signature: null, signedAt: null, verifiedAt: null },
    partyB: result ? {
      name: result.partyB, phone: mask(result.phone), idCard: '', signature: result.signature,
      signedAt: result.signedAt, verifiedAt: result.verifiedAt,
    } : null,
  };
}

export function openStore({ dbPath, now, linkTtlSeconds, provider }) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS hq_versions (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, draft_id TEXT NOT NULL, previous_id TEXT,
      number TEXT NOT NULL, version INTEGER NOT NULL, identity TEXT NOT NULL,
      fingerprint TEXT NOT NULL, require_face INTEGER NOT NULL, verified INTEGER, mode TEXT,
      identity_version INTEGER NOT NULL DEFAULT 0,
      preview TEXT, title TEXT, token TEXT UNIQUE, issued INTEGER, expires INTEGER, signature TEXT,
      UNIQUE(owner, draft_id), UNIQUE(number, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS hq_documents (
      contract TEXT PRIMARY KEY REFERENCES hq_versions(id), content TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS hq_prepared (
      contract TEXT NOT NULL REFERENCES hq_versions(id), actor TEXT NOT NULL,
      prepared_id TEXT UNIQUE NOT NULL, submission TEXT NOT NULL,
      PRIMARY KEY(contract, actor)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS hq_completed (
      contract TEXT PRIMARY KEY REFERENCES hq_versions(id), signer TEXT NOT NULL,
      prepared_id TEXT NOT NULL, submission TEXT NOT NULL, signed INTEGER NOT NULL,
      verified INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS hq_by_signer ON hq_completed(signer);
  `);
  // 已有合同使用兼容版本 0。只加列，不回填或重写历史签署资料。
  atomic(() => {
    if (!db.prepare('PRAGMA table_info(hq_versions)').all().some(col => col.name === 'identity_version')) {
      db.exec('ALTER TABLE hq_versions ADD COLUMN identity_version INTEGER NOT NULL DEFAULT 0');
    }
  });
  const legacy = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'contracts'").get();
  const oldQuery = 'SELECT c.*, s.result FROM contracts c LEFT JOIN signatures s ON s.contract = c.id';

  function atomic(write) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = write();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function draftRow(owner, draftId) {
    if (typeof draftId !== 'string') notFound();
    return db.prepare('SELECT * FROM hq_versions WHERE owner = ? AND draft_id = ?').get(owner, draftId);
  }

  function editable(owner, draftId) {
    const row = draftRow(owner, draftId);
    if (!row) notFound();
    if (row.issued != null) conflict();
    return row;
  }

  function verified(row, time) {
    return provider.mode !== 'off' && row.mode === provider.mode && row.verified != null
      && row.verified > time - verificationTtl && row.verified <= time;
  }

  function requireA(row) {
    if (!row.require_face) return;
    if (provider.mode === 'off') faceUnavailable();
    if (!verified(row, now())) throw new ApiError(403, 'FACE_REQUIRED', '请甲方先完成核验，已过期请重新核验。');
  }

  function draftInfo(row) {
    return {
      draftId: row.draft_id, contractId: row.id, number: row.number, version: row.version, faceMode: provider.mode,
      identityVersion: row.identity_version, partyA: JSON.parse(row.identity), requireFace: Boolean(row.require_face),
      verified: verified(row, now()), previewId: row.preview,
    };
  }

  function draft(owner, body, { allowLegacyEdit = true } = {}) {
    const { fingerprint, identity } = validateDraft(body);
    const { draftId, requireFace, previousId = null, identityVersion = 0 } = body;
    return atomic(() => {
      const existing = draftRow(owner, draftId);
      if (existing) {
        if (existing.issued != null) conflict();
        if (existing.previous_id !== previousId) {
          throw new ApiError(409, 'DRAFT_SOURCE', '修订来源已变更，请另建草稿。');
        }
        const changed = existing.fingerprint !== fingerprint || existing.require_face !== Number(requireFace);
        // 只允许旧版同步调用按调用顺序更新。无版本的 HTTP 请求只能初建和原样重试。
        const legacyEdit = identityVersion === 0 && allowLegacyEdit;
        if (identityVersion < existing.identity_version ||
            (identityVersion === existing.identity_version && changed && !legacyEdit)) {
          identityChanged(existing);
        }
        if (changed || identityVersion > existing.identity_version) {
          db.prepare(`UPDATE hq_versions SET identity = ?, fingerprint = ?, require_face = ?,
            identity_version = ?, preview = NULL, verified = NULL, mode = NULL WHERE id = ?`)
            .run(JSON.stringify(identity), fingerprint, Number(requireFace), identityVersion, existing.id);
        }
      } else {
        const id = randomUUID();
        let number = 'HQ-' + id.slice(0, 18).toUpperCase();
        let version = 1;
        if (previousId) {
          const source = db.prepare(`SELECT number FROM hq_versions
            WHERE id = ? AND owner = ? AND issued IS NOT NULL`).get(previousId, owner);
          if (!source) notFound();
          number = source.number;
          version = db.prepare('SELECT MAX(version) + 1 AS next FROM hq_versions WHERE number = ?').get(number).next;
        }
        db.prepare(`INSERT INTO hq_versions
          (id, owner, draft_id, previous_id, number, version, identity, fingerprint, require_face, identity_version)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, owner, draftId, previousId,
          number, version, JSON.stringify(identity), fingerprint, Number(requireFace), identityVersion);
      }
      return draftInfo(draftRow(owner, draftId));
    });
  }

  function verifyA(owner, body) {
    allowFields(body, ['draftId', 'identityVersion', 'outcome']);
    const failure = atomic(() => {
      const row = editable(owner, body.draftId);
      checkIdentityVersion(row, body);
      if (!row.require_face) throw new ApiError(409, 'NOT_REQUIRED', '本合同无需核验。');
      db.prepare('UPDATE hq_versions SET verified = NULL, mode = NULL WHERE id = ?').run(row.id);
      try {
        if (provider.verify({ role: 'owner', actor: owner, contractId: row.id,
          fingerprint: row.fingerprint, outcome: body.outcome }) !== true) faceUnavailable();
      } catch (error) {
        // 先提交旧凭据的失效，再向调用方报告本次失败。
        return error;
      }
      db.prepare('UPDATE hq_versions SET verified = ?, mode = ? WHERE id = ?').run(now(), provider.mode, row.id);
    });
    if (failure) throw failure;
    return { verified: true };
  }

  function preview(owner, body) {
    allowFields(body, ['draftId', 'identityVersion', 'content']);
    return atomic(() => {
      const row = editable(owner, body.draftId);
      checkIdentityVersion(row, body);
      requireA(row);
      const content = validateContent(body.content);
      validateImages(content.images);
      db.prepare(`INSERT INTO hq_documents VALUES (?, ?)
        ON CONFLICT(contract) DO UPDATE SET content = excluded.content`).run(row.id, JSON.stringify(content));
      db.prepare('UPDATE hq_versions SET preview = ?, title = ? WHERE id = ?').run(newToken(), content.title, row.id);
      return draftInfo(draftRow(owner, body.draftId));
    });
  }

  const issued = `SELECT v.*, c.signer, c.prepared_id, c.submission, c.signed, c.verified AS verified_b
    FROM hq_versions v LEFT JOIN hq_completed c ON c.contract = v.id WHERE v.issued IS NOT NULL`;

  function present(row, role, summary = false) {
    const result = row.submission && JSON.parse(row.submission);
    const content = summary ? { title: row.title }
      : JSON.parse(db.prepare('SELECT content FROM hq_documents WHERE contract = ?').get(row.id).content);
    const current = status(result, row.expires, now());
    return {
      id: row.id, number: row.number, version: row.version, role, content, legacy: false,
      createdAt: iso(row.issued), expiresAt: iso(row.expires), requireFace: Boolean(row.require_face),
      faceMode: provider.mode, status: current,
      ...(role === 'owner' && !summary && current === 'pending' && { token: row.token }),
      partyA: {
        ...JSON.parse(row.identity), signedAt: iso(row.issued),
        verifiedAt: row.verified == null ? null : iso(row.verified),
        ...(!summary && { signature: JSON.parse(row.signature) }),
      },
      partyB: result ? {
        ...result.identity, signedAt: iso(row.signed), verifiedAt: row.verified_b == null ? null : iso(row.verified_b),
        ...(!summary && { signature: result.signature }),
      } : null,
    };
  }

  function list(actor, legacyOwner) {
    const rows = db.prepare(issued + ' AND (v.owner = ? OR c.signer = ?)').all(actor, actor);
    const result = [];
    for (const row of rows) {
      if (row.owner === actor) result.push(present(row, 'owner', true));
      if (row.signer === actor) result.push(present(row, 'signer', true));
    }
    if (legacy && legacyOwner) {
      for (const row of db.prepare(oldQuery + ' WHERE c.owner = ?').all(legacyOwner)) {
        result.push(legacyContract(row, now(), 'owner'));
      }
    }
    const time = item => item.partyB?.signedAt || item.createdAt;
    return result.sort((a, b) => time(b).localeCompare(time(a)));
  }

  function detail(actor, legacyOwner, id) {
    const row = db.prepare(issued + ' AND v.id = ? AND (v.owner = ? OR c.signer = ?)').get(id, actor, actor);
    if (row) return present(row, row.owner === actor ? 'owner' : 'signer');
    if (legacy && legacyOwner) {
      const old = db.prepare(oldQuery + ' WHERE c.id = ? AND c.owner = ?').get(id, legacyOwner);
      if (old) return legacyContract(old, now(), 'owner');
    }
    notFound();
  }

  // 与签发使用相同的写事务。已签发时只读，否则撤销这次预览，
  // 使仍在途的旧签发在本次提交后无法写入。核对回执丢失可以重复核对。
  function resolveIssue(owner, body) {
    allowFields(body, ['draftId', 'identityVersion', 'previewId']);
    if (typeof body.previewId !== 'string' || !body.previewId) {
      throw new ApiError(400, 'PREVIEW_REQUIRED', '请提供本次签发的预览标识。');
    }
    return atomic(() => {
      const row = draftRow(owner, body.draftId);
      if (!row) notFound();
      if (row.issued != null) return { issued: true, contractId: row.id };
      checkIdentityVersion(row, body);
      if (row.preview != null && row.preview !== body.previewId) {
        throw new ApiError(409, 'PREVIEW_CHANGED', '预览已变更，本次查询未改变新预览。');
      }
      db.prepare('UPDATE hq_versions SET preview = NULL WHERE id = ?').run(row.id);
      return { issued: false, contractId: row.id };
    });
  }

  function issue(owner, body) {
    allowFields(body, ['draftId', 'identityVersion', 'previewId', 'signature']);
    const signature = JSON.stringify(validateSignature(body.signature));
    return atomic(() => {
      const row = draftRow(owner, body.draftId);
      if (!row) notFound();
      if (row.issued != null) {
        if (row.preview !== body.previewId || row.signature !== signature ||
            row.identity_version !== (body.identityVersion ?? 0)) conflict();
        return detail(owner, null, row.id);
      }
      checkIdentityVersion(row, body);
      requireA(row);
      if (!row.preview || row.preview !== body.previewId) {
        throw new ApiError(409, 'PREVIEW_REQUIRED', '请重新核对最新合同全文后再签字。');
      }
      const time = now();
      db.prepare(`UPDATE hq_versions SET token = ?, issued = ?, expires = ?, signature = ?
        WHERE id = ?`).run(newToken(), time, time + linkTtlSeconds * 1000, signature, row.id);
      return detail(owner, null, row.id);
    });
  }

  function invitation(token, readOnly = false) {
    const row = db.prepare(issued + ' AND v.token = ?').get(token);
    const old = !row && legacy && db.prepare(oldQuery + ' WHERE c.token = ?').get(token);
    if (!row && !old) throw new ApiError(404, 'INVALID_LINK', '签署链接无效，请向甲方索取正确的链接。');
    if ((row || old).expires <= now()) throw new ApiError(410, 'LINK_EXPIRED', '签署链接已过期，请联系甲方。');
    if (old && !readOnly) throw new ApiError(409, 'LEGACY', '旧版合同仅供查阅，请由甲方重新发起。');
    return old || row;
  }

  function read(token) {
    const row = invitation(token, true);
    return row.draft ? legacyContract(row, now(), 'signer') : present(row, 'signer');
  }

  function prepare(token, actor, body) {
    allowFields(body, ['identity', 'signature']);
    const submission = JSON.stringify({
      ...validateIdentity(body.identity),
      signature: validateSignature(body.signature),
    });
    return atomic(() => {
      const row = invitation(token);
      if (row.signed != null) {
        if (row.signer !== actor || row.submission !== submission) conflict();
        return { preparedId: row.prepared_id };
      }
      const prior = db.prepare('SELECT * FROM hq_prepared WHERE contract = ? AND actor = ?').get(row.id, actor);
      if (prior?.submission === submission) return { preparedId: prior.prepared_id };
      const preparedId = randomUUID();
      db.prepare(`INSERT INTO hq_prepared VALUES (?, ?, ?, ?)
        ON CONFLICT(contract, actor) DO UPDATE SET prepared_id = excluded.prepared_id,
        submission = excluded.submission`).run(row.id, actor, preparedId, submission);
      return { preparedId };
    });
  }

  // 只有已确认的乙方资料与笔迹才可进入核验。乙方凭据仅在本次事务内有效，不跨请求复用。
  function finish(token, actor, body) {
    allowFields(body, ['preparedId', 'outcome']);
    return atomic(() => {
      const row = invitation(token);
      if (row.signed != null) {
        if (row.signer !== actor || row.prepared_id !== body.preparedId) conflict();
        return present(row, 'signer');
      }
      const prepared = db.prepare('SELECT * FROM hq_prepared WHERE contract = ? AND actor = ?').get(row.id, actor);
      if (!prepared || prepared.prepared_id !== body.preparedId) {
        throw new ApiError(409, 'SIGNATURE_REQUIRED', '请乙方核对当前资料，重新手写并确认签名。');
      }
      if (row.require_face) {
        const { fingerprint } = JSON.parse(prepared.submission);
        if (provider.verify({ role: 'signer', actor, contractId: row.id, preparedId: body.preparedId,
          fingerprint, outcome: body.outcome }) !== true) faceUnavailable();
      } else if (body.outcome != null) {
        throw new ApiError(409, 'NOT_REQUIRED', '本合同无需核验。');
      }
      const time = now();
      if (time >= row.expires) throw new ApiError(410, 'LINK_EXPIRED', '签署链接已过期，请联系甲方。');
      // 已完成表按合同唯一，并由 owner 和 signer 的关联直接生成两方合同库。
      db.prepare('INSERT INTO hq_completed VALUES (?, ?, ?, ?, ?, ?)')
        .run(row.id, actor, body.preparedId, prepared.submission, time, row.require_face ? time : null);
      db.prepare('DELETE FROM hq_prepared WHERE contract = ?').run(row.id);
      return present(db.prepare(issued + ' AND v.id = ?').get(row.id), 'signer');
    });
  }

  return { close: () => db.close(), list, detail, draft, verifyA, preview, resolveIssue, issue, read, prepare, finish };
}
