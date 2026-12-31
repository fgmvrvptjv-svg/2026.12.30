import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ApiError, validateDraft, validateSubmission } from './validation.js';
import { faceUnavailable } from './face.js';

const iso = time => new Date(time).toISOString();
const verificationTtl = 5 * 60 * 1000;
export const newToken = () => randomBytes(32).toString('base64url');

export function openStore({ dbPath, now, linkTtlSeconds, provider }) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, token TEXT UNIQUE NOT NULL,
      series TEXT NOT NULL, version INTEGER NOT NULL, draft TEXT NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL, UNIQUE(series, version)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS contracts_by_owner ON contracts(owner);
    CREATE TABLE IF NOT EXISTS verifications (
      contract TEXT REFERENCES contracts(id), session TEXT, mode TEXT NOT NULL,
      verified INTEGER NOT NULL, PRIMARY KEY(contract, session)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS signatures (
      contract TEXT PRIMARY KEY REFERENCES contracts(id), result TEXT NOT NULL
    ) STRICT;
  `);

  // 在一次短事务内分配版本或检查签署条件并插入唯一记录。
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

  const projection = 'SELECT c.*, s.result FROM contracts c LEFT JOIN signatures s ON s.contract = c.id';

  function verification(row, session, time) {
    if (!session || provider.mode === 'off') return null;
    const receipt = db.prepare(`SELECT verified FROM verifications WHERE contract = ? AND session = ?
      AND mode = ? AND verified > ? AND verified <= ?`).get(
      row.id, session, provider.mode, time - verificationTtl, time);
    return receipt ? iso(receipt.verified) : null;
  }

  function present(row, time, session) {
    const result = row.result ? JSON.parse(row.result) : null;
    return {
      ...JSON.parse(row.draft),
      id: row.id,
      version: row.version,
      createdAt: iso(row.created),
      expiresAt: iso(row.expires),
      status: result ? 'signed' : row.expires <= time ? 'expired' : 'pending',
      faceMode: provider.mode,
      verified: Boolean(result ? result.verifiedAt : verification(row, session, time)),
      result,
    };
  }

  // 仅甲方记录包含可重新复制链接的凭据。
  function forOwner(row, time) {
    return { ...present(row, time), token: row.token };
  }

  function find(token, time) {
    const row = db.prepare(projection + ' WHERE c.token = ?').get(token);
    if (!row) throw new ApiError(404, 'INVALID_LINK', '签署链接无效，请向甲方索取正确的链接。');
    if (row.expires <= time) throw new ApiError(410, 'LINK_EXPIRED', '签署链接已过期，请联系甲方。');
    return row;
  }

  return {
    close: () => db.close(),

    list(owner) {
      const time = now();
      return db.prepare(projection + ' WHERE c.owner = ? ORDER BY c.rowid DESC')
        .all(owner).map(row => forOwner(row, time));
    },

    issue(owner, body) {
      const draft = validateDraft(body);
      return atomic(() => {
        const id = randomUUID();
        const time = now();
        let series = id;
        let version = 1;
        if (body.previousId) {
          const previous = db.prepare('SELECT series FROM contracts WHERE id = ? AND owner = ?')
            .get(body.previousId, owner);
          if (!previous) throw new ApiError(404, 'NOT_FOUND', '未找到当前甲方的原合同。');
          series = previous.series;
          version = db.prepare('SELECT MAX(version) + 1 AS next FROM contracts WHERE series = ?')
            .get(series).next;
        }
        db.prepare(`INSERT INTO contracts (id, owner, token, series, version, draft, created, expires)
                    VALUES (?,?,?,?,?,?,?,?)`)
          .run(id, owner, newToken(), series, version, JSON.stringify(draft), time, time + linkTtlSeconds * 1000);
        return forOwner(db.prepare(projection + ' WHERE c.id = ?').get(id), time);
      });
    },

    read(token, session) {
      const time = now();
      return present(find(token, time), time, session);
    },

    verify(token, session, body) {
      const time = now();
      const row = find(token, time);
      if (row.result) throw new ApiError(409, 'SIGNED', '合同已签署，请刷新查看结果。');
      if (!JSON.parse(row.draft).requireFace) {
        throw new ApiError(409, 'NOT_REQUIRED', '本合同无需核验，请直接手写签名。');
      }
      // 重新核验时先撤销旧凭据，即使本次核验失败也不恢复。
      db.prepare('DELETE FROM verifications WHERE (contract = ? AND session = ?) OR verified <= ?')
        .run(row.id, session, time - verificationTtl);
      if (provider.verify({ contractId: row.id, session, body }) !== true) faceUnavailable();
      db.prepare('INSERT INTO verifications (contract, session, mode, verified) VALUES (?,?,?,?)')
        .run(row.id, session, provider.mode, time);
      return { verified: true };
    },

    sign(token, session, body) {
      const submission = validateSubmission(body);
      return atomic(() => {
        const time = now();
        const row = find(token, time);
        if (row.result) return present(row, time, session);
        let verifiedAt = null;
        if (JSON.parse(row.draft).requireFace) {
          if (provider.mode === 'off') faceUnavailable();
          verifiedAt = verification(row, session, time);
          if (!verifiedAt) {
            throw new ApiError(403, 'FACE_REQUIRED', '人脸核验未通过或已过期，请重新核验。');
          }
        }
        row.result = JSON.stringify({ ...submission, signedAt: iso(time), verifiedAt });
        db.prepare('INSERT INTO signatures (contract, result) VALUES (?, ?)').run(row.id, row.result);
        db.prepare('DELETE FROM verifications WHERE contract = ?').run(row.id);
        return present(row, time, session);
      });
    },
  };
}
