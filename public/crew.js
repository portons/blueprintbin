// The Crew page and the small crew widget that sits on every page: the
// automated jobs that keep Blueprint Bin going, each as an agent with a face,
// what it is doing right now, what it did last and when it works next.
//
//   data   what /api/agents answers, built by worker/crew.mjs
//   h      { e, ic } from the interface: escape, icon
//   ctx    { has(id): is that guide in the catalog now }
//
// The page is painted in parts, and a part is only touched when its text
// changed, so a card that is mid-animation or open stays as it is.
//
// The icons the roster names, listed here so the build ships their drawings:
// 'radar' 'book-open-text' 'scan-search' 'palette' 'moon-star'
// 'clipboard-check' 'rocket' 'notebook-pen' 'bot'
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
// "4 min", "3 h", "2 days": how far apart two moments are.
export function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 45) return 'moments'
  if (s < 3570) return Math.max(1, Math.round(s / 60)) + ' min'
  if (s < 84600) return Math.round(s / 3600) + ' h'
  return plural(Math.round(s / 86400), 'day')
}
const ago = (iso, now) => {
  const t = span(now - Date.parse(iso))
  return t === 'moments' ? 'just now' : t + ' ago'
}
const within = (iso, now) => {
  const t = span(Date.parse(iso) - now)
  return t === 'moments' ? 'any moment' : 'in ' + t
}
// A stopwatch for a run in progress: "42s", "3m 07s", "1h 12m".
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return s + 's'
  if (s < 3600)
    return Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's'
  return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm'
}
const hour = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const face = (a, h) =>
  `<span class="face" style="--hue:${Number(a?.hue) || 150}">${h.ic(a?.icon || 'bot')}</span>`
const words = {
  running: 'Working',
  idle: 'On duty',
  failed: 'Problem',
  new: 'Standing by',
}
// What a run touched, as a list of whole names: a guide on the site, or a
// pull request on GitHub, with the upstream commits that caused it beside
// it. Names the summary already says, and links, are left out. Past six,
// the rest wait behind "+N more".
//   said   the summary shown above the list
//   key    a name for the list, so it stays open across repaints
const SHOWN = 6
function touched(list, said, key, h, ctx) {
  const rest = (list || []).filter((t) => !String(said || '').includes(t.title))
  if (!rest.length) return ''
  const row = (t) => {
    const name =
      t.id && ctx.has(t.id)
        ? `<a href="/${h.e(t.id)}">${h.e(t.title)}</a>`
        : t.url
          ? `<a target="_blank" rel="noreferrer" href="${h.e(t.url)}">${h.e(t.title)}</a>`
          : `<span>${h.e(t.title)}</span>`
    return `<li>${name}${t.cause ? `<a class="why" target="_blank" rel="noreferrer" href="${h.e(t.cause)}" title="The upstream commits that caused this">${h.ic('git-compare')}what changed</a>` : ''}</li>`
  }
  const more = rest.slice(SHOWN)
  return `<div class="touched" data-count="${rest.length}"><ul>${rest.slice(0, SHOWN).map(row).join('')}</ul>${
    more.length
      ? `<details data-keep="more-${h.e(key)}"><summary>+${more.length} more</summary><ul>${more.map(row).join('')}</ul></details>`
      : ''
  }</div>`
}
// A line of text with what it names turned into links: a guide that is in
// the catalog opens on the site, a repository or a pull request on GitHub.
//   refs   [{ title, id?, url? }], each linked where the text says its title
export function rich(text, refs, h, ctx) {
  let out = h.e(text)
  const made = []
  for (const r of refs || []) {
    const name = h.e(r?.title || '')
    const to =
      r?.id && ctx.has(r.id)
        ? `<a href="/${h.e(r.id)}">`
        : r?.url
          ? `<a target="_blank" rel="noreferrer" href="${h.e(r.url)}">`
          : ''
    if (!name || !to || !out.includes(name)) continue
    // A mark stands in until every name is found, so no link lands inside
    // another.
    out = out.replace(name, '\u0000' + made.length + '\u0000')
    made.push(to + name + '</a>')
  }
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => made[i])
}
// What one line of a run is about.
const about = (s) => [
  { title: s.title, id: s.id },
  { title: s.repo, url: s.repo ? 'https://github.com/' + s.repo : '' },
]
// The upstream commits that set a job off, as a small link of their own.
const cause = (url, h) =>
  url
    ? `<a class="why" target="_blank" rel="noreferrer" href="${h.e(url)}" title="The upstream commits that caused this">${h.ic('git-compare')}what changed</a>`
    : ''
