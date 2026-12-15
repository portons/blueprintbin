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
// The faces the crew wears, named here so the build ships their drawings:
// 'binoculars' 'book-open-text' 'scan-search' 'palette' 'moon-star'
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
  running: 'Working now',
  idle: 'On duty',
  failed: 'Hit a problem',
  new: 'Standing by',
}
// What a run touched: a guide on the site, or a pull request on GitHub.
const touched = (list, h, ctx) =>
  list?.length
    ? `<div class="touched">${list
        .map((t) =>
          t.id && ctx.has(t.id)
            ? `<a href="#${h.e(t.id)}">${h.e(t.title)}</a>`
            : t.url
              ? `<a target="_blank" rel="noreferrer" href="${h.e(t.url)}">${h.e(t.title)}</a>`
              : `<span>${h.e(t.title)}</span>`,
        )
        .join('')}</div>`
    : ''
const log = (url, h, text = 'Run log') =>
  url
    ? `<a class="runlog" target="_blank" rel="noreferrer" href="${h.e(url)}">${text}${h.ic('arrow-up-right')}</a>`
    : ''
// Fourteen days at a glance: a bar for the jobs done each day, a low mark for
// a day it only checked in, red where a job failed.
function spark(days, h) {
  const top = Math.max(1, ...days.map((d) => d.jobs))
  const total = days.reduce((n, d) => n + d.jobs, 0)
  return `<div class="spark" role="img" aria-label="${plural(total, 'job')} in the last ${days.length} days">${days
    .map((d) => {
      const size = d.jobs
        ? Math.round(25 + (75 * d.jobs) / top)
        : d.checks
          ? 10
          : 0
      return `<i class="${d.failed ? 'bad' : d.jobs ? 'did' : d.checks ? 'in' : ''}" style="height:${size}%" title="${h.e(d.date)}: ${d.jobs ? plural(d.jobs, 'job') : d.checks ? 'checked in, nothing to do' : 'nothing'}${d.failed ? ', ' + d.failed + ' failed' : ''}"></i>`
    })
    .join('')}</div>`
}
const steps = (run, h) =>
  run.steps?.length
    ? `<ol class="csteps">${run.steps.map((s) => `<li><time>${hour(s.at)}</time><span>${h.e(s.text)}</span></li>`).join('')}</ol>`
    : ''
// One finished run, replayed: when, how long, what it said along the way.
const replay = (run, now, h, ctx) =>
  `<div class="run ${run.ok ? '' : 'bad'}"><p><strong>${ago(run.ended, now)}</strong> · took ${clock(Date.parse(run.ended) - Date.parse(run.started))} ${log(run.url, h)}</p><p>${h.e(run.ok ? run.summary : run.error)}</p>${steps(run, h)}${touched(run.touched, h, ctx)}</div>`
// Which model does the thinking: "gpt-6.2-sol@high" reads as the model and
// its reasoning effort. An agent that calls no model says so.
function brain(a, h) {
  const [name, effort] = String(a.model || '').split('@')
  return `<p class="brain ${a.model ? '' : 'plain'}">${h.ic(a.model ? 'cpu' : 'cog')}${
    a.model
      ? `<span>${h.e(name)}</span>${effort ? `<small>${h.e(effort)} effort</small>` : ''}`
      : '<span>No model, plain code</span>'
  }</p>`
}
function card(a, now, h, ctx) {
  const run = a.run
  let body
  if (a.state === 'running') {
    const said = run.steps || []
    const current = said.at(-1)?.text || 'Getting started'
    body = `<div class="ticker" aria-live="polite"><span>${h.e(current)}</span></div>
 <ol class="trail">${said
   .slice(-4, -1)
   .reverse()
   .map((s) => `<li>${h.e(s.text)}</li>`)
   .join('')}</ol>
 <p class="cnote">Working for <time data-since="${h.e(run.started)}"></time>${log(run.url, h, 'Watch the run')}</p>`
  } else {
    const last = a.last
    const said = last
      ? `<p class="last ${last.ok ? '' : 'bad'}"><strong>${ago(last.ended, now)}</strong>${h.e(last.ok ? last.summary : last.error)}</p>${touched(last.touched, h, ctx)}`
      : `<p class="last none">${a.checked?.note ? h.e(a.checked.note) : 'Has not had a job since the crew page opened.'}</p>`
    const seen =
      a.checked && (!last || a.checked.at > last.ended)
        ? 'Checked in ' + ago(a.checked.at, now)
        : ''
    const due = a.next ? 'Next round ' + within(a.next, now) : ''
    body = `${said}<p class="cnote">${[seen, due].filter(Boolean).join(' · ')}</p>`
  }
  const past = [a.last, ...(a.runs || [])].filter(Boolean)
  return `<div class="chead">${face(a, h)}<h3>${h.e(a.name)}</h3><span class="light" title="${words[a.state]}"><i></i>${words[a.state]}</span><p>${h.e(a.duty)}</p></div>
 ${brain(a, h)}
 ${body}
 <div class="base">${spark(a.days || [], h)}<span class="when">${h.e(a.when)}</span></div>
 ${
   past.length
     ? `<details class="replay" data-keep="${h.e(a.id)}"><summary>${h.ic('history')}${a.state === 'running' ? 'Earlier jobs' : 'Replay the last ' + (past.length === 1 ? 'job' : plural(past.length, 'job'))}${h.ic('chevron-down')}</summary>${past.map((r) => replay(r, now, h, ctx)).join('')}</details>`
     : ''
 }`
}
const headline = (data) =>
  plural(data.agents.length, 'agent') +
  ', ' +
  (data.working ? data.working + ' working now' : 'all caught up')
