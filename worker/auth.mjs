// Optional sign-in with GitHub, Google or X. Nobody has to sign in to read.
// Signing in lets a person vote, comment, mint a token for their agent, and,
// with GitHub, take their own repository out.
//
// A provider is on when its client id and secret are set as Worker secrets:
//   GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
//   X_CLIENT_ID      / X_CLIENT_SECRET
// SESSION_SECRET signs the session cookie.
//
// Only a public profile is requested and kept: id, display name, handle and
// avatar. No email, no access to anything else. Provider tokens are used once
// to read that profile and then dropped.
const enc = new TextEncoder()
const b64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const unb64 = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  )
export const random = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)))
export const sha256 = async (text) =>
  b64(await crypto.subtle.digest('SHA-256', enc.encode(text)))
async function key(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}
// payload.exp is a time in milliseconds. A token is its JSON and a signature.
export async function seal(secret, payload) {
  const body = b64(enc.encode(JSON.stringify(payload)))
  return (
    body +
    '.' +
    b64(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(body)))
  )
}
export async function open(secret, token, now = Date.now()) {
  const [body, mark] = String(token || '').split('.')
  if (!body || !mark || !secret) return null
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await key(secret),
      unb64(mark),
      enc.encode(body),
    )
    if (!ok) return null
    const payload = JSON.parse(new TextDecoder().decode(unb64(body)))
    return payload.exp > now ? payload : null
  } catch {
    return null
  }
}
const form = (o) => new URLSearchParams(o).toString()
export const providers = {
  github: {
    name: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user',
    async profile(fetch, token) {
      const r = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: 'Bearer ' + token,
          'User-Agent': 'BlueprintBin',
          Accept: 'application/vnd.github+json',
        },
      })
      if (!r.ok) throw Error('GitHub profile ' + r.status)
      const u = await r.json()
      return {
        id: String(u.id),
        name: u.name || u.login,
        handle: u.login,
        avatar: u.avatar_url || '',
      }
    },
  },
  google: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid profile',
    pkce: true,
    async profile(fetch, token) {
      const r = await fetch(
        'https://openidconnect.googleapis.com/v1/userinfo',
        {
          headers: { Authorization: 'Bearer ' + token },
        },
      )
      if (!r.ok) throw Error('Google profile ' + r.status)
      const u = await r.json()
      return {
        id: String(u.sub),
        name: u.name || 'Google user',
        handle: '',
        avatar: u.picture || '',
      }
    },
  },
  x: {
    name: 'X',
    authorize: 'https://x.com/i/oauth2/authorize',
    token: 'https://api.x.com/2/oauth2/token',
    scope: 'users.read tweet.read',
    pkce: true,
    // X wants the client id and secret as HTTP Basic credentials.
    basic: true,
    async profile(fetch, token) {
      const r = await fetch(
        'https://api.x.com/2/users/me?user.fields=profile_image_url,username,name',
        { headers: { Authorization: 'Bearer ' + token } },
      )
      if (!r.ok) throw Error('X profile ' + r.status)
      const u = (await r.json()).data
      return {
        id: String(u.id),
        name: u.name || u.username,
        handle: u.username,
        avatar: u.profile_image_url || '',
      }
    },
  },
}
const creds = (env, p) => ({
  id: env[p.toUpperCase() + '_CLIENT_ID'],
  secret: env[p.toUpperCase() + '_CLIENT_SECRET'],
})
export const enabled = (env) =>
  env.SESSION_SECRET
    ? Object.keys(providers).filter(
        (p) => creds(env, p).id && creds(env, p).secret,
      )
    : []
const cookie = (request, name) =>
  (request.headers.get('Cookie') || '')
    .split(/;\s*/)
    .map((c) => c.split('='))
    .find(([k]) => k === name)?.[1] || ''
const bake = (url, name, value, seconds) =>
  name +
  '=' +
  value +
  '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
  seconds +
  (url.protocol === 'https:' ? '; Secure' : '')
