// The Docs pages. They are written in Markdown (docs/site/ in the repository)
// and drawn here from the small part of Markdown they use: headings, lists,
// tables, code blocks, notes, links, bold and inline code.
//
//   h      { e, ic, command } from the interface: escape, icon, copyable block
//   where  { site, repo } to fill {{mcp}}, {{site}} and {{repo}}
const fill = (text, { site, repo }) =>
  text
    .replaceAll('{{mcp}}', site + '/api/mcp')
    .replaceAll('{{site}}', site)
    // Without a repository, a link to it stays as words (see inline) and a
    // command names a stand-in.
    .replace(/(\]\()?\{\{repo\}\}/g, (m, link) =>
      repo
        ? (link || '') + 'https://github.com/' + repo
        : link
          ? m
          : 'https://github.com/<owner>/blueprintbin',
    )
function inline(text, h) {
  // Code spans are set aside first, so that bold text can hold one.
  const code = []
  return h
    .e(
      text.replace(
        /`([^`]+)`/g,
        (_, c) => '\u0001' + (code.push(c) - 1) + '\u0001',
      ),
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) =>
      // A link whose address could not be filled in stays as words.
      url.includes('{{')
        ? label
        : url.startsWith('#')
          ? `<a class="link inline" href="/${url.slice(1)}">${label}</a>`
          : /^https:\/\//.test(url)
            ? `<a class="link inline" target="_blank" rel="noreferrer" href="${url}">${label}</a>`
            : label,
    )
    .replace(
      /\u0001(\d+)\u0001/g,
      (_, n) => '<code>' + h.e(code[n]) + '</code>',
    )
}
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim())
export function html(markdown, h, where) {
  const lines = fill(markdown, where).split('\n')
  const out = []
  let i = 0
  const at = (re) => i < lines.length && re.test(lines[i])
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
    } else if (line.startsWith('```')) {
      const code = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++)
        code.push(lines[i])
      i++
      out.push(h.command(code.join('\n')))
    } else if (/^#{2,3} /.test(line)) {
      const level = line.startsWith('###') ? 3 : 2
      out.push(`<h${level}>${inline(line.replace(/^#+ /, ''), h)}</h${level}>`)
      i++
    } else if (line.startsWith('|')) {
      const rows = []
      for (; at(/^\|/); i++) rows.push(cells(lines[i]))
      const [head, , ...body] = rows
      out.push(
        `<div class="tablewrap"><table><thead><tr>${head.map((c) => '<th>' + inline(c, h) + '</th>').join('')}</tr></thead><tbody>${body.map((r) => '<tr>' + r.map((c) => '<td>' + inline(c, h) + '</td>').join('') + '</tr>').join('')}</tbody></table></div>`,
      )
    } else if (/^(-|\d+\.) /.test(line)) {
      const ordered = /^\d/.test(line)
      const items = []
      for (; at(/^(-|\d+\.) |^ {2,}\S/); i++)
        if (/^ /.test(lines[i]))
          items[items.length - 1] += ' ' + lines[i].trim()
        else items.push(lines[i].replace(/^(-|\d+\.) /, ''))
      const tag = ordered ? 'ol' : 'ul'
      out.push(
        `<${tag}>${items.map((x) => '<li>' + inline(x, h) + '</li>').join('')}</${tag}>`,
      )
    } else if (line.startsWith('> ')) {
      const note = []
      for (; at(/^> /); i++) note.push(lines[i].slice(2))
      out.push(
        `<p class="note">${h.ic('info')}<span>${inline(note.join(' '), h)}</span></p>`,
      )
    } else {
      const text = []
      for (; at(/^(?!```|#{2,3} |\||-\s|\d+\. |> )\S/); i++) text.push(lines[i])
      out.push('<p>' + inline(text.join(' '), h) + '</p>')
    }
  }
  return out.join('')
}
// The whole view: the list of pages beside the one that is open.
export function view(pages, id, h, where) {
  const n = Math.max(
    0,
    pages.findIndex((p) => p.id === id),
  )
  const page = pages[n]
  const step = (p, dir) =>
    p
      ? `<a class="step ${dir}" href="/docs/${p.id}"><small>${dir === 'next' ? 'Next' : 'Previous'}</small><strong>${h.e(p.title)}</strong></a>`
      : '<span></span>'
  const source = where.repo
    ? `<a class="link inline" target="_blank" rel="noreferrer" href="https://github.com/${h.e(where.repo)}/blob/main/docs/site/${page.id}.md">Edit this page on GitHub</a>`
    : ''
  const raw = where.hosted
    ? `<a class="link inline" target="_blank" href="/docs/${page.id}.md">Read it as Markdown</a>`
    : ''
  return {
    title: page.title,
    html: `<div class="wrap entry docs"><div class="entry-body"><nav class="toc docnav" aria-label="Docs pages">${pages.map((p) => `<a href="/docs/${p.id}" class="${p === page ? 'on' : ''}" ${p === page ? 'aria-current="page"' : ''}>${h.e(p.title)}</a>`).join('')}</nav>
 <article class="guide doc"><div class="label">Docs</div><h1>${h.e(page.title)}</h1><p class="lede">${h.e(page.about)}</p>${html(page.body, h, where)}
 <div class="steps">${step(pages[n - 1], 'prev')}${step(pages[n + 1], 'next')}</div>
 ${source || raw ? `<p class="fine">${[source, raw].filter(Boolean).join(' · ')}</p>` : ''}</article></div></div>`,
  }
}
