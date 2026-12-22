// Node side of the pipeline: a file-backed ledger, the local Codex CLI as a
// model provider, applying an accepted proposal to content/, and the
// `blueprintbin pipeline` commands.
import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import {
  root,
  content,
  dir,
  catalogFile,
  invalidate,
  picture,
} from '../lib/catalog.mjs'
import { createContext, tick, runRepo } from './run.mjs'
import { BudgetError } from './models.mjs'
import { discover, sight } from './feeds.mjs'
import { triage } from './triage.mjs'
import { refresh } from './refresh.mjs'
import { upkeep, markdown as upkeepReport } from './upkeep.mjs'
import { digest } from './digest.mjs'
import { settleProposal, illustration, implPath } from './propose.mjs'
import { removal } from './optout.mjs'
import { reporter } from './crew.mjs'
const safe = (key) =>
  key
    .split('/')
    .map((s) => s.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_'))
    .join('/')
export function fsStore(home) {
  const file = (key) => path.join(home, safe(key) + '.json')
  const walk = (d) =>
    fs.existsSync(d)
      ? fs
          .readdirSync(d, { withFileTypes: true })
          .flatMap((e) =>
            e.isDirectory()
              ? walk(path.join(d, e.name))
              : e.name.endsWith('.json')
                ? [path.join(d, e.name)]
                : [],
          )
      : []
  return {
    async get(key) {
      return fs.existsSync(file(key))
        ? JSON.parse(fs.readFileSync(file(key), 'utf8'))
        : null
    },
    async put(key, value) {
      fs.mkdirSync(path.dirname(file(key)), { recursive: true })
      const temp = file(key) + '.tmp'
      fs.writeFileSync(temp, JSON.stringify(value, null, 1))
      fs.renameSync(temp, file(key))
    },
    async del(key) {
      fs.rmSync(file(key), { force: true })
    },
    async list(prefix = '') {
      const p = safe(prefix)
      return walk(path.join(home, p.split('/')[0]))
        .map((f) =>
          path.relative(home, f).slice(0, -5).split(path.sep).join('/'),
        )
        .filter((k) => k.startsWith(p))
        .sort()
        .map((key) => ({
          key,
          value: JSON.parse(
            fs.readFileSync(path.join(home, key + '.json'), 'utf8'),
          ),
        }))
    },
  }
}
// The signed-in Codex CLI as a provider. For runs on your own machine only:
// OpenAI's terms keep ChatGPT-plan Codex sign-ins out of public automation.
export function codex() {
  return async ({ system, input, schema }) => {
    const tmp = await mkdtemp(path.join(tmpdir(), 'blueprintbin-codex-'))
    try {
      await writeFile(path.join(tmp, 'schema.json'), JSON.stringify(schema))
      await new Promise((ok, fail) => {
        const p = execFile(
          'codex',
          [
            'exec',
            '--ephemeral',
            '--skip-git-repo-check',
            '--ignore-user-config',
            '--output-schema',
            path.join(tmp, 'schema.json'),
            '-s',
            'read-only',
            '-o',
            path.join(tmp, 'answer.json'),
            '-',
          ],
          {
            cwd: tmp,
            timeout: 600000,
            maxBuffer: 8e6,
            env: { HOME: process.env.HOME, PATH: process.env.PATH },
          },
          (e, _out, err) =>
            e
              ? fail(
                  Error(
                    'Codex CLI failed: ' +
                      String(err || e.message)
                        .trim()
                        .split('\n')
                        .at(-1)
                        .slice(0, 300),
                  ),
                )
              : ok(),
        )
        p.stdin.on('error', () => {})
        p.stdin.end(system + '\n' + input)
      })
      return { text: await readFile(path.join(tmp, 'answer.json'), 'utf8') }
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }
}
// The signed-in Claude Code CLI as a provider, for runs on your own machine.
// It gets no tools and none of your settings, only the prompt and the schema.
export function claude() {
  return async ({ system, input, schema, model }) => {
    const tmp = await mkdtemp(path.join(tmpdir(), 'blueprintbin-claude-'))
    try {
      const out = await new Promise((ok, fail) => {
        const p = execFile(
          'claude',
          [
            '-p',
            '--model',
            model,
            '--system-prompt',
            system,
            '--tools',
            '',
            '--json-schema',
            JSON.stringify(schema),
            '--output-format',
            'json',
            '--setting-sources',
            '',
            '--strict-mcp-config',
            '--no-session-persistence',
          ],
          {
            cwd: tmp,
            timeout: 600000,
            maxBuffer: 8e6,
            env: {
              HOME: process.env.HOME,
              PATH: process.env.PATH,
              USER: process.env.USER,
            },
          },
          // A failed call still prints its result, which says why.
          (e, stdout, err) => {
            try {
              ok(JSON.parse(stdout))
            } catch {
              fail(
                Error(
                  'Claude CLI failed: ' +
                    String(err || e?.message || stdout)
                      .trim()
                      .split('\n')
                      .at(-1)
                      .slice(0, 300),
                ),
              )
            }
          },
        )
        p.stdin.on('error', () => {})
        p.stdin.end(input)
      })
      if (out.is_error || !out.structured_output) {
        const message =
          'Claude CLI failed: ' +
          String(out.result || out.subtype).slice(0, 300)
        if (out.api_error_status === 429) throw new BudgetError(message)
        throw Error(message)
      }
      const u = out.usage || {}
      return {
        text: JSON.stringify(out.structured_output),
        usage: {
          in:
            (u.input_tokens || 0) +
            (u.cache_creation_input_tokens || 0) +
            (u.cache_read_input_tokens || 0),
          out: u.output_tokens || 0,
        },
      }
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }
}
const has = (cmd) => {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
export function localContext(extra = {}) {
  try {
    process.loadEnvFile(path.join(root, '.env'))
  } catch {
    // no .env
  }
  const env = { ...process.env }
  const notes = []
  if (!env.BLUEPRINTBIN_GITHUB_TOKEN && !env.GITHUB_TOKEN && has('gh'))
    try {
      env.BLUEPRINTBIN_GITHUB_TOKEN = execFileSync('gh', ['auth', 'token'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      notes.push('GitHub calls use the GitHub CLI login on this machine.')
    } catch {
      // not signed in
    }
  const file = fs.existsSync(path.join(root, 'pipeline.config.json'))
    ? JSON.parse(
        fs.readFileSync(path.join(root, 'pipeline.config.json'), 'utf8'),
      )
    : {}
  const ctx = createContext({
    env,
    file,
    store: fsStore(path.join(dir, 'pipeline')),
    catalog: async () => catalogFile(),
    pictures: async (ids) =>
      ids
        .map(picture)
        .filter(Boolean)
        .map((file) => ({
          mime: mimes[path.extname(file).slice(1)],
          base64: fs.readFileSync(file).toString('base64'),
        })),
    providers: {
      ...(has('codex') && { codex: codex() }),
      ...(has('claude') && { claude: claude() }),
    },
    log: (m) => console.error('· ' + m),
    ...extra,
  })
  ctx.notes = notes
  return ctx
}
const mimes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
// Draw the picture of every published guide that has none, or of the ones
// named. Each gets its brief written into the guide and a picture beside it.
export async function illustrate(ctx, ids = []) {
  const { specs, style } = await ctx.catalog()
  const drawn = []
  for (const s of specs.filter(
    (s) => !s.thumb && (!ids.length || ids.includes(s.id)),
  )) {
    const art = await illustration(
      ctx,
      { title: s.title, guide: { mechanism: s.mechanism } },
      style,
      specs,
    )
    const file = implPath(s)
    const guide = JSON.parse(
      fs.readFileSync(path.join(content, file.slice(8)), 'utf8'),
    )
    apply({
      files: [
        {
          path: file,
          text: JSON.stringify({ ...guide, brief: art.brief }, null, 2) + '\n',
        },
        { path: file.slice(0, -4) + art.ext, base64: art.base64 },
      ],
    })
    drawn.push(s.id)
  }
  return drawn
}
// The daily check, run from this checkout: reads content/upstream.json,
// and with `write` puts the changed guides, the new state and the changelog
// lines into the working tree. Returns what upkeep returns.
export async function keep(
  ctx,
  {
    write = false,
    drafts,
    only = [],
    log = path.join(root, 'docs/site/changes.json'),
  } = {},
) {
  const file = path.join(content, 'upstream.json')
  const state = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : {}
  const result = await upkeep(ctx, { state, drafts, only })
  if (write) {
    apply(result)
    if (result.entries.length) {
      fs.writeFileSync(
        log,
        JSON.stringify(
          [...result.entries, ...JSON.parse(fs.readFileSync(log, 'utf8'))],
          null,
          2,
        ) + '\n',
      )
    }
  }
  return result
}
// One issue on the repository holds what the daily check needs a person
// for, and is open only while there is something. needed: whether there is.
// With nothing left the open issue is closed, and the next time something
// comes up a new one opens.
export async function report(ctx, body, needed = true) {
  if (!ctx.cfg.repo || !ctx.cfg.keys.github) return null
  const [issue] = await ctx.gh.issues(ctx.cfg.repo, 'guide-upkeep')
  if (issue)
    return ctx.gh.api('repos/' + ctx.cfg.repo + '/issues/' + issue.number, {
      method: 'PATCH',
      body: needed ? { body } : { body, state: 'closed' },
    })
  if (!needed) return null
  return ctx.gh.api('repos/' + ctx.cfg.repo + '/issues', {
    method: 'POST',
    body: {
      title: 'Daily guide check',
      body,
      labels: ['guide-upkeep'],
    },
  })
}
// Write an accepted proposal into the working tree.
export function apply(proposal) {
  for (const f of proposal.files) {
    if (!f.path.startsWith('content/') || f.path.includes('..'))
      throw Error('Refusing to write outside content/: ' + f.path)
    const target = path.join(content, f.path.slice(8))
    if (f.delete) {
      fs.rmSync(target, { force: true })
      // Drop folders the removal left empty.
      for (
        let d = path.dirname(target);
        d.startsWith(content + path.sep) &&
        fs.existsSync(d) &&
        !fs.readdirSync(d).length;
        d = path.dirname(d)
      )
        fs.rmdirSync(d)
      continue
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(
      target,
      f.base64 != null ? Buffer.from(f.base64, 'base64') : f.text,
    )
  }
  invalidate()
}
const help = `blueprintbin pipeline status                      what is queued, waiting and spent
blueprintbin pipeline doctor                      check keys, models and GitHub access
blueprintbin pipeline run <owner/repo>            take one repository end to end
blueprintbin pipeline suggest <owner/repo> [--x <post url> --likes <n>]   queue a repository, with the post that got it noticed
blueprintbin pipeline import <survey.json>        queue a list of surveyed leads, with their hints
blueprintbin pipeline tick [--stages a,b,c] [--maps n] [--drafts n]   discover, triage, map, draft, sync, refresh under today's caps
blueprintbin pipeline discover [feed ...]         run the feeds only
blueprintbin pipeline refresh                     compare cited files with upstream, as proposals
blueprintbin pipeline upkeep [owner/repo ...] [--write yes] [--drafts n] [--report file]   the daily check: bring every guide up to date with its repository, in place
blueprintbin pipeline crew <agent> start|step|finish [--text "..."] [--ok no] [--file run.json]   from a workflow: tell the crew page what its agent is doing
blueprintbin pipeline illustrate [guide id ...]   draw the picture of every guide that has none
blueprintbin pipeline review                      proposals waiting for you
blueprintbin pipeline show <id>                   one proposal with its report
blueprintbin pipeline accept <id>                 write it into content/
blueprintbin pipeline reject <id> --reason shallow|wrong|duplicate|not-notable
blueprintbin pipeline remove <owner/repo> [--reason "..."]   propose removing a repository and never proposing it again`
export async function cli(args) {
  const [cmd, ...rest] = args
  const flag = (n) => {
    const i = rest.indexOf('--' + n)
    return i >= 0 ? rest[i + 1] : ''
  }
  const words = rest.filter(
    (a, i) => !a.startsWith('--') && !rest[i - 1]?.startsWith('--'),
  )
  const out = (o) =>
    console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 2))
  if (!cmd || cmd === 'help') return out(help)
  const ctx = localContext()
  for (const n of ctx.notes) console.error('· ' + n)
  const proposal = async (id) => {
    const p = await ctx.store.get('prop/' + id)
    if (!p) throw Error('Unknown proposal. Run: blueprintbin pipeline review')
    return p
  }
  switch (cmd) {
    case 'status':
    case 'digest':
      return out((await digest(ctx)).markdown)
    case 'doctor': {
      const lines = []
      const ok = (good, text) => lines.push((good ? '✓ ' : '✗ ') + text)
      try {
        const me = await ctx.gh.api('rate_limit')
        ok(
          true,
          'GitHub API: ' +
            me.resources.core.remaining +
            ' of ' +
            me.resources.core.limit +
            ' requests left this hour' +
            (ctx.cfg.keys.github ? '' : ' (no token)'),
        )
      } catch (e) {
        ok(false, 'GitHub API: ' + e.message)
      }
      const reach = await ctx.models
        .reach()
        .catch((e) => ({ error: e.message }))
      for (const stage of Object.keys(ctx.cfg.models)) {
        let pick
        try {
          pick = ctx.models.pick(stage)
        } catch (e) {
          if (stage === 'illustrate')
            lines.push('· illustrate: off, ' + e.message)
          else ok(false, stage + ': ' + e.message)
          continue
        }
        const ids = reach[pick.provider]
        const known = Array.isArray(ids)
          ? ids.includes(pick.model.split('@')[0])
          : null
        ok(
          known !== false && typeof ids !== 'string',
          stage +
            ' → ' +
            pick.provider +
            (pick.model ? ':' + pick.model : '') +
            (ctx.cfg.models[stage].startsWith(pick.provider + ':') ||
            ctx.cfg.force
              ? ''
              : ' (fallback, wanted ' + ctx.cfg.models[stage] + ')') +
            (known === false
              ? ' · this key cannot see that model id'
              : typeof ids === 'string'
                ? ' · key rejected: ' + ids
                : known
                  ? ' · model id confirmed'
                  : ''),
        )
      }
      for (const [name, key] of [
        ['X feed and traction lookups', 'x'],
        ['Reddit feed', 'reddit'],
      ])
        lines.push(
          (ctx.cfg.keys[key] ? '✓ ' : '· ') +
            name +
            (ctx.cfg.keys[key] ? ': key set' : ': off, no key'),
        )
      lines.push(
        ctx.cfg.repo
          ? '✓ Proposals open pull requests on ' + ctx.cfg.repo
          : '· No repository set: proposals wait on this machine (blueprintbin pipeline review, or the Review tab)',
      )
      return out(lines.join('\n'))
    }
    case 'run': {
      if (!words[0])
        throw Error('Usage: blueprintbin pipeline run <owner/repo>')
      const r = await runRepo(
        ctx,
        words[0].replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, ''),
        { most: Number(flag('most')) || 2 },
      )
      return out(
        [
          r.repo + ': ' + r.state + (r.reason ? ' (' + r.reason + ')' : ''),
          ...(r.subsystems || []).map(
            (s) =>
              '  ' +
              s.notability +
              '/10 ' +
              s.title +
              ' · ' +
              s.verdict.replace('_', ' ') +
              (s.reason ? ' · ' + s.reason : ''),
          ),
          ...r.proposals.map(
            (p) =>
              'Proposed: ' + p.title + '\n  blueprintbin pipeline show ' + p.id,
          ),
          ...(r.backlog || []).map(
            (b) => 'Backlog: ' + b.title + ' · ' + b.reason,
          ),
        ].join('\n'),
      )
    }
    case 'suggest':
      if (!words[0])
        throw Error('Usage: blueprintbin pipeline suggest <owner/repo>')
      // --x <post url> --likes <n> records the post that made it worth a look.
      await sight(ctx, {
        repo: words[0],
        feed: 'suggestion',
        url: 'https://github.com/' + words[0],
        note: flag('note') || 'suggested locally',
        evidence: flag('x')
          ? {
              type: 'x',
              value: Number(flag('likes')) || 0,
              url: flag('x'),
              note: 'supplied with the suggestion',
            }
          : { type: 'vouched', url: '', note: 'a maintainer on this machine' },
      })
      return out('Queued ' + words[0] + '.')
    case 'import': {
      // A survey file: { candidates: [{ repo, technique_id, technique, category, where, why, quality }] }
      if (!words[0])
        throw Error('Usage: blueprintbin pipeline import <survey.json>')
      const { candidates } = JSON.parse(
        fs.readFileSync(path.resolve(words[0]), 'utf8'),
      )
      let added = 0
      for (const c of candidates) {
        if (!/^[A-Za-z0-9-]+\/[\w.-]+$/.test(c.repo || '')) continue
        if (
          await sight(ctx, {
            repo: c.repo,
            feed: 'survey',
            url: 'https://github.com/' + c.repo,
            note: String(c.technique || '').slice(0, 120),
            hint: {
              technique: String(c.technique_id || ''),
              goal: String(c.goal_id || ''),
              variant: String(c.variant || '').slice(0, 120),
              title: String(c.technique || '').slice(0, 120),
              category: String(c.category || ''),
              where: (c.where || [])
                .map((w) => String(w).slice(0, 200))
                .slice(0, 6),
              why: String(c.why || '').slice(0, 300),
              quality: Math.max(0, Math.min(5, Number(c.quality) || 0)),
            },
            // A survey that already checked traction is a curated source, and
            // the posts it found are kept as proof for the reviewer.
            evidences: [
              ...(c.traction?.tier
                ? [
                    {
                      type: 'curated',
                      url: '',
                      note:
                        'a traction-checked survey (' + c.traction.tier + ')',
                    },
                  ]
                : []),
              ...(c.traction?.evidence || []).flatMap((e) =>
                e.type === 'x_post'
                  ? [
                      {
                        type: 'x',
                        value: Number(e.likes) || 0,
                        url: String(e.url),
                        note: String(e.note || '').slice(0, 80),
                      },
                    ]
                  : e.type === 'hacker_news'
                    ? [
                        {
                          type: 'hn',
                          value: Number(e.points) || 0,
                          url: String(e.url),
                        },
                      ]
                    : [],
              ),
            ],
          })
        )
          added++
      }
      return out(
        candidates.length +
          ' leads read, ' +
          added +
          ' repositories new to the ledger.',
      )
    }
    case 'discover':
      return out(await discover(ctx, words.length ? words : undefined))
    case 'triage':
      return out(await triage(ctx, Number(flag('limit')) || undefined))
    case 'tick':
      return out(
        await tick(ctx, {
          stages: flag('stages') ? flag('stages').split(',') : undefined,
          maps: Number(flag('maps')) || undefined,
          drafts: Number(flag('drafts')) || undefined,
        }),
      )
    case 'refresh':
      return out(
        await refresh(
          ctx,
          Number(flag('limit')) || 20,
          flag('force') === 'yes' ? 0 : 24,
        ),
      )
    // One line from a workflow about its agent, for the crew page.
    case 'crew': {
      const [agent, event] = words
      const crew = reporter()
      const file = flag('file')
      const more =
        file && fs.existsSync(path.resolve(file))
          ? JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))
          : {}
      const ok =
        event === 'start'
          ? await crew.start(agent, flag('text'))
          : event === 'step'
            ? (await crew.say(agent, flag('text')), await crew.flush(), true)
            : await crew.finish(agent, {
                ...more,
                ok: flag('ok') !== 'no',
                ...(flag('summary') ? { summary: flag('summary') } : {}),
                ...(flag('ok') === 'no'
                  ? { error: flag('error') || more.error || '' }
                  : {}),
              })
      return out(
        crew.on
          ? ok
            ? 'Reported.'
            : 'Not reported.'
          : 'Not on GitHub Actions: nothing to report.',
      )
    }
    case 'upkeep': {
      // On GitHub Actions the Night Watch says what it is doing as it goes.
      const crew = reporter()
      ctx.say = (_agent, text, about) => crew.say('watch', text, about)
      const result = await keep(ctx, {
        write: flag('write') === 'yes',
        drafts: flag('drafts') === '' ? undefined : Number(flag('drafts')),
        only: words,
      })
      await crew.flush()
      const text = upkeepReport(result.report)
      if (flag('report')) fs.writeFileSync(path.resolve(flag('report')), text)
      // What the run came to, for the workflow's last word to the crew page.
      if (flag('crew')) {
        const r = result.report
        const n = (k) => r[k].length
        fs.writeFileSync(
          path.resolve(flag('crew')),
          JSON.stringify({
            summary:
              'Checked ' +
              r.guides +
              ' guides in ' +
              r.repos +
              ' repositories: ' +
              ([
                n('rewritten') && n('rewritten') + ' rewritten',
                n('repinned') && n('repinned') + ' moved to a newer revision',
                n('flagged') && n('flagged') + ' flagged',
                n('cleared') && n('cleared') + ' cleared',
                r.removed && "one repository removed at its owner's request",
              ]
                .filter(Boolean)
                .join(', ') || 'all up to date') +
              '.' +
              (r.stopped ? ' Stopped early: ' + r.stopped : ''),
            touched: [...r.rewritten, ...r.repinned, ...r.flagged].map((g) => ({
              id: g.id,
              title: g.name,
              cause: g.cause,
            })),
          }),
        )
      }
      // The standing issue is for the whole catalog, written with the run.
      if (flag('write') === 'yes' && flag('issue') === 'yes' && !words.length)
        await report(
          ctx,
          text,
          result.report.attention.some((x) => x.person),
        ).catch((e) =>
          console.error('· The issue was not updated: ' + e.message),
        )
      return out(
        text +
          (flag('write') === 'yes'
            ? ''
            : '\nNothing was written. Add --write yes to change content/.'),
      )
    }
    case 'illustrate': {
      const drawn = await illustrate(ctx, words)
      return out(
        drawn.length
          ? 'Drew ' + drawn.length + ' picture(s): ' + drawn.join(', ')
          : 'Every guide named already has a picture.',
      )
    }
    case 'review': {
      const open = (await ctx.store.list('prop/'))
        .map((x) => x.value)
        .filter((p) => p.state === 'open')
      return out(
        open.length
          ? open
              .map(
                (p) =>
                  p.id +
                  '\n  ' +
                  p.title +
                  (p.score != null
                    ? ' · ' +
                      Math.round(p.score * 100) +
                      '% of claims supported'
                    : ''),
              )
              .join('\n')
          : 'Nothing is waiting for review.',
      )
    }
    case 'show': {
      const p = await proposal(words[0])
      return out(
        [
          '# ' + p.title,
          p.kind + ' · ' + p.state,
          p.body,
          '## Files',
          ...p.files.map(
            (f) =>
              (f.delete ? '- delete ' : '- ') +
              f.path +
              (f.base64 != null ? ' (image)' : ''),
          ),
          flag('files') === 'yes'
            ? p.files
                .filter((f) => f.text)
                .map((f) => '### ' + f.path + '\n' + f.text)
                .join('\n')
            : 'Add --files yes to print them.',
        ].join('\n\n'),
      )
    }
    case 'accept': {
      const p = await proposal(words[0])
      if (p.state !== 'open') throw Error('Already ' + p.state + '.')
      if (p.pr)
        throw Error('This proposal is a pull request. Merge it at ' + p.pr.url)
      apply(p)
      await settleProposal(ctx, p.id, 'merged')
      return out(
        'Applied ' +
          p.files.length +
          ' file change(s) to content/. Review with git diff.',
      )
    }
    case 'reject': {
      const p = await proposal(words[0])
      if (p.state !== 'open') throw Error('Already ' + p.state + '.')
      await settleProposal(ctx, p.id, 'rejected', flag('reason') || 'closed')
      return out('Rejected.')
    }
    case 'remove': {
      if (!words[0])
        throw Error('Usage: blueprintbin pipeline remove <owner/repo>')
      const p = await removal(
        ctx,
        words[0],
        flag('reason') || 'Requested by the repository owner.',
      )
      return out(
        'Proposed: ' +
          p.title +
          '\n  blueprintbin pipeline show ' +
          p.id +
          '\n  blueprintbin pipeline accept ' +
          p.id,
      )
    }
    default:
      return out(help)
  }
}
