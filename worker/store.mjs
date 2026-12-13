// The ledger on Cloudflare D1: one table of key → JSON documents.
const table =
  'CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, v TEXT NOT NULL, t INTEGER NOT NULL)'
export function d1Store(db) {
  let ready
  const init = () => (ready ||= db.prepare(table).run())
  return {
    async get(key) {
      await init()
      const v = await db
        .prepare('SELECT v FROM docs WHERE k = ?1')
        .bind(key)
        .first('v')
      return v == null ? null : JSON.parse(v)
    },
    async put(key, value) {
      await init()
      await db
        .prepare(
          'INSERT INTO docs (k, v, t) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = ?2, t = ?3',
        )
        .bind(key, JSON.stringify(value), Date.now())
        .run()
    },
    async del(key) {
      await init()
      await db.prepare('DELETE FROM docs WHERE k = ?1').bind(key).run()
    },
    async list(prefix = '') {
      await init()
      const { results } = await db
        .prepare('SELECT k, v FROM docs WHERE k >= ?1 AND k < ?2 ORDER BY k')
        .bind(prefix, prefix + '￿')
        .all()
      return results.map((r) => ({ key: r.k, value: JSON.parse(r.v) }))
    },
    // True when this caller now holds the named lease. Stops two scheduled
    // runs from working the same queue at once.
    async lease(name, ms) {
      await init()
      const now = Date.now()
      const r = await db
        .prepare(
          "INSERT INTO docs (k, v, t) VALUES (?1, '{}', ?2) ON CONFLICT(k) DO UPDATE SET t = ?2 WHERE docs.t < ?3",
        )
        .bind('lock/' + name, now + ms, now)
        .run()
      return r.meta.changes > 0
    },
    async release(name) {
      await db
        .prepare('DELETE FROM docs WHERE k = ?1')
        .bind('lock/' + name)
        .run()
    },
  }
}
