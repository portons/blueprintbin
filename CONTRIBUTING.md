# Contributing

## Suggest a repository

Open a "Suggest a repository" issue. The pipeline picks it up, checks that the repository has been noticed (a post that travelled, a front page, a curated list or real star counts), and drafts guides for a maintainer to review. A maintainer can add the `vouched` label to wave a suggestion past that check.

## Add or fix a guide by hand

Each implementation is one file:

```
content/goals.json
content/techniques/<technique-id>/technique.json
content/techniques/<technique-id>/implementations/<owner-repo>.json
content/techniques/<technique-id>/implementations/<owner-repo>.jpg   (optional)
content/packs/<pack-id>.json
```

`goals.json` lists each goal, written as "I want to…", with the techniques under it. A technique is listed there even before it has a guide, which is how the site shows what is still missing.

`technique.json` holds `id`, `title`, `category`, `goal` and a one-sentence `summary`. An implementation holds the guide fields defined in [lib/guide.mjs](lib/guide.mjs), plus `technique`, `variant` (two to five words naming this repository's approach), `repo`, a full 40-character `sha`, `tech`, `license` (the SPDX id GitHub reports, or `null`), `origin` (`curated`, `community` or `pipeline`), `verified_at`, `evidence`, `files` and `blobs`. A second approach from the same repository to the same technique is named `<owner-repo>--<variant>.json`.

Before you open a pull request:

1. Every `evidence` range is 1 to 60 lines in one file at the pinned `sha`, and its `symbol` appears in those lines. Cite at least two ranges.
2. `blobs` maps each cited path to its blob id at that `sha`. The refresh job uses it to notice upstream changes.
3. The guide describes the mechanism in prose and formulas. Identifiers and constants are fine. It contains no upstream code and never suggests copying any.
4. Mark anything that is your recommendation as a proposed choice, apart from what the code does.
5. `npm test` passes, and `node tests/verify-sources.mjs` passes for your entry.

## Turn a proposal away with a reason

Pipeline pull requests carry a report: how notable the subsystem is, what the audit could not confirm, where the repository was found. If you close one, add a label so the pipeline learns: `shallow`, `wrong`, `duplicate` or `not-notable`.

## Code

Plain ES modules, no build step for the local app. `npm run format` applies the house style. Everything in `pipeline/` except `node.mjs` must run without Node APIs, because the same code runs on Cloudflare Workers.