// Every part of the page by name, as HTML.
export function parts(data, h, ctx) {
  const now = Date.parse(data.now)
  const by = new Map(data.agents.map((a) => [a.id, a]))
  const out = {
    head: `<span class="onduty ${data.working ? 'live' : ''}"><i></i>${headline(data)}</span>`,
    feed: data.feed?.length
      ? data.feed
          .map((x) => {
            const a = by.get(x.agent)
            return `<li class="${x.ok ? '' : 'bad'}">${face(a, h)}<div><p><strong>${h.e(a?.name || x.agent)}</strong>${h.e(x.text)}</p>${touched(x.touched, h, ctx)}</div><span class="at"><time title="${h.e(new Date(x.at).toLocaleString())}">${ago(x.at, now)}</time>${log(x.url, h, '')}</span></li>`
          })
          .join('')
      : '<li class="none">Nothing yet. The first jobs will show up here as they finish.</li>',
  }
  for (const a of data.agents) out['agent-' + a.id] = card(a, now, h, ctx)
  return out
}
// The page: a frame once, then its parts.
const painted = new WeakMap()
export function paint(main, data, h, ctx) {
  if (!main.querySelector('.crew')) {
    main.innerHTML = `<div class="wrap crew"><div class="subhead"><div><h1>The crew</h1><p>The agents that find repositories, write and audit the guides, and keep every one of them in step with its code. Nobody starts them by hand.</p></div><div data-part="head"></div></div>
 <div class="agents">${data.agents.map((a) => `<article class="agent" data-agent="${h.e(a.id)}" data-part="agent-${h.e(a.id)}" style="--hue:${Number(a.hue) || 150}"></article>`).join('')}</div>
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
export function widget(data, open, turn, h) {
  const now = Date.parse(data.now)
  const busy = data.agents.filter((a) => a.state === 'running')
  const failed = data.agents.filter((a) => a.state === 'failed')
  const lead = busy.length ? busy[turn % busy.length] : null
  const pill = lead
    ? `${face(lead, h)}<span class="csay"><strong>${h.e(lead.name)}</strong><span>${h.e(lead.run.steps?.at(-1)?.text || 'Working')}</span></span>`
    : `<span class="faces">${data.agents
        .slice(0, 4)
        .map((a) => face(a, h))
        .join(
          '',
        )}</span><span class="csay"><strong>${plural(data.agents.length, 'agent')} on duty</strong></span>`
  const line = (a) => {
    if (a.state === 'running')
      return h.e(a.run.steps?.at(-1)?.text || 'Working')
    if (a.last)
      return (
        ago(a.last.ended, now) +
        ' · ' +
        h.e(a.last.ok ? a.last.summary : a.last.error)
      )
    if (a.checked) return 'Checked in ' + ago(a.checked.at, now)
    return h.e(a.when)
  }
  return `<button type="button" class="pill ${busy.length ? 'live' : failed.length ? 'bad' : ''}" data-a="crewtoggle" aria-expanded="${open}" aria-label="The crew: ${headline(data)}"><i class="dot"></i>${pill}${h.ic(open ? 'chevron-down' : 'chevron-up')}</button>${
    open
      ? `<div class="cpanel"><p class="ctop">${headline(data)}</p><ul>${data.agents
          .map(
            (a) =>
              `<li data-state="${a.state}" style="--hue:${Number(a.hue) || 150}">${face(a, h)}<div><strong>${h.e(a.name)}</strong><span>${line(a)}</span></div><i class="dot" title="${words[a.state]}"></i></li>`,
          )
          .join(
            '',
          )}</ul><a class="cmore" href="#crew">Meet the crew${h.ic('arrow-right')}</a></div>`
      : ''
  }`
}
