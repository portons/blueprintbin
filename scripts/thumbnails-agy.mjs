import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
// macOS helper for illustrations while no GEMINI_API_KEY is set: draws the
// thumbnail of every technique that has a brief and no image, through the
// Antigravity CLI (agy) and sips. With a key, the pipeline's illustrate stage
// does this on its own.
const run = promisify(execFile),
  home = resolve('content/techniques'),
  work = resolve('.local/banana3')
const brain = join(homedir(), '.gemini/antigravity-cli/brain')
const style =
  fs.readFileSync('content/thumbnail-style.txt', 'utf8').trim() + ' '
const args = process.argv.slice(2),
  jobs = fs
    .readdirSync(home)
    .map((id) => [
      id,
      JSON.parse(fs.readFileSync(join(home, id, 'technique.json'), 'utf8'))
        .brief,
    ])
    .filter(
      ([id, brief]) =>
        brief &&
        (!args.length || args.includes(id)) &&
        !['jpg', 'png', 'webp'].some((x) =>
          fs.existsSync(join(home, id, 'thumb.' + x)),
        ),
    )
const locate = (key, start) => {
  const hits = []
  for (const d of fs.readdirSync(brain, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const dir = join(brain, d.name)
    for (const file of fs.readdirSync(dir))
      if (file.startsWith(key + '_') && /\.(?:jpg|jpeg|png)$/i.test(file)) {
        const abs = join(dir, file)
        if (fs.statSync(abs).mtimeMs >= start) hits.push(abs)
      }
  }
  return hits.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
}
async function next() {
  while (jobs.length) {
    const [id, brief] = jobs.shift()
    const cwd = join(work, id)
    fs.mkdirSync(cwd, { recursive: true })
    const key = id.replaceAll('-', '_')
    const prompt =
      'Use only the native generate_image tool with Nano Banana 3 (gemini-nano-banana-3). Generate one landscape 16:9 image. For the generated image use the exact image name ' +
      key +
      ' and save the generated asset. Do not use other image generators, shell or coding tools. Do not inspect local files. Return only the absolute generated path and model. Image brief: ' +
      style +
      brief
    try {
      console.log('Generating', id)
      const start = Date.now()
      let result = await run(
        'agy',
        [
          '--mode',
          'accept-edits',
          '--model',
          'gemini-4-neon-high',
          '--print-timeout',
          '300s',
          '-p',
          prompt,
        ],
        { cwd, timeout: 325000, maxBuffer: 2000000 },
      )
      fs.writeFileSync(join(cwd, 'generation.txt'), result.stdout)
      let path = locate(key, start)
      if (!path) {
        let match = result.stdout.match(
          /\/[^\s\[\]()]+?\.(?:png|jpg|jpeg)\b/i,
        )?.[0]
        if (
          match &&
          resolve(match).startsWith(brain + '/') &&
          fs.existsSync(match)
        )
          path = match
      }
      if (!path) throw Error('Check generation log')
      await run('sips', [
        '-Z',
        '960',
        '-s',
        'format',
        'jpeg',
        '-s',
        'formatOptions',
        '90',
        path,
        '--out',
        join(home, id, 'thumb.jpg'),
      ])
      console.log('Ready', id, path)
    } catch (e) {
      process.exitCode = 1
      console.log('Failed', id, (e.stderr || e.message).slice(-180))
    }
  }
}
await Promise.all(Array.from({ length: 4 }, () => next()))
