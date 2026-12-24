# The content pipeline

The pipeline grows the catalog and keeps it tied to living code. It runs the same way from the command line and on a schedule in a Cloudflare Worker. Every run ends in proposals. A proposal that passes the guide check and the tests is merged by itself; one that does not stays open with its report.

```
feeds → discover → triage → map → draft → verify → propose → guide check → merged
                                              ↑
                         daily check of every guide (upkeep)
```

## Stages

| Stage    | Model                                | What it does                                                                                                                                                                                                                                                            |
| -------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discover | none                                 | Reads the feeds and records each repository it sees, with any proof of traction the feed carries.                                                                                                                                                                       |
| Triage   | none                                 | Reads GitHub metadata, turns away what does not belong, and scores the rest.                                                                                                                                                                                            |
| Map      | small                                | Reads the file tree, the README and a declaration index of the 36 most telling files. Names up to six subsystems and places each in the taxonomy: an existing technique and this repository's variant of it, or a new technique under one of the goals, or not notable. |
| Draft    | strong                               | Writes the guide from up to five files, with the schema, directions and validation in `lib/guide.mjs`. An implementation of a known technique also gets a section on how it differs.                                                                                    |
| Verify   | second model                         | Measures text shared with the source and rejects copies. Then a different model lists the guide's factual claims and marks each supported, unsupported or contradicted against the cited lines. A failed audit sends the notes back for one redraft.                    |
| Propose  | small, image                         | Builds the exact content files and a report. Opens a pull request when a repository is configured. Otherwise the proposal waits in the local store.                                                                                                                     |
| Upkeep   | strong, only when cited code changed | Once a day, compares every guide with its repository and brings the catalog up to date in place. See "Keeping guides current".                                                                                                                                          |

## Goals, techniques, implementations

`content/goals.json` is the taxonomy: every goal and the techniques under it, including techniques that have no guide yet. The map stage sees all of it, so a new repository lands in the right place, and a technique the taxonomy has never heard of comes with a proposed goal. Within a technique, implementations are ranked by votes on the published site.

A survey file with ready-made leads can be queued in one step: `node cli.mjs pipeline import <survey.json>`. Each lead carries its technique, variant, goal, rough file locations and proof of traction, and the map stage treats them as hints to confirm.

## Feeds

| Feed          | Reads                                                                                                                                                         | Needs                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `search`      | GitHub repositories under game and graphics topics, pushed in the last 7 days                                                                                 | GitHub token                               |
| `authors`     | New repositories from people already in the catalog, and from `follow`                                                                                        | GitHub token                               |
| `awesome`     | Links added to curated lists since the last look                                                                                                              | GitHub token                               |
| `pages`       | Links added to any page or feed: newsletters, release notes, mirrors                                                                                          | nothing                                    |
| `hn`          | Show HN posts that link a repository, with their points                                                                                                       | nothing                                    |
| `reddit`      | New posts in the listed subreddits                                                                                                                            | `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` |
| `x`           | Recent posts that link a repository and passed the like threshold                                                                                             | `X_BEARER_TOKEN`                           |
| `suggestions` | Open "Suggest a repository" issues. The form's answers travel along: which part is worth a guide, and the goal it serves, become a lead for the mapping stage | a configured repository                    |
| `requests`    | Open "Ask for a technique" issues. Each counts as demand, worth five searches that came up empty, and any repository it links is a sighting                   | a configured repository                    |

The first look at a curated list or page only records what is there. Later looks report what was added.

## Traction

A repository gets a model's time only when there is proof that people noticed it. One of these is enough:

- an X post that links it, with at least 50 likes
- a Hacker News post that links it, with at least 30 points. The `hn` feed finds Show HN posts as they appear, and triage searches Hacker News once for a repository with no other proof
- a Reddit post with at least 50 points
- a place on a watched curated list or newsletter
- at least 20 stars
- a maintainer vouching: running it by hand, `pipeline suggest`, or the `vouched` label on a suggestion, or the owner's login in `vouch` in `pipeline.config.json`, which covers all of that owner's repositories

