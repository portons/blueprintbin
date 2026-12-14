# Contributing

Every way in has a preset, so that what arrives is already in the shape a maintainer can go over quickly. Pick the one that fits.

| You want to                                                       | Do this                                                                             | What happens next                                                                              |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Point Blueprint Bin at a repository                               | Open a **Suggest a repository** issue                                               | The pipeline checks that people noticed it, writes a guide and opens a pull request for review |
| Ask for a technique nobody covered                                | Open an **Ask for a technique** issue                                               | It counts as demand: repositories that match are studied first                                 |
| Say a guide is wrong or thin                                      | Open a **Report a problem with a guide** issue                                      | A maintainer fixes it, or the pipeline redrafts it                                             |
| Write a guide yourself                                            | `node cli.mjs new`, then a pull request                                             | A check compares it with the repository and writes a summary for the reviewer                  |
| Change the site, the MCP server, the command line or the pipeline | Open a **Propose a feature** issue first, then a pull request                       | Tests run on the pull request                                                                  |
| Take your repository out                                          | Add the topic `blueprintbin-optout` to it, or open a **Remove my repository** issue | The guides to it are removed and it stays out                                                  |

The site links straight to these forms with the fields filled in: from a search that found nothing, from a technique with no guide yet, and from each guide's page.

## What gets in

A repository is only studied once there is proof that people noticed it: a post that travelled, a front page, a curated list, or at least 100 stars. Repositories nobody has noticed yet wait until they have been. A maintainer can add the `vouched` label to an issue to wave one past that check.

A guide explains how the technique works, in its author's own words, and links the lines it describes at a pinned revision. It never contains upstream code and never suggests copying any, whatever the license.

## Write a guide by hand

Start from the scaffold. It creates the files in the right place, with the repository's current revision and license filled in and a prompt in every section:

```sh
node cli.mjs goals                                   # find the technique's id
node cli.mjs new owner/repo --technique ocean-waves
```

For a technique the catalog has never mapped, say where it belongs:

```sh
node cli.mjs new owner/repo --technique tidal-pools --goal add-water --title "Tidal pools" --category Water
```

For a second approach to the same technique from the same repository, add `--variant "two to five words"`.

Then:

1. Write every section marked `TODO`. The sections are defined in [lib/guide.mjs](lib/guide.mjs).
2. Cite at least two line ranges in `evidence`. Each is 1 to 60 lines in one file, with a `symbol` that appears in those lines.
3. Run the check. `--fix` writes what can be derived: `id`, `files`, `blobs`, `license` and `verified_at`.

   ```sh
   node cli.mjs check --changed --live --fix
   ```

4. Optional: put a picture next to the file, with the same name and `.jpg`, `.png` or `.webp`.
5. Open a pull request. The template asks where people noticed the repository.

## What the check looks at

`node cli.mjs check` is what a reviewer would otherwise do by hand. The same check runs on every pull request and writes its result there as one comment.

Without `--live` it reads only the content folder: file names and ids, the goal each technique hangs from, every section present and not a stub, citations well formed, packs that point at guides that exist, and nothing in the folder that is not a plain JSON file, a picture or a text file.

With `--live` it also compares each changed guide with its repository on GitHub:

- the repository is public and its owner has not opted out
- the pinned revision exists, and every cited file is in it
- every cited range exists, and its `symbol` is in those lines
- `blobs` and `license` match what GitHub reports
- no run of more than 18 tokens is shared with the cited code
- whether people noticed it: its stars, or a Hacker News post that travelled

The last one never fails a pull request. When nothing automatic shows it, the summary says so and the reviewer opens the link the contributor gave.

What is left for the reviewer is what a machine cannot judge: whether the mechanism is right, and whether the guide is deep enough to build from.

## Where things live

```
content/goals.json
content/techniques/<technique-id>/technique.json
content/techniques/<technique-id>/implementations/<owner-repo>.json
content/techniques/<technique-id>/implementations/<owner-repo>.jpg   (optional)
content/packs/<pack-id>.json
```

`goals.json` lists each goal, written as "I want to…", with the techniques under it. A technique is listed there even before it has a guide, which is how the site shows what is still missing.

`technique.json` holds `id`, `title`, `category`, `goal` and a one-sentence `summary`. An implementation holds the guide's sections, plus `technique`, `repo`, a full 40-character `sha`, `tech`, `license` (the SPDX id GitHub reports, or `null`), `origin` (`curated`, `community` or `pipeline`), `verified_at`, `evidence`, `files` and `blobs`. `variant` names this repository's approach in two to five words. The first guide to a technique can go without one. A second approach from the same repository is named `<owner-repo>--<variant>.json`.

## Turn a proposal away with a reason

Pipeline pull requests carry a report: how notable the subsystem is, what the audit could not confirm, where the repository was found. If you close one, add a label so the pipeline learns: `shallow`, `wrong`, `duplicate` or `not-notable`.

## Code

Plain ES modules, no build step for the local app. `npm run format` applies the house style. Everything in `pipeline/` except `node.mjs` must run without Node APIs, because the same code runs on Cloudflare Workers. `npm test` runs offline. `npm run smoke` drives the app in a browser.

## The changelog

The site's Changelog page lists everything added and removed. Guides, techniques and packs get there by themselves: the build reads the repository's history, so a file that reaches or leaves `main` is listed on that day. A change to the site, the MCP server, the command line or the pipeline needs one line of its own, added at the top of `docs/site/changes.json` in the same pull request: the day, `added`, `removed`, `changed` or `fixed`, the part it belongs to, and one sentence for the person using it.

## For whoever runs a copy

Issue forms and the pipeline rely on labels that a new repository does not have. Create them once:

```sh
node scripts/labels.mjs owner/name
```

The pull request check is [.github/workflows/guide-check.yml](.github/workflows/guide-check.yml). It starts when CI starts on a pull request, and runs with a token that can comment, so it never runs anything from the pull request: it checks out the default branch and reads the contributor's files as data. On a first pull request from a new contributor it starts once a maintainer approves the run of CI.
