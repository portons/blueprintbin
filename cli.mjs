#!/usr/bin/env node
import {
  library,
  search,
  resolveItem,
  markdown,
  prompt,
  licensed,
  miss,
  content,
  root,
} from './lib/catalog.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { inspect, generate } from './lib/research.mjs'
const [cmd, ...args] = process.argv.slice(2)
// `check` and `new` read the content folder themselves, so that a file that
// does not parse is reported, not thrown.
const db = ['check', 'new', 'pipeline'].includes(cmd) ? null : library()
// A token for reading public repositories: the environment's, or the GitHub
// CLI's login on this machine.
function token() {
  if (process.env.BLUEPRINTBIN_GITHUB_TOKEN || process.env.GITHUB_TOKEN)
    return process.env.BLUEPRINTBIN_GITHUB_TOKEN || process.env.GITHUB_TOKEN
  try {
    return execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}
// A path as the person would type it from here.
const shown = (f) => {
  const rel = path.relative(process.cwd(), f)
  return rel.startsWith('..') ? f : rel
}
const git = (...a) =>
  execFileSync('/usr/bin/env', ['git', '-C', root, ...a], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
function option(n) {
  let i = args.indexOf('--' + n)
  return i >= 0 ? args[i + 1] : ''
}
function need(id) {
  const s = resolveItem(db, id)
  if (!s) throw Error('Unknown ID. Run search or packs first.')
  return s
}
const json = args.includes('--json')
const print = (o) =>
  console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 2))