The thresholds are `traction` in `pipeline.config.json`. A repository without proof is turned away as "no traction yet". It comes back when new proof arrives, when it is seen again after two weeks, or when it is seen again after the star threshold has come down to its star count.

Without `X_BEARER_TOKEN` the pipeline cannot read X. Post evidence then arrives with a suggestion: `pipeline suggest owner/repo --x <post url> --likes <n>`.

## Triage

Turned away, with the reason kept: forks, archived or private repositories, repositories already in the catalog, opted-out repositories, lists, anything off topic, anything a license policy excludes, and anything without traction.

The rest are ranked by `signal × demand × gap × feed`:

- **signal**: stars, stars gained per day, and a push in the last week
- **demand**: searches on the site, the CLI or the MCP server that found nothing, and direct requests
- **gap**: categories with few techniques rank higher
- **feed**: the share of a feed's past proposals that reviewers accepted

## Keeping guides current

A scheduled job, `.github/workflows/upkeep.yml`, runs `blueprintbin pipeline upkeep --write yes` once a day. It looks at each repository once. A repository whose newest commit is the one already seen costs two requests and nothing else. This is the one part of the pipeline that does not wait for a person: what the code decides is written to `main` and deployed, and a guide it cannot bring up to date stays on the revision it describes, where every line it cites still stands, with a badge that says so. The "Daily guide check" issue is open only while a repository is gone, because then the cited lines cannot be read at all, and it closes by itself when that clears.

| Upstream                                      | What happens                                                                                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No new commits, or cited files unchanged      | Nothing. The guide's "Checked" date moves to today.                                                                                                                      |
| Cited lines moved, text unchanged             | The guide moves to the new revision and line numbers. No model is called.                                                                                                |
| Cited logic changed                           | The guide goes back through draft and verify against the new code. It keeps its id, its picture and its votes.                                                           |
| The rewrite fails its checks twice            | The guide stays as it was, pinned to the code it describes, with an "upstream changed" badge. It is tried again on the next two days, then rests until the code changes. |
| A cited file is gone                          | The guide gets an "upstream moved on" badge. The pinned links still work.                                                                                                |
| Repository archived, or gone two days running | The guide gets a badge.                                                                                                                                                  |
| License changed                               | The guide shows the new license, and the change is listed.                                                                                                               |
| Repository carries `blueprintbin-optout`      | The repository and its guides are removed, one repository a run, and it is listed in `content/optout.json`.                                                              |

A badge comes off by itself when its reason goes away. Every change is a line in the changelog. `content/upstream.json` holds what the job knows between runs: for each repository the day it was last checked, the newest commit seen and the license GitHub reported, and for each failed rewrite the code it failed on and how many days it has been tried. At most `caps.drafts` guides are rewritten in one run, and the rest wait for the next.

The job needs two secrets in the repository's `production` environment: `OPENAI_API_KEY` for rewrites, and `BLUEPRINTBIN_GITHUB_TOKEN`, a maintainer's token, to push to a protected `main`. Without the first, changed guides wait and everything else still happens.

`blueprintbin pipeline upkeep` with no `--write yes` only reports. `blueprintbin pipeline refresh` is the older form of the same check, which ends in proposals.

## Opt-out and removal

A removal deletes the repository's guides, removes techniques it leaves empty, takes those out of packs, and adds the repository to `content/optout.json`, which every feed respects. It starts from the `blueprintbin-optout` topic, a "Remove my repository" issue, or `pipeline remove owner/repo`.

## License policy

`licenses` in `pipeline.config.json` limits what the pipeline takes in: `"any"` (the default), `"permissive"`, or a list such as `["MIT"]`. Readers can also filter by license in the gallery, the CLI and the MCP server.

## Commands

```sh
node cli.mjs pipeline help
node cli.mjs pipeline doctor
node cli.mjs pipeline run owner/repo
node cli.mjs pipeline tick
node cli.mjs pipeline status
node cli.mjs pipeline review
node cli.mjs pipeline show <id> --files yes
node cli.mjs pipeline accept <id>
node cli.mjs pipeline reject <id> --reason shallow
```

