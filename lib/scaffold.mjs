// Start a guide by hand: the files a new implementation needs, in the right
// place, with the repository's current revision and license filled in and a
// prompt in every section that still has to be written.
import fs from 'node:fs'
import path from 'node:path'
import { implName, slug } from './format.mjs'
const todo = {
  variant: 'TODO two to five words that name this approach',
  summary: 'TODO one sentence on what this implementation does.',
  needs:
    'TODO what must exist before this can be built: inputs, units, other systems.',
  mechanism:
    'TODO why it works. Rebuild the operations the code performs, with its real parameters and units, in your own words and formulas. No upstream code.',
  contract:
    'TODO the data: representation, units, lifetime, owners, coordinate spaces, boundary conditions and what comes out.',
  steps: [
    'TODO first build stage, with concrete operations.',
    'TODO second build stage.',
    'TODO third build stage.',
    'TODO fourth build stage.',
  ],
  integration:
    'TODO how to bring it into another engine: where it hooks in, which parameters to start from. Mark anything that is your own recommendation as a proposed choice.',
  cost: 'TODO a derived operation or memory budget, its assumptions, and how to profile it.',
  risks: 'TODO what goes wrong: each symptom with its cause and how to tell.',
  fixture:
    'TODO a worked case with numbers: an input, the intermediate values and the expected result.',
  test: 'TODO how to prove an implementation is right.',
  evidence: [
    {
      path: 'TODO path/in/the/repository.ext',
      start: 1,
      end: 40,
      symbol: 'TODO an identifier that appears in those lines',
    },
    {
      path: 'TODO a second range, 1 to 60 lines',
      start: 1,
      end: 40,
      symbol: 'TODO',
    },
  ],
}
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}
export async function scaffold({
  base,
  gh,
  repo,
  technique,
  variant = '',
  goal = '',
  title = '',
  category = '',
  today = new Date().toISOString().slice(0, 10),
}) {
  const m = String(repo || '').match(
    /(?:github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]*\/[\w.-]+?)(?:\.git)?\/?$/,
  )
  if (!m) throw Error('Give the repository as owner/name.')
  if (!technique || slug(technique) !== technique)
    throw Error(
      'Give --technique <id>, lower case with dashes, such as ocean-waves. `blueprintbin goals` lists them.',
    )
  const goalsFile = path.join(base, 'goals.json')
  const goals = JSON.parse(fs.readFileSync(goalsFile, 'utf8'))
  const home = path.join(base, 'techniques', technique)
  const tfile = path.join(home, 'technique.json')
  const created = []
  // The technique: on file already, mapped in goals.json, or brand new.
  if (!fs.existsSync(tfile)) {
    let g = goals.find((x) => x.techniques.some((t) => t.id === technique))
    const mapped = g?.techniques.find((t) => t.id === technique)
    if (!mapped) {
      g = goals.find((x) => x.id === goal)
      if (!g || !title || !category)
        throw Error(
          '"' +
            technique +
            '" is a new technique. Add --goal <id> --title "…" --category <one>. Goals: ' +
            goals.map((x) => x.id).join(', ') +
            '.',
        )
    }
    var pending = {
      technique: {
        id: technique,
        title: mapped?.title || title,
        category: mapped?.category || category,
        goal: g.id,
        summary:
          'TODO one sentence on what this technique achieves, whoever implements it.',
      },
      goals: mapped
        ? null
        : goals.map((x) =>
            x.id === g.id
              ? {
                  ...x,
                  techniques: [
                    ...x.techniques,
                    { id: technique, title, category },
                  ],
                }
              : x,
          ),
    }
  }
  // The repository as it is now.
  let meta
  try {
    meta = await gh.repo(m[1])
  } catch (e) {
    if (e.status === 404)
      throw Error(m[1] + ' is not a public repository on GitHub.')
    throw e
  }
  if (meta.private) throw Error(meta.full_name + ' is private.')
  if ((meta.topics || []).includes('blueprintbin-optout'))
    throw Error('The owner of ' + meta.full_name + ' asked for it to stay out.')
  const sha = await gh.head(meta.full_name, meta.default_branch)
  const dir = path.join(home, 'implementations')
  const first = path.join(dir, implName(meta.full_name) + '.json')
  const taken = fs.existsSync(first)
  if (taken && !variant)
    throw Error(
      'There is already a guide to ' +
        meta.full_name +
        ' under this technique. For a second approach from the same repository add --variant "two to five words".',
    )
  const stem = taken
    ? implName(meta.full_name, variant)
    : implName(meta.full_name)
  const file = path.join(dir, stem + '.json')
  const others =
    fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith('.json'))
  if (fs.existsSync(file))
    throw Error(path.relative(base, file) + ' already exists.')
  if (pending) {
    write(tfile, pending.technique)
    created.push(tfile)
    if (pending.goals) {
      write(goalsFile, pending.goals)
      created.push(goalsFile)
    }
  }
  write(file, {
    id: technique + '--' + stem,
    technique,
    // The first guide to a technique goes by the technique's title.
    ...(variant ? { variant } : others ? { variant: todo.variant } : {}),
    repo: meta.full_name,
    sha,
    tech: meta.language || 'TODO the stack, such as Rust / wgpu',
    license:
      meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
        ? meta.license.spdx_id
        : null,
    origin: 'community',
    verified_at: today,
    summary: todo.summary,
    needs: todo.needs,
    mechanism: todo.mechanism,
    contract: todo.contract,
    steps: todo.steps,
    integration: todo.integration,
    cost: todo.cost,
    risks: todo.risks,
    fixture: todo.fixture,
    test: todo.test,
    evidence: todo.evidence,
    files: [],
    blobs: {},
  })
  created.push(file)
  return {
    id: technique + '--' + stem,
    created,
    repo: meta.full_name,
    sha,
    stars: meta.stargazers_count,
  }
}