const redirect = (to, cookies = []) => {
  const h = new Headers({ Location: to })
  for (const c of cookies) h.append('Set-Cookie', c)
  return new Response(null, { status: 302, headers: h })
}
// Only ever send people back to a page of this site.
// An address from before pages had plain paths, such as /#crew, still works.
export const safe = (next) =>
  /^\/(#[\w/.-]*|[\w.-]+(\/[\w.-]+)*)?$/.test(next || '') ? next : '/'
export async function start(request, env, provider) {
  const url = new URL(request.url)
  const p = providers[provider]
  if (!p || !enabled(env).includes(provider)) return redirect('/')
  const state = random(16),
    verifier = random(48)
  const q = {
    client_id: creds(env, provider).id,
    redirect_uri: url.origin + '/api/auth/' + provider + '/callback',
    response_type: 'code',
    scope: p.scope,
    state,
  }
  if (p.pkce) {
    q.code_challenge = await sha256(verifier)
    q.code_challenge_method = 'S256'
  }
  const flow = await seal(env.SESSION_SECRET, {
    state,
    verifier,
    provider,
    next: safe(url.searchParams.get('next')),
    exp: Date.now() + 600000,
  })
  return redirect(p.authorize + '?' + form(q), [
    bake(url, 'pb_oauth', flow, 600),
  ])
}
// users: a ledger store. fetch: for the token exchange and the profile read.
export async function callback(request, env, provider, users, fetch) {
  const url = new URL(request.url)
  const p = providers[provider]
  const flow = await open(env.SESSION_SECRET, cookie(request, 'pb_oauth'))
  const done = (to, cookies = []) =>
    redirect(to, [bake(url, 'pb_oauth', '', 0), ...cookies])
  if (
    !p ||
    !flow ||
    flow.provider !== provider ||
    !url.searchParams.get('code') ||
    url.searchParams.get('state') !== flow.state
  )
    return done('/#signin-failed')
  try {
    const c = creds(env, provider)
    const r = await fetch(p.token, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        ...(p.basic
          ? { Authorization: 'Basic ' + btoa(c.id + ':' + c.secret) }
          : {}),
      },
      body: form({
        grant_type: 'authorization_code',
        code: url.searchParams.get('code'),
        redirect_uri: url.origin + '/api/auth/' + provider + '/callback',
        client_id: c.id,
        ...(p.basic ? {} : { client_secret: c.secret }),
        ...(p.pkce ? { code_verifier: flow.verifier } : {}),
      }),
    })
    const token = (await r.json()).access_token
    if (!r.ok || !token) throw Error('token exchange ' + r.status)
    const who = await p.profile(fetch, token)
    const uid = provider + ':' + who.id
    const user = {
      uid,
      provider,
      name: String(who.name).slice(0, 60),
      handle: String(who.handle).slice(0, 40),
      avatar: /^https:\/\//.test(who.avatar) ? who.avatar : '',
    }
    const known = await users.get('user/' + uid)
    await users.put('user/' + uid, {
      ...user,
      joined: known?.joined || new Date().toISOString(),
    })
    return done(flow.next, [await session(url, env, user)])
  } catch {
    return done('/#signin-failed')
  }
}
export const session = async (url, env, user) =>
  bake(
    url,
    'pb_session',
    await seal(env.SESSION_SECRET, { ...user, exp: Date.now() + 30 * 864e5 }),
    30 * 86400,
  )
export const signout = (request) =>
  bake(new URL(request.url), 'pb_session', '', 0)
// A session nearing its end is extended while its owner keeps coming back,
// so nobody is signed out in the middle of using the site.
export async function renew(request, env) {
  const s = await open(env.SESSION_SECRET, cookie(request, 'pb_session'))
  if (!s || s.exp - Date.now() > 15 * 864e5) return null
  const { exp, ...user } = s
  return session(new URL(request.url), env, user)
}
// Who is asking: a signed-in browser, or an agent holding a personal token.
export async function whoami(request, env, store) {
  const bearer = (request.headers.get('Authorization') || '').match(
    /^Bearer (pb_[\w-]{20,})$/,
  )?.[1]
  if (bearer) {
    const row = await store.get('token/' + (await sha256(bearer)))
    return row ? { ...row.user, agent: true } : null
  }
  const s = await open(env.SESSION_SECRET, cookie(request, 'pb_session'))
  if (!s) return null
  const { exp, ...user } = s
  return user
}
// "github:someone,x:someone" in BLUEPRINTBIN_ADMINS names the moderators.
export const isAdmin = (env, user) =>
  !!user &&
  String(env.BLUEPRINTBIN_ADMINS || '')
    .toLowerCase()
    .split(/[\s,]+/)
    .includes(
      (
        user.provider +
        ':' +
        (user.handle || user.uid.split(':')[1])
      ).toLowerCase(),
    )
