// The icons the interface uses, as one small script. The whole icon library
// is half a megabyte; the page needs a few dozen drawings from it.
import fs from 'node:fs'
import path from 'node:path'
import { root } from './catalog.mjs'
const home = path.join(root, 'node_modules/lucide/dist/esm')
const pascal = (name) =>
  name.replace(/(^|-)([a-z0-9])/g, (_, _dash, c) => c.toUpperCase())
// Icon name, including older names the library still answers to → its file.
function files() {
  const out = new Map()
  const index = fs.readFileSync(path.join(home, 'iconsAndAliases.mjs'), 'utf8')
  for (const m of index.matchAll(
    /export \{([^}]+)\} from '\.\/(icons\/[\w-]+\.mjs)'/g,
  ))
    for (const alias of m[1].matchAll(/default as (\w+)/g))
      out.set(alias[1], path.join(home, m[2]))
  return out
}
// sources: the texts that name icons (the interface script and page). Any
// quoted word that is also an icon's name is included.
export function iconScript(sources) {
  const known = files()
  const names = new Set()
  for (const text of sources)
    for (const m of text.matchAll(/['"`]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"`]/g))
      names.add(m[1])
  const out = {}
  for (const name of [...names].sort()) {
    const file = known.get(pascal(name))
    if (!file) continue
    const nodes = fs
      .readFileSync(file, 'utf8')
      .match(/const \w+ = (\[[\s\S]*?\]);\n/)?.[1]
    if (!nodes) continue
    out[name] = Function('return ' + nodes)()
      .map(
        ([tag, attrs]) =>
          '<' +
          tag +
          Object.entries(attrs)
            .map(([k, v]) => ' ' + k + '="' + v + '"')
            .join('') +
          '/>',
      )
      .join('')
  }
  return 'window.PB_ICONS=' + JSON.stringify(out)
}
export const interfaceIcons = () =>
  iconScript(
    [
      'public/ui.js',
      'public/docs.js',
      'public/changelog.js',
      'public/crew.js',
      'public/index.html',
    ].map((f) => fs.readFileSync(path.join(root, f), 'utf8')),
  )
