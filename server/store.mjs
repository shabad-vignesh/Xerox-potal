import { mkdirSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const DAY = 24 * 60 * 60 * 1000
export const randomToken = () => randomBytes(24).toString('base64url')

export function openStore(dataDir, now) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dataDir, 'print.sqlite'))
  // Keep bytes and metadata in one transaction. A request deletion cannot
  // leave orphaned files behind. No uploads live under the static web root.
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA journal_mode = DELETE;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE,
      password TEXT,
      token TEXT NOT NULL UNIQUE,
      demoUntil INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY,
      shop TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      shop TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      customer TEXT NOT NULL,
      color TEXT NOT NULL CHECK (color IN ('bw','color')),
      copies INTEGER NOT NULL CHECK (copies BETWEEN 1 AND 99),
      pages TEXT NOT NULL,
      notes TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','printing','completed')),
      createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shop_queue ON requests(shop,createdAt);
    CREATE INDEX IF NOT EXISTS expiry ON requests(createdAt);
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      request TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      pageCount INTEGER NOT NULL,
      bytes BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS request_files ON files(request);
  `)

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  function insertRequest(shop, {customer, color, copies, pages, notes, status, createdAt, files}) {
    const id = randomUUID()
    db.prepare('INSERT INTO requests VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, shop, customer, color, copies, pages, notes, status, createdAt)
    const insert = db.prepare('INSERT INTO files VALUES (?,?,?,?,?,?)')
    for (const file of files) {
      insert.run(randomUUID(), id, file.name, file.type, file.pageCount ?? 1, file.buffer)
    }
    return id
  }

  const owned = 'shop = ? AND createdAt > ?'
  const credentials = (shop) => [shop, now() - DAY]
  const findShop = db.prepare('SELECT id, name, email, token, demoUntil FROM shops WHERE id = ?')
  const findSession = db.prepare(`
    SELECT s.id, s.name, s.email, s.token, s.demoUntil
    FROM sessions a JOIN shops s ON s.id=a.shop
    WHERE a.digest=? AND a.expires>? AND (s.demoUntil IS NULL OR s.demoUntil>?)
  `)

  return {
    close: () => db.close(),
    createShop({name, email = null, password = null, samples = null}) {
      return transaction(() => {
        const id = randomUUID()
        const success = db.prepare(`
          INSERT INTO shops VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING
        `).run(id, name, email, password, randomToken(), samples ? now() + DAY : null)
        if (!success.changes) return null
        for (const request of samples ?? []) {
          insertRequest(id, {...request, createdAt: Date.parse(request.createdAt)})
        }
        return findShop.get(id)
      })
    },
    login: (email) => db.prepare('SELECT * FROM shops WHERE email=?').get(email),
    session: (digest) => findSession.get(digest, now(), now()),
    issueSession(digest, shop, expires) {
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest, shop, expires)
    },
    logout(digest) {
      db.prepare('DELETE FROM sessions WHERE digest=?').run(digest)
    },
    removeDemo(shop) {
      db.prepare('DELETE FROM shops WHERE id=? AND demoUntil IS NOT NULL').run(shop)
    },
    rename(shop, name) {
      db.prepare('UPDATE shops SET name=? WHERE id=?').run(name, shop)
      return findShop.get(shop)
    },
    resetLink(shop) {
      db.prepare('UPDATE shops SET token=? WHERE id=?').run(randomToken(), shop)
      return findShop.get(shop)
    },
    byToken(token) {
      return db.prepare(`
        SELECT id, name FROM shops WHERE token=? AND (demoUntil IS NULL OR demoUntil>?)
      `).get(token, now())
    },
    submit(shop, request) {
      return transaction(() => insertRequest(shop, {...request, status: 'pending', createdAt: now()}))
    },
    queue(shop) {
      const fileList = db.prepare(`
        SELECT id, name, type, pageCount, length(bytes) AS size FROM files WHERE request=? ORDER BY rowid
      `)
      return db.prepare(`
        SELECT id, customer, color, copies, pages, notes, status, createdAt
        FROM requests WHERE ${owned} ORDER BY createdAt DESC, rowid DESC
      `).all(...credentials(shop)).map(row => ({
        ...row, createdAt: new Date(row.createdAt).toISOString(), files: fileList.all(row.id)
      }))
    },
    setStatus(shop, request, status) {
      return db.prepare(`UPDATE requests SET status=? WHERE id=? AND ${owned}`)
        .run(status, request, ...credentials(shop)).changes
    },
    removeRequest(shop, request) {
      return db.prepare(`DELETE FROM requests WHERE id=? AND ${owned}`)
        .run(request, ...credentials(shop)).changes
    },
    file(shop, file) {
      return db.prepare(`
        SELECT f.name, f.type, f.bytes FROM files f JOIN requests r ON r.id=f.request
        WHERE f.id=? AND ${owned}
      `).get(file, ...credentials(shop))
    },
    removeFile(shop, file) {
      return transaction(() => {
        const row = db.prepare(`
          DELETE FROM files WHERE id=? AND request IN
            (SELECT id FROM requests WHERE ${owned}) RETURNING request
        `).get(file, ...credentials(shop))
        if (!row) return false
        db.prepare(`
          DELETE FROM requests WHERE id=? AND shop=? AND NOT EXISTS
            (SELECT 1 FROM files WHERE request=?)
        `).run(row.request, shop, row.request)
        return true
      })
    },
    purge() {
      return transaction(() => {
        const current = now()
        db.prepare('DELETE FROM sessions WHERE expires<=?').run(current)
        db.prepare('DELETE FROM shops WHERE demoUntil<=?').run(current)
        const removed = db.prepare('DELETE FROM requests WHERE createdAt<=? RETURNING shop').all(current - DAY)
        return new Set(removed.map(row => row.shop))
      })
    },
  }
}
