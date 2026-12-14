// The site's own documentation. The pages are Markdown files in docs/site/,
// listed in order in pages.json. The site renders them, and the build also
// publishes them as plain Markdown and as llms.txt, for agents that read a
// site before they connect to it.
//
// Placeholders: {{mcp}} the MCP address, {{site}} the site's address,
// {{repo}} the repository's address, {{tools}} the MCP tools as declared in
// lib/mcp-tools.mjs. The site fills in its own address as it renders.
import fs from 'node:fs'
import path from 'node:path'
import * as z from 'zod/v4'
import { root } from './catalog.mjs'
import { register } from './mcp-tools.mjs'
const home = path.join(root, 'docs/site')
// Every MCP tool with its arguments, read from the definitions the servers
// register, so the reference cannot fall behind the code.
export function tools() {
  const out = []
  register(
    {
      registerResource: () => {},
      registerTool: (name, def) => {
        const schema = z.toJSONSchema(def.inputSchema)
        out.push({
          name,
          about: def.description,
          writes: !def.annotations.readOnlyHint,
          args: Object.entries(schema.properties || {}).map(([arg, v]) => ({
            name: arg,
            about: v.description || '',
            optional: !(schema.required || []).includes(arg),
          })),
        })
      },
    },
    z,
    {},
  )
  return out
}
const reference = () =>
  tools()
    .map(
      (t) =>
        '### `' +
        t.name +
        '`\n\n' +
        t.about +
        (t.writes ? ' Needs a personal token.' : '') +
        (t.args.length
          ? '\n\n' +
            t.args
              .map(
                (a) =>
                  '- `' +
                  a.name +
                  '`' +
                  (a.optional ? ', optional' : '') +
                  (a.about ? ': ' + a.about : ''),
              )
              .join('\n')
          : ''),
    )
    .join('\n\n')
export function pages() {
  return JSON.parse(fs.readFileSync(path.join(home, 'pages.json'), 'utf8')).map(
    (p) => ({
      ...p,
      body: fs
        .readFileSync(path.join(home, p.id + '.md'), 'utf8')
        .replace('{{tools}}', reference)
        .trim(),
    }),
  )
}
// What the page fetches when Docs is opened.
export const docsFile = () => ({ pages: pages() })
const filled = (text, { site, repo }) =>
  text
    .replaceAll('{{mcp}}', site + '/api/mcp')
    .replaceAll('{{site}}', site)
    .replaceAll('{{repo}}', repo ? 'https://github.com/' + repo : '')
    // In the page these are views of the site. In a file they are other files.
    .replace(/\]\(#docs\/([\w-]+)\)/g, '](' + site + '/docs/$1.md)')
    .replace(/\]\(#([\w/-]*)\)/g, '](' + site + '/#$1)')
// One page as a Markdown file that stands on its own.
export const plain = (page, where) =>
  '# ' +
  page.title +
  '\n\n' +
  page.about +
  '\n\n' +
  filled(page.body, where) +
  '\n'
// https://llmstxt.org: what this site is and where its parts are, for a model.
export function llms(where, about) {
  const { site, repo } = where
  return (
    [
      '# Blueprint Bin',
      '> ' + about,
      'Agents connect over MCP (streamable HTTP, no sign-in needed to read) at ' +
        site +
        '/api/mcp',
      '## Docs',
      pages()
        .map(
          (p) =>
            '- [' +
            p.title +
            '](' +
            site +
            '/docs/' +
            p.id +
            '.md): ' +
            p.about,
        )
        .join('\n'),
      '## Data',
      [
        '- [Catalog index](' +
          site +
          '/index.json): goals, techniques, packs and one line per guide',
        '- One guide in full: ' + site + '/guides/<implementation id>.json',
        '- [Changelog](' +
          site +
          '/changelog.md): everything added to or removed from the catalog, the site and the tools, newest first',
        repo ? '- [Source](https://github.com/' + repo + ')' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    ].join('\n\n') + '\n'
  )
}