const line = (s, h, ctx) =>
  rich(s.text, about(s), h, ctx) + (s.cause ? ' ' + cause(s.cause, h) : '')
const log = (url, h, text = 'Run log') =>
  url
    ? `<a class="runlog" target="_blank" rel="noreferrer" href="${h.e(url)}">${text}${h.ic('arrow-up-right')}</a>`
    : ''
// Fourteen days at a glance: one mark a day. A tall one for the jobs done
// that day, a short one for a day with none, red where a job failed.
function spark(days, h) {
  const top = Math.max(1, ...days.map((d) => d.jobs))
  const total = days.reduce((n, d) => n + d.jobs, 0)
  return `<div class="spark" role="img" aria-label="${plural(total, 'job')} in the last ${days.length} days">${days
    .map(
      (d) =>
        `<i class="${d.failed ? 'bad' : d.jobs ? 'did' : d.checks ? 'in' : ''}" style="height:${d.jobs ? Math.round(35 + (65 * d.jobs) / top) : 14}%" title="${h.e(d.date)}: ${d.jobs ? plural(d.jobs, 'job') : d.checks ? 'checked in, nothing to do' : 'nothing'}${d.failed ? ', ' + d.failed + ' failed' : ''}"></i>`,
    )
    .join('')}</div>`
}
const steps = (run, h, ctx) =>
  run.steps?.length
    ? `<ol class="csteps">${run.steps.map((s) => `<li><time>${hour(s.at)}</time><span>${line(s, h, ctx)}</span></li>`).join('')}</ol>`
    : ''
// One finished run, replayed: when, how long, what it said along the way.
const replay = (run, now, h, ctx) =>
  `<div class="run ${run.ok ? '' : 'bad'}"><p><strong>${ago(run.ended, now)}</strong> · took ${clock(Date.parse(run.ended) - Date.parse(run.started))} ${log(run.url, h)}</p><p>${rich(run.ok ? run.summary : run.error, run.touched, h, ctx)}</p>${steps(run, h, ctx)}${touched(run.touched, run.ok ? run.summary : run.error, 'run-' + run.ended, h, ctx)}</div>`
