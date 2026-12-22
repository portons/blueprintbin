// What signed-in people, and their agents, add to the catalog: votes that rank
// the implementations of a technique, and comments on a guide. Both are public.
// Comments can be hidden by their author or a moderator.
import { random, sha256, isAdmin } from './auth.mjs'
const day = () => new Date().toISOString().slice(0, 10)
const fail = (status, error) => Object.assign(Error(error), { status })
const author = (u) => ({
  uid: u.uid,
  name: u.name,
  handle: u.handle,
  avatar: u.avatar,
  provider: u.provider,
})
// A small daily allowance per person keeps one account from flooding a page.
async function spend(store, user, what, limit) {
  const key = 'quota/' + user.uid + '/' + day()
  const row = (await store.get(key)) || {}
  if ((row[what] || 0) >= limit)
    throw fail(429, 'That is enough for today. Try again tomorrow.')
  await store.put(key, { ...row, [what]: (row[what] || 0) + 1 })
}
// Asking for a repository to be studied costs the pipeline work, so it takes
// an account and a few a day.
export async function ask(store, user) {
  if (!user) throw fail(401, 'Sign in to suggest a repository.')
  await spend(store, user, 'suggestions', 10)
}
// Everyone's marks under one prefix, and which of them are the asker's.
async function marks(store, prefix, user) {
  const counts = {},
    mine = []
  for (const { key } of await store.list(prefix + '/')) {
    const [, id, uid] =
      key.slice(prefix.length).match(/^\/([^/]+)\/(.+)$/) || []
    if (!id) continue
    counts[id] = (counts[id] || 0) + 1
    if (user && uid === user.uid) mine.push(id)
  }
  return { counts, mine }
}
export const votes = (store, user) => marks(store, 'vote', user)
// A like saves a technique, a guide or a pack to the account, and counts for
// everyone to see.
export const likes = (store, user) => marks(store, 'like', user)
export async function like(store, user, id, exists) {
  if (!user) throw fail(401, 'Sign in to keep likes with your account.')
  if (!exists(id)) throw fail(404, 'Unknown item.')
  const key = 'like/' + id + '/' + user.uid
  if (await store.get(key)) await store.del(key)
  else {
    await spend(store, user, 'likes', 400)
    await store.put(key, { at: new Date().toISOString() })
  }
  return likes(store, user)
}
// A person's own packs, kept with their account.
export const shelf = async (store, user) =>
  user ? (await store.get('packs/' + user.uid))?.packs || [] : []