try {
  if (cmd === 'pipeline') {
    await (await import('./pipeline/node.mjs')).cli(args)
  } else if (cmd === 'check') {
    // What a reviewer would otherwise check by hand. See lib/check.mjs.
    const { check, text, markdown } = await import('./lib/check.mjs')
    const { github } = await import('./pipeline/github.mjs')
    const valued = ['--changes', '--report', '--base']
    const named = args.filter(
      (a, i) => !a.startsWith('--') && !valued.includes(args[i - 1]),
    )
    // An id or a path names what to check.
    let only = named.map((a) => {
      if (a.includes('/')) return a.replace(/^\.\//, '')
      const [technique, ...rest] = a.split('--')
      return (
        'content/techniques/' +
        technique +
        (rest.length
          ? '/implementations/' + rest.join('--') + '.json'
          : '/technique.json')
      )
    })
    let changes = only.map((p) => ({ status: 'modified', path: p }))
    if (option('changes'))
      // status<TAB>path, one per line, as GitHub lists a pull request's files.
      changes = fs
        .readFileSync(option('changes'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => ({
          status: l.split('\t')[0],
          path: l.split('\t').slice(1).join('\t'),
        }))
    else if (args.includes('--changed')) {
      // Everything that differs from where this branch left the main line,
      // committed or not.
      const ref =
        option('base') ||
        ['origin/main', 'main'].find((r) => {
          try {
            return git('rev-parse', '--verify', '--quiet', r)
          } catch {
            return false
          }
        })
      if (!ref)
        throw Error('No main branch to compare with. Name one: --base <ref>.')
      const from = git('merge-base', ref, 'HEAD').trim()
      const word = { A: 'added', D: 'removed' }
      changes = [
        ...git('diff', '--name-status', '--no-renames', from)
          .split('\n')
          .filter(Boolean)
          .map((l) => ({
            status: word[l[0]] || 'modified',
            path: l.split('\t')[1],
          })),
        ...git('ls-files', '--others', '--exclude-standard')
          .split('\n')
          .filter(Boolean)
          .map((p) => ({ status: 'added', path: p })),
      ]
    }
    if (option('changes') || args.includes('--changed')) {
      only = changes
        .filter((c) => c.status !== 'removed' && c.path.startsWith('content/'))
        .map((c) => c.path)
      // Nothing under content/ changed: say so, and check nothing upstream.
      if (!only.length) only = ['content/.nothing']
    }
    const live = args.includes('--live')
    const result = await check({
      base: content,
      only,
      live,
      fix: args.includes('--fix'),
      gh: live ? github({ token: token() }) : null,
    })
    if (option('report'))
      fs.writeFileSync(
        option('report'),
        markdown(result, {
          changes,
          repo: process.env.BLUEPRINTBIN_PR_REPO || '',
          sha: process.env.BLUEPRINTBIN_PR_SHA || '',
        }) + '\n',
      )
    print(
      json
        ? {
            ...result,
            items: undefined,
            selected: result.selected.map(({ spec, guide, full, ...i }) => i),
          }
        : text(result),
    )
    if (
      result.problems.length ||
      result.selected.some((i) => i.problems.length)
    )
      process.exitCode = 1
  } else if (cmd === 'new') {
    const { scaffold } = await import('./lib/scaffold.mjs')
    const { github } = await import('./pipeline/github.mjs')
    const made = await scaffold({
      base: content,
      gh: github({ token: token() }),
      repo: args.find(
        (a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'),
      ),
      technique: option('technique'),
      variant: option('variant'),
      goal: option('goal'),
      title: option('title'),
      category: option('category'),
    })
    print(
      [
        'Started ' +
          made.id +
          ' from ' +
          made.repo +
          ' at ' +
          made.sha.slice(0, 7) +
          ' (' +
          made.stars +
          ' stars).',
        ...made.created.map((f) => '  ' + shown(f)),
        '',
        '1. Write every section marked TODO, in your own words. No upstream code.',
        '2. Cite at least two line ranges that show what the guide describes.',
        '3. node cli.mjs check ' + made.id + ' --live --fix',
        '   It compares the citations with the repository and writes files, blobs and the license.',
        '4. Optional: put a picture next to the file, with the same name and .jpg.',
        '5. Open a pull request. Say where people noticed the repository.',
      ].join('\n'),
    )
  } else if (cmd === 'goals') {
    // Goals, then the techniques under each, with how many guides each has.
    const rows = db.goals.map((g) => ({
      id: g.id,
      goal: g.title,
      techniques: g.techniques.map((t) => ({
        id: t.id,
        title: t.title,
        guides:
          db.techniques.find((x) => x.id === t.id)?.implementations.length || 0,
      })),
    }))
    print(
      json
        ? rows
        : rows
            .map(
              (g) =>
                g.goal +
                '\n' +
                g.techniques
                  .map(
                    (t) =>
                      '  ' +
                      (t.guides ? t.guides + ' ' : '· ') +
                      t.id +
                      '  ·  ' +
                      t.title,
                  )
                  .join('\n'),
            )
            .join('\n\n'),
    )
  } else if (cmd === 'search' || cmd === 'packs') {
    const words = args.filter(
      (a, i) => !a.startsWith('--') && args[i - 1] !== '--license',
    )
    const list = search(
      cmd === 'search'
        ? db.specs.filter((s) => licensed(option('license'), s.license))
        : db.packs,
      words.join(' '),
    )
    if (cmd === 'search' && !list.length && words.length) miss(words.join(' '))
    print(
      json
        ? list
        : list
            .map((s) =>
              [
                s.id,
                s.variant && s.variant !== s.title
                  ? s.title + ' · ' + s.variant
                  : s.title,
                s.repo || s.ids.length + ' guides',
              ].join('  ·  '),
            )
            .join('\n'),
    )
  } else if (['inspect', 'prompt', 'pack', 'compare'].includes(cmd)) {
    const items = (
      cmd === 'compare' ? args.filter((a) => !a.startsWith('--')) : [args[0]]
    ).map(need)
    print(
      json
        ? items
        : items
            .map((s) =>
              cmd === 'prompt'
                ? prompt(s, db, option('mode') || 'Research', option('target'))
                : markdown(s, db),
            )
            .join('\n\n---\n\n'),
    )
  } else if (cmd === 'research') {
    const scan = await inspect(
      args[0],
      option('focus'),
      args.includes('--live') || !!option('select'),
    )
    if (!option('select'))
      print(
        json
          ? scan
          : [
              ...(scan.matches || []).map((s) => s.id),
              ...(scan.groups || []).map(
                (g, i) => i + 1 + '. ' + g.title + ' (' + g.count + ' files)',
              ),
              ...(scan.repos || []).map((r) => r.name),
              scan.warning || '',
            ].join('\n'),
      )
    else {
      if (!scan.groups) throw Error('Select a repository to scan first.')
      const s = await generate({
        key: scan.key,
        index: Number(option('select')) - 1,
        focus: option('focus'),
        ai: args.includes('--ai'),
      })
      print(json ? s : markdown(s, db))
    }
  } else
    print(
      'blueprintbin goals [--json]\nblueprintbin new owner/repo --technique <id> [--variant "…"] [--goal <id> --title "…" --category <one>]   start a guide by hand\nblueprintbin check [id or path …] [--changed] [--base <ref>] [--live] [--fix]   what a reviewer would check by hand\nblueprintbin search "river" [--license MIT|permissive] [--json]\nblueprintbin inspect <id>\nblueprintbin prompt <id> --mode Research|Implement|Improve [--target Rust]\nblueprintbin packs | pack <id>\nblueprintbin compare <id> <id>\nblueprintbin research <repo-or-query> [--focus "water"] [--live] [--select 1] [--ai]\nblueprintbin pipeline help',
    )
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
