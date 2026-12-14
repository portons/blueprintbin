// The Changelog page: everything added to or removed from Blueprint Bin, by
// day, newest first. The list itself is built by lib/changelog.mjs.
//
//   log    { complete, entries } from /changelog.json
//   area   the part being shown, or '' for all of them
//   h      { e, ic, button } from the interface: escape, icon, button
//   ctx    { has(id): is it in the catalog now, repo, hosted }
const day = (date) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const words = {
  added: 'Added',
  removed: 'Removed',
  changed: 'Changed',
  fixed: 'Fixed',
}
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
const kind = (k) => `<span class="kind ${k}">${words[k]}</span>`
// A written line may name a command or a tool in backticks.
const inline = (text, h) => h.e(text).replace(/`([^`]+)`/g, '<code>$1</code>')
const areas = ['Catalog', 'Site', 'MCP', 'CLI', 'Pipeline', 'Docs']
const icons = {
  Catalog: 'library',
  Site: 'monitor',
  MCP: 'plug',
  CLI: 'terminal',
  Pipeline: 'workflow',
  Docs: 'book-open',
}
// One kind of thing that entered or left the catalog on one day, as a list
// that folds away when it is long.
function batch(list, what, k, born, h, ctx) {
  if (!list.length) return ''
  const names = list
    .map((x) => {
      // Only what is still in the catalog has a page to open.
      const name =
        k === 'added' && ctx.has(x.id)
          ? `<a href="#${h.e(x.id)}">${h.e(x.title)}</a>`
          : `<span>${h.e(x.title)}</span>`
      return `<li>${name}${x.repo ? `<small>${h.e(x.repo)}</small>` : ''}${born.has(x.technique) ? '<span class="tag">New technique</span>' : ''}</li>`
    })
    .join('')
  // A removal is what a reader comes here to find, so it is never folded.
  return `<details class="batch" ${k === 'removed' || list.length <= 12 ? 'open' : ''}><summary>${kind(k)}<span class="tag">Catalog</span><strong>${plural(list.length, what)}</strong>${h.ic('chevron-down')}</summary><ul class="names">${names}</ul></details>`
}
export function view(log, area, h, ctx) {
  const shown = log.entries.filter((x) => !area || x.area === area)
  const days = [...new Set(shown.map((x) => x.date))]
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
      // A technique that arrives or leaves with a guide is told on the guide.
      const born = new Set(of('technique', 'added').map((x) => x.id))
      const alone = (k) => {
        const with_ = new Set(of('guide', k).map((x) => x.technique))
        return of('technique', k).filter((x) => !with_.has(x.id))
      }
      const none = new Set()
      return `<section class="day"><div class="dayhead"><h2>${day(d)}</h2>${sum ? `<span class="count">${sum}</span>` : ''}</div>
 <ul class="logrows">${today
   .filter((x) => !x.what)
   .map(
     (x) =>
       `<li>${kind(x.kind)}<span class="tag">${h.e(x.area)}</span><p>${inline(x.text, h)}</p></li>`,
   )
   .join('')}</ul>
 ${batch(of('guide', 'removed'), 'guide', 'removed', none, h, ctx)}${batch(alone('removed'), 'technique', 'removed', none, h, ctx)}${batch(of('pack', 'removed'), 'pack', 'removed', none, h, ctx)}${batch(of('pack', 'added'), 'pack', 'added', none, h, ctx)}${batch(alone('added'), 'technique', 'added', none, h, ctx)}${batch(of('guide', 'added'), 'guide', 'added', born, h, ctx)}</section>`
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
 ${more ? `<p class="fine foot">${more}</p>` : ''}</div>`
}