// Which model does the thinking: "gpt-6.2-sol@high" reads as the model and
// its reasoning effort.
function brain(a, h) {
  const [name, effort] = String(a.model || '').split('@')
  return `<span class="ctag model">${h.ic('cpu')}${h.e(name)}${effort ? `<small>${h.e(effort)}</small>` : ''}</span>`
}
// A shut card has no room for a list, so it says how long the list is. The
// card opens on a click and shows it whole.
function glance(last, h) {
  const said = last.ok ? last.summary : last.error
  const n = (last.touched || []).filter((t) => !said.includes(t.title)).length
  return n
    ? `<p class="glance">${h.ic('list')}${n === 1 ? 'See what it touched' : 'See the ' + n + ' it touched'}${h.ic('chevron-down')}</p>`
    : ''
}
// Every card has the same five rows, so a row of cards reads as a table:
// who, what for, on what and how often, what now, and what next.
function card(a, now, h, ctx) {
  const run = a.run
  const last = a.last
  let box
  if (a.state === 'running') {
    const said = run.steps || []
    box = `<div class="ticker" aria-live="polite"><span>${said.length ? line(said.at(-1), h, ctx) : 'Getting started'}</span></div>
 <ol class="trail">${said
   .slice(-3, -1)
   .reverse()
   .map((s) => `<li title="${h.e(s.text)}">${line(s, h, ctx)}</li>`)
   .join('')}</ol>`
  } else if (last)
    box = `<p class="label">Last job · ${ago(last.ended, now)}</p><p class="last ${last.ok ? '' : 'bad'}">${rich(last.ok ? last.summary : last.error, last.touched, h, ctx)}</p>${glance(last, h)}${touched(last.touched, last.ok ? last.summary : last.error, 'last-' + a.id, h, ctx)}`
  else
    box = `<p class="label">Last job</p><p class="last none">${a.checked?.note ? h.e(a.checked.note) : 'None yet.'}</p>`
  const next =
    a.state === 'running'
      ? `Working for <time data-since="${h.e(run.started)}"></time>${log(run.url, h, 'Watch')}`
      : a.next
        ? 'Next round ' + within(a.next, now)
        : a.checked && (!last || a.checked.at > last.ended)
          ? 'Checked in ' + ago(a.checked.at, now)
          : 'Starts when there is work'
  const past = [last, ...(a.runs || [])].filter(Boolean)
  return `<div class="chead">${face(a, h)}<h3>${h.e(a.name)}</h3><span class="light" title="${words[a.state]}"><i></i>${words[a.state]}</span></div>
 <p class="duty">${h.e(a.duty)}</p>
 <div class="ctags">${brain(a, h)}<span class="ctag">${h.ic('repeat')}${h.e(a.when)}</span></div>
 <div class="nowbox" title="Click to read it all">${box}</div>
 <div class="base"><span class="cnote">${next}</span>${spark(a.days || [], h)}</div>
 ${
   past.length
     ? `<details class="replay" data-keep="${h.e(a.id)}"><summary>${h.ic('history')}Replay ${past.length === 1 ? 'the last job' : 'the last ' + past.length + ' jobs'}${h.ic('chevron-down')}</summary>${past.map((r) => replay(r, now, h, ctx)).join('')}</details>`
     : `<div class="replay off">${h.ic('history')}Nothing to replay yet</div>`
 }`
}
// A job that runs on plain code, as one line of the clockwork.
function job(a, now, h, ctx) {
  const last = a.last
  const said =
    a.state === 'running'
      ? a.run.steps?.length
        ? line(a.run.steps.at(-1), h, ctx)
        : 'Running'
      : last
        ? rich(last.ok ? last.summary : last.error, last.touched, h, ctx)
        : a.checked?.note
          ? h.e(a.checked.note)
          : 'Has not run since this page opened.'
  const at =
    a.state === 'running'
      ? `<time data-since="${h.e(a.run.started)}"></time>`
      : last
        ? ago(last.ended, now)
        : a.checked
          ? ago(a.checked.at, now)
          : ''
  return `<li data-state="${a.state}">${h.ic(a.icon)}<strong>${h.e(a.name)}</strong><span class="said">${said}</span><span class="cwhen">${h.e(a.when)}${a.next && a.state !== 'running' ? ' · next ' + within(a.next, now) : ''}</span><span class="at"><i title="${words[a.state]}"></i>${at}${log(a.state === 'running' ? a.run.url : last?.url, h, '')}</span></li>`
}
const agentsOf = (data) => data.agents.filter((a) => a.kind === 'agent')
const jobsOf = (data) => data.agents.filter((a) => a.kind !== 'agent')
const headline = (data) =>
  plural(agentsOf(data).length, 'agent') +
  ', ' +
  (data.working ? data.working + ' working now' : 'all caught up')
