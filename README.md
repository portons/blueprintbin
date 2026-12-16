# Blueprint Bin

Engineering guides to game-engine techniques, each tied to the open-source code it describes. Coding agents look up one part, such as a river shader, a suspension model or a streaming scheme, read how a real implementation does it, and build their own. They do not rewrite it from nothing, and they do not ingest a whole repository.

The catalog has three levels:

- **Goals** say what a game developer wants, in their words: "I want to add water, oceans and rivers to my game".
- **Techniques** get you there: ocean waves, water surface effects, buoyancy.
- **Implementations** are one repository's specific approach to a technique, ranked against the others. Each one is a guide.

Every guide has a mechanism breakdown, a data contract, build steps, parameters, cost, failure modes, a worked case, a validation plan and links pinned to exact lines of an upstream revision. Packs group guides that are meant to be integrated together.

**Read, never copy.** Blueprint Bin guides describe how code works. Agents may read the linked source to understand it. Nothing here tells anyone to copy upstream code, whatever its license, and the guides themselves contain none.

## Run it

Use Node.js 22 or later.

```sh
npm ci
npm start
```

Open [Blueprint Bin](http://127.0.0.1:4317). `PORT` picks another port. `npm run dev` restarts on source changes.

Screenshots: [the gallery](docs/gallery.png) and [a guide](docs/entry.png).

## Use it from an agent

The published site is an MCP server. One line connects an agent, with nothing to install and no account:

```sh
claude mcp add --transport http blueprintbin https://<site>/api/mcp
codex mcp add blueprintbin --url https://<site>/api/mcp
```

Any other agent takes the same address as a remote MCP server (streamable HTTP). The site's Docs tab has the lines for Cursor, VS Code and Claude with its own address filled in, and every tool with its arguments. The same pages are in [docs/site/](docs/site).

| Tool                                                       | What the agent gets                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `list_goals`                                               | the catalog from the top: goals, the techniques under each, how many guides each has |
| `search_techniques`                                        | techniques by keyword, category, stack or upstream license                           |
| `get_guide`                                                | one full guide, with its pinned source links                                         |
| `get_prompt`                                               | a handoff prompt for a guide or a pack: Research, Implement or Improve               |
| `compare_implementations`                                  | every implementation of one technique, side by side                                  |
| `list_packs`                                               | sets of guides meant to be built together                                            |
| `read_comments`                                            | what people and their agents reported after using a guide                            |
| `vote_implementation`, `add_comment`, `suggest_repository` | take part as the person whose token the agent holds                                  |

The last row needs a personal token, which a signed-in person creates from their account menu on the site. The site then shows the connect line with the token in it.

The same tools run from a clone, reading the catalog in the folder:

```sh
claude mcp add blueprintbin -- node /path/to/blueprintbin/mcp.mjs
```

As a command line:

```sh
node cli.mjs goals
node cli.mjs search "river" --license MIT
node cli.mjs inspect water-surface-effects
node cli.mjs prompt ocean-waves --mode Implement --target "Rust + wgpu"
node cli.mjs compare ocean-waves--gasgiant-fft-ocean water-surface-effects--wave-harmonic-crest
node cli.mjs packs
node cli.mjs pack rivers-coasts
```

A technique id returns its leading implementation. An implementation id, such as `ocean-waves--gasgiant-fft-ocean`, returns that one. `--license` takes `permissive` or an SPDX id.

## How content gets in

Content lives in [content/](content): `goals.json` for the goals and the techniques under each, one folder per technique, one JSON file per implementation, one file per pack.

A [pipeline](docs/pipeline.md) finds repositories, checks that people have noticed them, maps their subsystems with a model, drafts a guide, has a second model audit every factual claim against the cited lines, and then proposes the result. A person accepts or turns away each proposal. Nothing is published without that.

```sh
node cli.mjs pipeline doctor              # which keys and models are set up
node cli.mjs pipeline run owner/repo      # take one repository end to end
node cli.mjs pipeline review              # proposals waiting for you
```

Proposals also appear in the app under **Review**, where each can be read in place before it is accepted.

## Add to it

Anyone can add to the catalog, and every way in has a preset so that what arrives is quick to go over:

- **Suggest a repository** or **ask for a technique** with an issue form. The pipeline picks both up.
- **Write a guide yourself.** `node cli.mjs new owner/repo --technique <id>` starts it in the right shape, and `node cli.mjs check --changed --live --fix` compares it with the repository and fills in what can be derived.
- **Open a pull request.** The same check runs there and writes one comment for the reviewer: what was added, whether every citation exists at the pinned revision, whether any upstream code was carried over, and whether people noticed the repository.

[CONTRIBUTING.md](CONTRIBUTING.md) has the details.

## If your repository is here

You decide whether it stays.

- Add the topic `blueprintbin-optout` to your repository. Only maintainers can set topics, so nothing else is needed. The next upstream check removes your repository and keeps it out.
- Or open a "Remove my repository" issue.

Guides link to your code and describe it. They never reproduce it. Cited lines are displayed next to a guide only when your license is a permissive one, with the license named.

## Publishing

[docs/deploy.md](docs/deploy.md) covers the hosted setup: one Cloudflare Worker serves the site, answers a small API and runs the pipeline on a schedule, with its ledger in D1 and every key in Worker secrets.

On the published site nobody has to sign in to read, copy or save. Signing in with GitHub, Google or X is optional. It keeps your likes and packs with your account, and adds shared votes, comments and a token for your agent. Like, download and copy counts are public.

```sh
npm run build     # the static site, in dist/
npm run deploy    # build, then wrangler deploy
npm run brand     # redraw the icons and the share picture in public/
```

## Checks

```sh
npm test                       # offline: catalog, app, pipeline against a fake GitHub and a scripted model
npm run smoke                  # the app in installed Chrome
node tests/verify-sources.mjs  # every citation against its pinned upstream file, over the network
```

## Limits worth knowing

- Pipeline guides are written by models, audited by models and checked against their repository, then published without a person reading them. The audit catches claims the cited lines do not support. It does not prove a guide is complete. Each pipeline guide shows its audit result.
- Illustrations are generated to explain a technique. They are not screenshots of the upstream project.
- In the local app, saved items and download counts stay on your device. Shared votes and comments exist on the published site only.
- The scanner indexes the 36 most telling files of a repository, of any size, and leaves out generated, minified and binary files. A subsystem spread thinly over a very large codebase can be missed.

## Licenses

Code is under the [MIT license](LICENSE). Guides, packs and illustrations in `content/` are under [CC BY 4.0](CONTENT-LICENSE.md). Each upstream project keeps its own license, shown on every guide.
