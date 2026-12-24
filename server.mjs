import http from 'node:http'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  library,
  save,
  resolveItem,
  markdown,
  prompt,
  search,
  primaries,
  catalogFile,
  siteConfig,
  miss,
  picture,
  content,
  root,
  slug,
} from './lib/catalog.mjs'
import { inspect, generate, excerpts } from './lib/research.mjs'
import { interfaceIcons } from './lib/icons.mjs'
import { docsFile } from './lib/docs.mjs'
import { changelog } from './lib/changelog.mjs'
let icons
const assets = {
  '/': ['public/index.html', 'text/html'],
  '/format.mjs': ['lib/format.mjs', 'text/javascript'],
  '/ui.js': ['public/ui.js', 'text/javascript'],
  '/docs.js': ['public/docs.js', 'text/javascript'],
  '/changelog.js': ['public/changelog.js', 'text/javascript'],
  '/crew.js': ['public/crew.js', 'text/javascript'],
  '/find.js': ['public/find.js', 'text/javascript'],
  '/morph.js': ['public/morph.js', 'text/javascript'],
  '/style.css': ['public/style.css', 'text/css'],
  '/icon.svg': ['public/icon.svg', 'image/svg+xml'],
  '/favicon.ico': ['public/favicon.ico', 'image/x-icon'],
  '/apple-touch-icon.png': ['public/apple-touch-icon.png', 'image/png'],
  '/icon-192.png': ['public/icon-192.png', 'image/png'],
  '/icon-512.png': ['public/icon-512.png', 'image/png'],
  '/manifest.webmanifest': [
    'public/manifest.webmanifest',
    'application/manifest+json',
  ],
  '/inter.woff2': [
    'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
    'font/woff2',
  ],
  '/display.woff2': [
    'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
    'font/woff2',
  ],
}
const valid = (s, n = 100) =>
  typeof s === 'string' && s.trim().length > 0 && s.length <= n
