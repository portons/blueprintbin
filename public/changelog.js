// The Changelog page: everything added to or removed from Blueprint Bin, by
// day, newest first. The list itself is built by lib/changelog.mjs.
//
// A day is a divider with its date, then one block per part (Catalog, Site,
// MCP…), each with its lines in the same order: added, changed, fixed,
// removed. Days come a few to a page, and a long list of guides comes a
// page at a time too.
//
//   log    { complete, entries } from /changelog.json
//   area   the part being shown, or '' for all of them
//   page   which page of days, from 0
//   h      { e, ic, button } from the interface: escape, icon, button
//   ctx    { has(id): is it in the catalog now, repo, hosted }
export const DAYS = 7
export const NAMES = 20
const day = (date) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const words = {
  added: 'Added',
  changed: 'Changed',
  fixed: 'Fixed',
  removed: 'Removed',
}
const order = Object.keys(words)
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
const kind = (k) => `<span class="kind ${k}">${words[k]}</span>`
// A written line may name a command or a tool in backticks.
const inline = (text, h) => h.e(text).replace(/`([^`]+)`/g, '<code>$1</code>')
// A written line with what it names turned into links: a guide still in the
// catalog opens on the site, anything else on GitHub.
function linked(x, h, ctx) {
  let out = inline(x.text, h)
  const made = []
  for (const l of x.links || []) {
    const name = h.e(l.title || '')
    const to =
      l.id && ctx.has(l.id)
        ? `<a href="/${h.e(l.id)}">`
        : /^https:\/\/github\.com\//.test(l.url || '')
          ? `<a target="_blank" rel="noreferrer" href="${h.e(l.url)}">`
          : ''
    if (!name || !to || !out.includes(name)) continue
    out = out.replace(name, '\u0000' + made.length + '\u0000')
    made.push(to + name + '</a>')
  }
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => made[i])
}
// The commit that made a change, as a small link at the end of its line.
const commit = (x, h, ctx) =>
  x.sha && ctx.repo
    ? `<a class="sha" target="_blank" rel="noreferrer" href="https://github.com/${h.e(ctx.repo)}/commit/${h.e(x.sha)}" title="The commit that made this change">${h.ic('git-commit-horizontal')}${h.e(x.sha.slice(0, 7))}</a>`
    : ''
const areas = ['Catalog', 'Site', 'MCP', 'CLI', 'Pipeline', 'Docs']
const icons = {
  Catalog: 'library',
  Site: 'monitor',
  MCP: 'plug',
  CLI: 'terminal',
  Pipeline: 'workflow',
  Docs: 'book-open',
}
// Previous and next around a line that says where the reader is.
const pager = (
  action,
  at,
  size,
  total,
  noun,
  h,
  names = ['Previous', 'Next'],
) =>
  total <= size
    ? ''
    : `<div class="pager"><button type="button" data-a="${action}" data-id="-1" ${at ? '' : 'disabled'}>${h.ic('chevron-left')}${names[0]}</button><span>${at * size + 1}–${Math.min(total, (at + 1) * size)} of ${total}${noun}</span><button type="button" data-a="${action}" data-id="1" ${(at + 1) * size < total ? '' : 'disabled'}>${names[1]}${h.ic('chevron-right')}</button></div>`
// One kind of thing that entered or left the catalog on one day, as a list
// that folds away when it is long and turns its own pages.
function batch(list, what, k, h, ctx) {
  if (!list.length) return ''
  const names = list
    .map((x, i) => {
      // Only what is still in the catalog has a page to open.
      const name =
        k === 'added' && ctx.has(x.id)
          ? `<a href="/${h.e(x.id)}" title="${h.e(x.title)}">${h.e(x.title)}</a>`
          : `<span title="${h.e(x.title)}">${h.e(x.title)}</span>`
      return `<li ${i < NAMES ? '' : 'hidden'}>${name}${x.repo ? `<small><a target="_blank" rel="noreferrer" href="https://github.com/${h.e(x.repo)}">${h.e(x.repo)}</a></small>` : ''}${commit(x, h, ctx)}</li>`
    })
    .join('')
  // A removal is what a reader comes here to find, so it is never folded.
  return `<details class="batch" data-size="${NAMES}" ${k === 'removed' || list.length <= 12 ? 'open' : ''}><summary>${kind(k)}<strong>${plural(list.length, what)}</strong>${h.ic('chevron-down')}</summary><ul class="names">${names}</ul>${pager('lognames', 0, NAMES, list.length, '', h)}</details>`
}
export function view(log, area, page, h, ctx) {
  const shown = log.entries.filter((x) => !area || x.area === area)
  const days = [...new Set(shown.map((x) => x.date))]
  const at = Math.min(page, Math.max(0, Math.ceil(days.length / DAYS) - 1))
  const chips = [
    '',
    ...areas.filter((a) => log.entries.some((x) => x.area === a)),
  ]
    .map((a) =>
      h.button(
        'logarea',
        a || 'All',
        a ? icons[a] : 'layout-grid',
        a,
        a === area ? 'on' : '',
      ),
    )
    .join('')
  const body = days
    .slice(at * DAYS, (at + 1) * DAYS)
    .map((d) => {
      const today = shown.filter((x) => x.date === d)
      const of = (what, k) =>
        today.filter((x) => x.what === what && x.kind === k)
      const sum = ['guide', 'technique', 'pack']
        .flatMap((what) => [
          of(what, 'added').length
            ? '+' + plural(of(what, 'added').length, what)
            : '',
          of(what, 'removed').length
            ? '−' + plural(of(what, 'removed').length, what)
            : '',
        ])
        .filter(Boolean)
        .join(' · ')
      // A technique that arrives or leaves with a guide is counted above and
      // told by its guide.
      const alone = (k) => {
        const with_ = new Set(of('guide', k).map((x) => x.technique))
        return of('technique', k).filter((x) => !with_.has(x.id))
      }
      const parts = areas
        .filter((a) => today.some((x) => x.area === a))
        .map((a) => {
          const rows = today
            .filter((x) => x.area === a && !x.what)
            .sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind))
            .map(
              (x) =>
                `<li>${kind(x.kind)}<p>${linked(x, h, ctx)}${commit(x, h, ctx)}</p></li>`,
            )
            .join('')
          const lists =
            a === 'Catalog'
              ? batch(of('guide', 'removed'), 'guide', 'removed', h, ctx) +
                batch(alone('removed'), 'technique', 'removed', h, ctx) +
                batch(of('pack', 'removed'), 'pack', 'removed', h, ctx) +
                batch(of('guide', 'added'), 'guide', 'added', h, ctx) +
                batch(alone('added'), 'technique', 'added', h, ctx) +
                batch(of('pack', 'added'), 'pack', 'added', h, ctx)
              : ''
          return `<div class="part"><h3>${h.ic(icons[a])}${a}</h3><div>${lists}${rows ? `<ul class="logrows">${rows}</ul>` : ''}</div></div>`
        })
        .join('')
      return `<section class="day"><div class="dayhead"><h2>${day(d)}</h2>${sum ? `<span class="count">${sum}</span>` : ''}</div>${parts}</section>`
    })
    .join('')
  const more = [
    ctx.repo
      ? `<a class="link inline" target="_blank" rel="noreferrer" href="https://github.com/${h.e(ctx.repo)}/commits/main">Every commit on GitHub</a>`
      : '',
    ctx.hosted
      ? '<a class="link inline" target="_blank" href="/changelog.md">Read it as Markdown</a>'
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return `<div class="wrap log"><div class="subhead"><div><h1>Changelog</h1><p>Everything added to or removed from Blueprint Bin, newest first. Guides, techniques and packs are listed on the day they were published or taken out.</p></div></div>
 <div class="tools"><div class="filters">${chips}</div></div>
 ${log.complete ? '' : `<p class="note">${h.ic('info')}<span>This copy has no repository history to read, so guides, techniques and packs are not listed here.</span></p>`}
 ${body}
 ${pager('logdays', at, DAYS, days.length, ' days', h, ['Newer', 'Older'])}
 ${more ? `<p class="fine foot">${more}</p>` : ''}</div>`
}