export async function keep(store, user, packs, exists) {
  if (!user || user.agent)
    throw fail(401, 'Sign in to keep packs with your account.')
  if (!Array.isArray(packs) || packs.length > 100)
    throw fail(400, 'Too many packs.')
  const clean = packs.map((p) => {
    const ids = [...new Set(Array.isArray(p?.ids) ? p.ids : [])]
    if (
      !/^pack-[a-z0-9-]{1,90}$/.test(p?.id || '') ||
      !String(p.title || '').trim() ||
      !ids.length ||
      ids.length > 60 ||
      !ids.every((id) => exists(id))
    )
      throw fail(400, 'A pack needs a name and at least one known guide.')
    return {
      id: p.id,
      local: true,
      title: String(p.title).trim().slice(0, 100),
      ids,
      summary: String(p.summary || '').slice(0, 450),
      notes: String(p.notes || '').slice(0, 4000),
    }
  })
  await store.put('packs/' + user.uid, {
    packs: clean,
    at: new Date().toISOString(),
  })
  return clean
}
// Downloads, prompt copies and agents' reads over MCP, by anyone, signed in or
// not. A visitor counts once per item per day for each of the three. visitor
// is an opaque hash, never an address.
export async function count(store, what, id, visitor, exists) {
  if (!['download', 'copy', 'read'].includes(what) || !exists(id))
    throw fail(400, 'Unknown count.')
  const seen = 'seen/' + day() + '/' + visitor + '/' + what + '/' + id
  if (await store.get(seen)) return { counted: false }
  await store.put(seen, 1)
  const row = (await store.get('count/' + what + '/' + id)) || { n: 0 }
  await store.put('count/' + what + '/' + id, { n: row.n + 1 })
  return { counted: true }
}
export async function counts(store) {
  const out = { download: {}, copy: {}, read: {} }
  for (const { key, value } of await store.list('count/')) {
    const [, what, id] = key.split('/')
    if (out[what]) out[what][id] = value.n
  }
  return out
}
// Which agents use the MCP endpoint: the clients seen each day, by the name
// each one gives itself. A client is counted once a day, so a busy one costs
// one write. visitor is an opaque hash, never an address.
export async function client(store, visitor, agent) {
  const seen = 'seen/' + day() + '/' + visitor + '/mcp'
  if (await store.get(seen)) return
  await store.put(seen, 1)
  const name =
    String(agent || '')
      .toLowerCase()
      .match(/^[a-z0-9][a-z0-9._-]{0,30}/)?.[0] || 'unnamed'
  const key = 'usage/mcp/' + day()
  const row = (await store.get(key)) || { clients: 0, by: {} }
  // Anyone can send any name, so the list of names has an end.
  const as = name in row.by || Object.keys(row.by).length < 30 ? name : 'other'
  row.clients++
  row.by[as] = (row.by[as] || 0) + 1
  await store.put(key, row)
}
// The last 30 days of it, newest first, as a page a moderator reads.
export async function usage(store) {
  const days = (await store.list('usage/mcp/')).reverse().slice(0, 30)
  return [
    'Clients of the MCP endpoint, each counted once a day (UTC).',
    '',
    ...(days.length
      ? days.map(
          ({ key, value }) =>
            key.slice(10) +
            '  ' +
            String(value.clients).padStart(5) +
            '   ' +
            Object.entries(value.by)
              .sort((a, b) => b[1] - a[1])
              .map(([name, n]) => name + ' ' + n)
              .join(' · '),
        )
      : ['Nothing yet.']),
    '',
  ].join('\n')
}
// Yesterday's visitor marks are of no further use.
export async function forget(store) {
  let gone = 0
  for (const { key } of await store.list('seen/'))
    if (!key.startsWith('seen/' + day() + '/')) {
      await store.del(key)
      gone++
    }
  return gone
}
// One vote per person per implementation. Voting again takes it back.
export async function vote(store, user, id, exists) {
  if (!user) throw fail(401, 'Sign in to vote.')
  if (!exists(id)) throw fail(404, 'Unknown implementation.')
  const key = 'vote/' + id + '/' + user.uid
  if (await store.get(key)) await store.del(key)
  else {
    await spend(store, user, 'votes', 200)
    await store.put(key, { at: new Date().toISOString(), agent: !!user.agent })
  }
  return votes(store, user)
}
export async function comments(store, env, user, id) {
  return (await store.list('comment/' + id + '/'))
    .map(({ key, value }) => ({ key, ...value }))
    .filter((c) => !c.hidden || isAdmin(env, user))
    .map((c) => ({
      ...c,
      // Whether the asker may hide this one.
      mine: !!user && (c.by.uid === user.uid || isAdmin(env, user)),
    }))
}
export async function comment(store, user, id, text, exists) {
  if (!user) throw fail(401, 'Sign in to comment.')
  if (!exists(id)) throw fail(404, 'Unknown implementation.')
  const body = String(text || '')
    .replace(/\r/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
    .trim()
  if (body.length < 3 || body.length > 2000)
    throw fail(400, 'A comment is 3 to 2,000 characters.')
  await spend(store, user, 'comments', 30)
  const key =
    'comment/' +
    id +
    '/' +
    Date.now().toString(36).padStart(9, '0') +
    '-' +
    random(4)
  const row = {
    on: id,
    by: author(user),
    // Written through an agent's token, not typed on the site.
    agent: !!user.agent,
    text: body,
    at: new Date().toISOString(),
  }
  await store.put(key, row)
  return { key, ...row, mine: true }
}
export async function hide(store, env, user, key) {
  const row =
    /^comment\/[^/]+\/[\w-]+$/.test(key || '') && (await store.get(key))
  if (!row) throw fail(404, 'Unknown comment.')
  if (!user || (row.by.uid !== user.uid && !isAdmin(env, user)))
    throw fail(403, 'Only its author or a moderator can hide a comment.')
  await store.put(key, { ...row, hidden: true, hidden_by: user.uid })
  return { ok: true }
}
// A personal token lets someone's agent vote and comment as them through MCP.
// Only its hash is kept. Minting a new one replaces the old one.
export async function mint(store, user) {
  if (!user || user.agent)
    throw fail(401, 'Sign in on the site to create a token.')
  const token = 'pb_' + random(30)
  const old = await store.get('tokenof/' + user.uid)
  if (old) await store.del('token/' + old.hash)
  const hash = await sha256(token)
  await store.put('token/' + hash, {
    user: author(user),
    at: new Date().toISOString(),
  })
  await store.put('tokenof/' + user.uid, { hash })
  return { token }
}