const fail = (m) => {
  throw Error(m)
}
let working = false
export function server() {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://github.com https://avatars.githubusercontent.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    res.setHeader('Cache-Control', 'no-store')
    const send = (v, status = 200, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
      res.end(typeof v === 'string' ? v : JSON.stringify(v))
    }
    try {
      const host = req.headers.host
      if (
        !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return send({ error: 'Local access only' }, 403)
      const url = new URL(req.url, 'http://' + host),
        route = url.pathname,
        q = url.searchParams
      if (req.method === 'GET') {
        const thumb = route.match(/^\/thumbs\/([a-z0-9-]+)\.(jpg|png|webp)$/)
        if (thumb) {
          library()
          const image = picture(thumb[1])
          if (!image || !image.endsWith('.' + thumb[2]))
            return send({ error: 'Thumbnail missing' }, 404)
          res.writeHead(200, {
            'Content-Type': 'image/' + (thumb[2] === 'jpg' ? 'jpeg' : thumb[2]),
            'Cache-Control': 'private,max-age=3600',
          })
          return res.end(fs.readFileSync(image))
        }
        if (route === '/icons.js') {
          res.setHeader('Cache-Control', 'private,max-age=3600')
          return send((icons ||= interfaceIcons()), 200, 'text/javascript')
        }
        if (route === '/docs.json') return send(docsFile())
        if (route === '/changelog.json') return send(changelog())
        if (route === '/config.js')
          return send(
            'window.BLUEPRINTBIN = ' + JSON.stringify(siteConfig()),
            200,
            'text/javascript',
          )
        if (Object.hasOwn(assets, route)) {
          let [path, type] = assets[route]
          if (route.endsWith('.woff2'))
            res.setHeader('Cache-Control', 'private,max-age=3600')
          const bytes = fs.readFileSync(join(root, path))
          res.writeHead(200, { 'Content-Type': type })
          return res.end(bytes)
        }
        const db = library(true)
        if (route === '/api/library') return send(db)
        // The whole published catalog in one file. The hosted pipeline and
        // the static site read this.
        if (route === '/catalog.json') return send(catalogFile())
        if (route === '/api/source') {
          const s = db.specs.find((x) => x.id === q.get('id'))
          if (!s) return send({ error: 'Unknown item' }, 404)
          return send({ ranges: await excerpts(s) })
        }
        if (route === '/api/search')
          return send(
            search(
              primaries(db).filter((s) => !s.preview),
              q.get('q') || '',
            ),
          )
        const match = route.match(/^\/(specs|prompts)\/([\w-]+)\.md$/)
        if (match) {
          const s = resolveItem(db, match[2])
          if (!s) return send({ error: 'Unknown item' }, 404)
          return send(
            match[1] === 'specs'
              ? markdown(s, db)
              : prompt(
                  s,
                  db,
                  q.get('mode') || 'Research',
                  q.get('target') || '',
                ),
            200,
            'text/markdown',
          )
        }
        // Every page is the one document, which reads its address.
        if (!route.startsWith('/api/') && !/\.\w+$/.test(route)) {
          res.writeHead(200, { 'Content-Type': 'text/html' })
          return res.end(fs.readFileSync(join(root, 'public/index.html')))
        }
        return send({ error: 'Unknown path' }, 404)
      }
      if (
        req.method !== 'POST' ||
        req.headers['content-type'] !== 'application/json'
      )
        return send({ error: 'JSON required' }, 415)
      let raw = ''
      for await (const b of req) {
        raw += b
        if (raw.length > 50000) fail('Request too large')
      }
      const db = library(true)
      const data = JSON.parse(raw)
      const { id, title, ids } = data
      const item = resolveItem(db, id)
      if (route === '/api/miss') {
        miss(data.q)
        return send({ ok: true })
      }
      if (route === '/api/inspect') {
        if (!valid(data.input, 220))
          fail('Enter a repository or search phrase.')
        return send(await inspect(data.input, data.focus, data.live))
      }
      if (route === '/api/generate') {
        if (working) fail('Another analysis is in progress.')
        working = true
        try {
          return send(await generate(data))
        } finally {
          working = false
        }
      }
      if (route === '/api/like' && item) {
        db.likes = db.likes.includes(id)
          ? db.likes.filter((x) => x !== id)
          : [...db.likes, id]
      } else if (route === '/api/download' && item) {
        db.counts[id] = (db.counts[id] || 0) + 1
        save(db)
        return send({ markdown: markdown(item, db), count: db.counts[id] })
      } else if (route === '/api/proposal') {
        // Accept or turn away one pipeline proposal.
        const { localContext, apply } = await import('./pipeline/node.mjs')
        const { settleProposal } = await import('./pipeline/propose.mjs')
        const ctx = localContext({ log: () => {} })
        const p = await ctx.store.get('prop/' + String(id))
        if (!p || p.state !== 'open') fail('That proposal is no longer open.')
        if (data.action === 'accept') {
          if (p.pr) fail('This proposal is a pull request. Merge it on GitHub.')
          apply(p)
          await settleProposal(ctx, p.id, 'merged')
        } else if (
          data.action === 'reject' &&
          ['shallow', 'wrong', 'duplicate', 'not-notable', 'closed'].includes(
            data.reason,
          )
        )
          await settleProposal(ctx, p.id, 'rejected', data.reason)
        else fail('Unknown action')
        return send({ ok: true })
      } else if (route === '/api/pack') {
        if (
          !valid(title) ||
          !Array.isArray(ids) ||
          !ids.length ||
          !ids.every((a) =>
            [...db.techniques, ...db.specs].some(
              (x) => x.id === a && !x.preview,
            ),
          )
        )
          fail('Choose a name and at least one subsystem.')
        if (id && (!item?.ids || !item.local))
          fail('Duplicate a starter pack to edit it.')
        const pack = {
          id: id || 'pack-' + slug(title) + '-' + randomUUID().slice(0, 7),
          local: true,
          title: title.trim(),
          ids: [...new Set(ids)],
          summary: String(data.summary || '').slice(0, 450),
          notes: String(data.notes || '').slice(0, 4000),
        }
        db.packs = [pack, ...db.packs.filter((s) => s.id !== pack.id)]
        save(db)
        return send(pack)
      } else if (route === '/api/remove' && item?.local) {
        if (!item.ids && db.packs.some((p) => p.ids.includes(id)))
          fail('Remove this subsystem from its packs first.')
        db[item.ids ? 'packs' : 'specs'] = db[
          item.ids ? 'packs' : 'specs'
        ].filter((s) => s.id !== id)
        db.likes = db.likes.filter((x) => x !== id)
        delete db.counts[id]
        if (item.repo && !db.specs.some((s) => s.repo === item.repo))
          db.watches = db.watches.filter((w) => w.repo !== item.repo)
      } else if (route === '/api/watch' && item?.repo) {
        if (![0, 1, 24].includes(data.hours)) fail('Invalid interval')
        db.watches = db.watches.filter((w) => w.repo !== item.repo)
        if (data.hours)
          db.watches.push({ repo: item.repo, hours: data.hours, sha: item.sha })
      } else return send({ error: 'Unknown action' }, 404)
      save(db)
      return send({ ok: true })
    } catch (e) {
      send(
        {
          error: e.message + (e.cause?.message ? ' · ' + e.cause.message : ''),
        },
        400,
      )
    }
  })
}
export async function checkWatched() {
  for (const w of library().watches) {
    if (Date.now() - (w.checked || 0) < w.hours * 3600000) continue
    let result
    try {
      const scan = await inspect(w.repo, '', true)
      result = {
        latest: scan.sha,
        groups: scan.groups.map((g) => g.title),
        error: null,
      }
    } catch (e) {
      result = { error: e.message }
    }
    const db = library(true),
      current = db.watches.find((x) => x.repo === w.repo)
    if (current) {
      Object.assign(current, result, { checked: Date.now() })
      save(db)
    }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4317)
  server().listen(port, '127.0.0.1', () =>
    console.log('Blueprint Bin  http://127.0.0.1:' + port),
  )
  let checking = false
  const run = async () => {
    if (!checking) {
      checking = true
      try {
        await checkWatched()
      } finally {
        checking = false
      }
    }
  }
  run()
  setInterval(run, 120000).unref()
}
