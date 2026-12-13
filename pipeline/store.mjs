// The ledger is a small key → JSON document store. Three backings share this
// shape: memory (tests), files (local runs) and D1 (the Cloudflare Worker).
//
//   repo/<owner>/<name>          a candidate repository and where it stands
//   sub/<owner>/<name>/<slug>    one subsystem found in it, with its draft
//   prop/<id>                    a proposal waiting for a human
//   feed/<name>                  feed cursors and snapshots
//   budget/<yyyy-mm-dd>          tokens and calls spent that day
//   demand/<term>                searches that found nothing
//   watch/<implementation id>    last upstream check of a published guide
//   stats/feeds                  how each feed's candidates fared
export function memoryStore(seed = {}) {
  const rows = new Map(Object.entries(seed))
  return {
    async get(key) {
      return rows.has(key) ? structuredClone(rows.get(key)) : null
    },
    async put(key, value) {
      rows.set(key, structuredClone(value))
    },
    async del(key) {
      rows.delete(key)
    },
    async list(prefix = '') {
      return [...rows]
        .filter(([k]) => k.startsWith(prefix))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => ({ key, value: structuredClone(value) }))
    },
  }
}
export const repoKey = (repo) => 'repo/' + repo.toLowerCase()
export const subKey = (repo, slug) => 'sub/' + repo.toLowerCase() + '/' + slug
export const day = (now) => new Date(now).toISOString().slice(0, 10)
// Read, change, write. The pipeline has one writer at a time by design.
export async function update(store, key, change, initial = {}) {
  const row = (await store.get(key)) ?? initial
  const next = (await change(row)) ?? row
  await store.put(key, next)
  return next
}