// Every part of the page by name, as HTML.
export function parts(data, h, ctx) {
  const now = Date.parse(data.now)
  const by = new Map(data.agents.map((a) => [a.id, a]))
  const out = {
    head: `<span class="onduty ${data.working ? 'live' : ''}"><i></i>${headline(data)}</span>`,
    jobs: jobsOf(data)
      .map((a) => job(a, now, h, ctx))
      .join(''),
    feed: data.feed?.length
      ? data.feed
          .map((x) => {
            const a = by.get(x.agent)
            return `<li class="${x.ok ? '' : 'bad'}">${a?.kind === 'agent' ? face(a, h) : `<span class="cog">${h.ic(a?.icon || 'cog')}</span>`}<div><p><strong>${h.e(a?.name || x.agent)}</strong>${rich(x.text, x.touched, h, ctx)}</p>${touched(x.touched, x.text, 'feed-' + x.at + x.agent, h, ctx)}</div><span class="at"><time title="${h.e(new Date(x.at).toLocaleString())}">${ago(x.at, now)}</time>${log(x.url, h, '')}</span></li>`
          })
          .join('')
      : '<li class="none">Nothing yet. The first jobs will show up here as they finish.</li>',
  }
  for (const a of agentsOf(data)) out['agent-' + a.id] = card(a, now, h, ctx)
  return out
}
// The page: a frame once, then its parts.
const painted = new WeakMap()
export function paint(main, data, h, ctx) {
  if (!main.querySelector('.crew')) {
    main.innerHTML = `<div class="wrap crew"><div class="subhead"><div><h1>The crew</h1><p>The AI agents that write the guides, audit them, draw their pictures and keep every one in step with its code. Nobody starts them by hand.</p></div><div data-part="head"></div></div>
 <div class="agents">${agentsOf(data)
   .map(
     (a) =>
       `<article class="agent" data-agent="${h.e(a.id)}" data-part="agent-${h.e(a.id)}" style="--hue:${Number(a.hue) || 150}"></article>`,
   )
   .join('')}</div>
 <h2>${h.ic('cog')}Clockwork</h2><p class="sub">Scheduled jobs that keep things moving around the agents. Plain code, no model.</p><ul class="jobs" data-part="jobs"></ul>
 <h2>${h.ic('activity')}Activity</h2><ol class="feed" data-part="feed"></ol></div>`
    painted.delete(main)
  }
  const before = painted.get(main) || {}
  const now = parts(data, h, ctx)
  for (const el of main.querySelectorAll('[data-part]')) {
    const html = now[el.dataset.part] ?? ''
    if (before[el.dataset.part] === html) continue
    const open = [...el.querySelectorAll('details[open]')].map(
      (d) => d.dataset.keep,
    )
    el.innerHTML = html
    for (const d of el.querySelectorAll('details'))
      if (open.includes(d.dataset.keep)) d.open = true
  }
  for (const a of data.agents)
    main
      .querySelector(`[data-agent="${a.id}"]`)
      ?.setAttribute('data-state', a.state)
  painted.set(main, now)
  tick(main)
}
// Stopwatches run between two answers from the server.
export function tick(root = document) {
  for (const t of root.querySelectorAll('time[data-since]'))
    t.textContent = clock(Date.now() - Date.parse(t.dataset.since))
}
// The widget: a pill in the corner of every page that says who is working,
// and opens into the whole crew at a glance.
//   turn   which working agent the pill names, for when there are several
export function widget(data, open, turn, h, ctx = { has: () => false }) {
  const now = Date.parse(data.now)
  const agents = agentsOf(data)
  const busy = agents.filter((a) => a.state === 'running')
  const failed = agents.filter((a) => a.state === 'failed')
  const lead = busy.length ? busy[turn % busy.length] : null
  // Every agent is in the pill, with a light for how it stands.
  const faces = `<span class="faces">${agents
    .map(
      (a) =>
        `<span class="seat" data-state="${a.state}" title="${h.e(a.name)}: ${words[a.state]}">${face(a, h)}<i></i></span>`,
    )
    .join('')}</span>`
  const pill = lead
    ? `<span class="csay"><strong>${h.e(lead.name)}</strong><span title="${h.e(lead.run.steps?.at(-1)?.text || '')}">${h.e(lead.run.steps?.at(-1)?.text || 'Working')}</span></span>`
    : `<span class="csay"><strong>${failed.length ? plural(failed.length, 'agent') + ' hit a problem' : 'All caught up'}</strong></span>`
  // In the panel a line is whole, with its links.
  const told = (a) => {
    if (a.state === 'running')
      return a.run.steps?.length ? line(a.run.steps.at(-1), h, ctx) : 'Working'
    if (a.last)
      return (
        ago(a.last.ended, now) +
        ' · ' +
        rich(a.last.ok ? a.last.summary : a.last.error, a.last.touched, h, ctx)
      )
    if (a.next) return 'Next round ' + within(a.next, now)
    return h.e(a.when)
  }
  return `<button type="button" class="pill ${busy.length ? 'live' : failed.length ? 'bad' : ''}" data-a="crewtoggle" aria-expanded="${open}" aria-label="The crew: ${headline(data)}">${faces}${pill}${h.ic(open ? 'chevron-down' : 'chevron-up')}</button>${
    open
      ? `<div class="cpanel"><p class="ctop">${headline(data)}</p><ul>${agents
          .map(
            (a) =>
              `<li data-state="${a.state}" style="--hue:${Number(a.hue) || 150}">${face(a, h)}<div><strong>${h.e(a.name)}<small>${h.e(String(a.model || '').split('@')[0])}</small></strong><span>${told(a)}</span></div><i class="dot" title="${words[a.state]}"></i></li>`,
          )
          .join(
            '',
          )}</ul><a class="cmore" href="/crew">Meet the crew${h.ic('arrow-right')}</a></div>`
      : ''
  }`
}
