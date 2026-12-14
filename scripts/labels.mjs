// The labels the issue forms, the pull request check and the pipeline rely on.
// GitHub drops a label a form names if the repository does not have it, so run
// this once for a new repository:
//
//   node scripts/labels.mjs owner/name
//
// It creates what is missing and corrects what differs. It deletes nothing.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { github } from '../pipeline/github.mjs'
export const labels = [
  ['suggest-repo', '1f883d', 'A repository for the pipeline to study'],
  [
    'request-technique',
    '0969da',
    'A technique the catalog has no guide for yet',
  ],
  ['guide', 'bf8700', 'A problem with a published guide'],
  ['removal', 'cf222e', 'An owner asking for their repository to be taken out'],
  [
    'vouched',
    '8250df',
    'A maintainer waves this suggestion past the traction check',
  ],
  ['pipeline', '57606a', 'Opened by the content pipeline'],
  [
    'pipeline-digest',
    '57606a',
    'The pipeline’s latest status, kept in one issue',
  ],
  [
    'guide-upkeep',
    '57606a',
    'What the daily guide check wants a person to look at, kept in one issue',
  ],
  ['new-technique', '1a7f37', 'Adds a technique the catalog did not have'],
  [
    'new-implementation',
    '1a7f37',
    'Adds another implementation of a technique',
  ],
  ['redraft', '9a6700', 'Rewrites a guide after its repository changed'],
  ['re-pin', '9a6700', 'Moves a guide’s citations to a newer revision'],
  ['flag', '9a6700', 'Marks a guide whose repository moved on'],
  ['shallow', 'd1242f', 'Closed: the guide was too thin. Teaches the pipeline'],
  [
    'wrong',
    'd1242f',
    'Closed: the guide got the mechanism wrong. Teaches the pipeline',
  ],
  ['not-notable', 'd1242f', 'Closed: not worth a guide. Teaches the pipeline'],
]
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const repo = process.argv[2]
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) {
    console.error('node scripts/labels.mjs owner/name')
    process.exit(1)
  }
  const token =
    process.env.BLUEPRINTBIN_GITHUB_TOKEN ||
    process.env.GITHUB_TOKEN ||
    execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim()
  const gh = github({ token })
  const have = new Map(
    (await gh.api('repos/' + repo + '/labels?per_page=100')).map((l) => [
      l.name,
      l,
    ]),
  )
  for (const [name, color, description] of labels) {
    const now = have.get(name)
    if (!now) {
      await gh.api('repos/' + repo + '/labels', {
        method: 'POST',
        body: { name, color, description },
      })
      console.log('created  ' + name)
    } else if (now.color !== color || now.description !== description) {
      await gh.api('repos/' + repo + '/labels/' + encodeURIComponent(name), {
        method: 'PATCH',
        body: { color, description },
      })
      console.log('updated  ' + name)
    } else console.log('ok       ' + name)
  }
}