`tick` does everything once under the day's caps. `run` takes one repository end to end and counts as vouching for it.

## Settings

`pipeline.config.json` holds public settings: feeds, thresholds, caps and models. Keys come from the environment, or from a `.env` file locally.

| Variable                                                               | Use                                                      |
| ---------------------------------------------------------------------- | -------------------------------------------------------- |
| `OPENAI_API_KEY`                                                       | map, draft, brief and pictures by default                |
| `GEMINI_API_KEY`                                                       | verify stage by default                                  |
| `BLUEPRINTBIN_GITHUB_TOKEN`                                            | GitHub reads, and pull requests when a repository is set |
| `BLUEPRINTBIN_REPO`                                                    | the Blueprint Bin repository, as owner/name              |
| `X_BEARER_TOKEN`                                                       | X feed and traction lookups                              |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`                             | Reddit feed                                              |
| `BLUEPRINTBIN_MODEL_MAP`, `_DRAFT`, `_VERIFY`, `_BRIEF`, `_ILLUSTRATE` | `provider:model` for one stage, see below                |
| `BLUEPRINTBIN_PROVIDER`                                                | send every text stage to one provider, such as `codex` or `claude`   |
| `BLUEPRINTBIN_CAP_TOKENS`, `_MAPS`, `_DRAFTS`, `_TRIAGE`               | the day's ceilings                                       |

The text stages run on `openai:gpt-6.2-sol@high`: GPT-6.2 Sol at high reasoning effort. The part after `@` is the reasoning effort for an OpenAI model, such as `low`, `medium` or `high`. Leave it off and the model uses its own default. The audit prefers Gemini, and uses the same OpenAI setting when there is no Gemini key.

Pictures come from `openai:gpt-image-2.6-flare`, OpenAI's faster image model. Each request carries the first three pictures of the catalog, no two from one technique, and asks for their look only, so a new picture sits with the rest. `content/featured.json` decides which techniques come first. A fork that starts with no pictures gets its first ones from the words in `content/thumbnail-style.txt` alone. `blueprintbin pipeline illustrate` draws the picture of every published guide that has none.

With no key set, a local run falls back to the signed-in Codex CLI. That is for your own machine. OpenAI's guidance keeps ChatGPT-plan Codex sign-ins out of automation for public repositories, so the hosted pipeline uses API keys.

Drafting and auditing with different model families is deliberate: the auditor does not share the author's blind spots.

## Cost

Measured on two real runs through the Codex CLI, with tokens estimated from text length: about 10,000 tokens to map a repository and about 55,000 to draft and audit one guide. A redraft adds roughly half again. The default caps are 4 maps, 5 drafts and 3,000,000 tokens a day.

## The crew

The site shows every scheduled job at `/agents`: what it is doing now, what it did last and when it runs next. A job that thinks with a model is an agent with a name (the Librarian, the Auditor, the Illustrator, the Night Watch). The rest are plain code and are listed apart as the clockwork (the feed reader, the pull request check, the deploy, the daily digest). The Worker's own jobs write their lines to the ledger as they run, under `agent/` and `agentlog/`. The jobs on GitHub Actions (the Night Watch, the pull request check, the deploy) report with `blueprintbin pipeline crew <agent> start|step|finish`, which posts to `/api/agents/report` with the token GitHub signs for that workflow run. The site checks the signature, the repository, the workflow file and that it ran from `main`, so no key is shared and a fork cannot speak for an agent. A report that fails is dropped and never fails the job. See `worker/crew.mjs` and `pipeline/crew.mjs`.

## Ledger

Everything the pipeline knows is in a key to JSON store: files under `.local/pipeline/` locally, a D1 table on Cloudflare. `pipeline status` prints the digest: what is queued, what waits for review, what was turned away and why, how each feed is doing and what was spent.
