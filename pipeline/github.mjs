// A thin GitHub client on fetch. Works without a token at 60 requests an hour;
// the pipeline expects BLUEPRINTBIN_GITHUB_TOKEN for anything beyond one repo.
const enc = encodeURIComponent
const path = (p) => p.split('/').map(enc).join('/')
export class GitHubError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}
export function github({ token = '', fetch = globalThis.fetch } = {}) {
  const headers = {
    'User-Agent': 'BlueprintBin-pipeline',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  }
  async function api(route, init = {}) {
    const r = await fetch('https://api.github.com/' + route, {
      ...init,
      signal: AbortSignal.timeout(30000),
      headers: { ...headers, ...init.headers },
      body: init.body ? JSON.stringify(init.body) : undefined,
    })
    if (!r.ok) {
      const limited =
        r.status === 429 ||
        (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')
      throw new GitHubError(
        limited
          ? 'GitHub rate limit reached' +
              (token ? '' : '. Set BLUEPRINTBIN_GITHUB_TOKEN') +
              '.'
          : 'GitHub ' + r.status + ' for ' + route.split('?')[0],
        limited ? 429 : r.status,
      )
    }
    return r.status === 204 ? null : r.json()
  }
  // File text at a pinned revision. raw.githubusercontent.com does not count
  // against the API limit. limit: the most characters a model can be handed.
  async function raw(repo, sha, file, limit = 410000) {
    const r = await fetch(
      'https://raw.githubusercontent.com/' +
        repo +
        '/' +
        sha +
        '/' +
        path(file),
      { signal: AbortSignal.timeout(20000) },
    )
    if (!r.ok) throw new GitHubError('Unable to read ' + file, r.status)
    const text = await r.text()
    if (text.includes('\u0000') || text.length > limit)
      throw new GitHubError(file + ' is not readable source text', 415)
    return text
  }
  return {
    api,
    raw,
    repo: (name) => api('repos/' + name),
    head: async (name, ref) =>
      (await api('repos/' + name + '/commits/' + enc(ref))).sha,
    tree: async (name, sha) => {
      const t = await api(
        'repos/' + name + '/git/trees/' + sha + '?recursive=1',
      )
      return {
        truncated: !!t.truncated,
        files: t.tree
          .filter((x) => x.type === 'blob' && x.mode !== '120000')
          .map((x) => ({ path: x.path, size: x.size, sha: x.sha })),
      }
    },
    // Blob id of one path on a branch, or null when the path is gone.
    blob: async (name, file, ref) => {
      try {
        const c = await api(
          'repos/' + name + '/contents/' + path(file) + '?ref=' + enc(ref),
        )
        return Array.isArray(c) ? null : c.sha
      } catch (e) {
        if (e.status === 404) return null
        throw e
      }
    },
    readme: async (name) => {
      try {
        const r = await api('repos/' + name + '/readme')
        return r.encoding === 'base64'
          ? new TextDecoder().decode(
              Uint8Array.from(atob(r.content.replace(/\s/g, '')), (c) =>
                c.charCodeAt(0),
              ),
            )
          : ''
      } catch (e) {
        if (e.status === 404) return ''
        throw e
      }
    },
    search: async (q, per = 30) =>
      (
        await api(
          'search/repositories?per_page=' +
            per +
            '&sort=updated&order=desc&q=' +
            enc(q),
        )
      ).items,
    ownerRepos: (owner) =>
      api('users/' + enc(owner) + '/repos?sort=pushed&per_page=12&type=owner'),
    issues: (name, label) =>
      api(
        'repos/' + name + '/issues?state=open&per_page=50&labels=' + enc(label),
      ),
    // One commit on a new branch holding `files`, then a pull request.
    // files: [{ path, text }] or [{ path, base64 }]
    async pullRequest(name, { base, branch, title, body, files, labels = [] }) {
      const root = 'repos/' + name
      const tip = (await api(root + '/git/ref/heads/' + enc(base))).object.sha
      const parent = await api(root + '/git/commits/' + tip)
      const entries = []
      for (const f of files) {
        const blob = await api(root + '/git/blobs', {
          method: 'POST',
          body:
            f.base64 != null
              ? { content: f.base64, encoding: 'base64' }
              : { content: f.text, encoding: 'utf-8' },
        })
        entries.push({
          path: f.path,
          mode: '100644',
          type: 'blob',
          sha: blob.sha,
        })
      }
      const tree = await api(root + '/git/trees', {
        method: 'POST',
        body: { base_tree: parent.tree.sha, tree: entries },
      })
      const commit = await api(root + '/git/commits', {
        method: 'POST',
        body: { message: title, tree: tree.sha, parents: [tip] },
      })
      await api(root + '/git/refs', {
        method: 'POST',
        body: { ref: 'refs/heads/' + branch, sha: commit.sha },
      })
      const pr = await api(root + '/pulls', {
        method: 'POST',
        body: { title, body, head: branch, base },
      })
      if (labels.length)
        await api(root + '/issues/' + pr.number + '/labels', {
          method: 'POST',
          body: { labels },
        }).catch(() => {})
      return { number: pr.number, url: pr.html_url }
    },
    pull: (name, number) => api('repos/' + name + '/pulls/' + number),
  }
}
// owner/name out of any GitHub URL in a piece of text.
const reserved =
  /^(topics|features|sponsors|orgs|marketplace|about|collections|trending|search|settings|apps|login|join|pricing|explore|notifications|issues|pulls|site|security|customer-stories|enterprise|readme|events)$/i
export function repoLinks(text) {
  const found = new Map()
  for (const m of String(text || '').matchAll(
    /github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})/g,
  )) {
    const name = m[2].replace(/\.git$/, '').replace(/[.,)]+$/, '')
    if (!name || name.startsWith('.') || reserved.test(m[1])) continue
    const key = (m[1] + '/' + name).toLowerCase()
    if (!found.has(key)) found.set(key, m[1] + '/' + name)
  }
  return [...found.values()]
}
