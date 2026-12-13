#!/usr/bin/env node
import {
  library,
  search,
  resolveItem,
  markdown,
  prompt,
  licensed,
  miss,
} from './lib/catalog.mjs'
import { inspect, generate } from './lib/research.mjs'
const [cmd, ...args] = process.argv.slice(2),
  db = library()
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
      'partsbin goals [--json]\npartsbin search "river" [--license MIT|permissive] [--json]\npartsbin inspect <id>\npartsbin prompt <id> --mode Research|Implement|Improve [--target Rust]\npartsbin packs | pack <id>\npartsbin compare <id> <id>\npartsbin research <repo-or-query> [--focus "water"] [--live] [--select 1] [--ai]\npartsbin pipeline help',
    )
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
