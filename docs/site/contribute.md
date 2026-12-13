Every way in has a preset, so that what arrives is already in a shape that is quick to review. Pick the one that fits.

| You want to                                                      | Do this                                                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Point Blueprint Bin at a repository                              | [Suggest a repository]({{repo}}/issues/new?template=1-suggest-repo.yml)           |
| Ask for a technique nobody covered                               | [Ask for a technique]({{repo}}/issues/new?template=2-request-technique.yml)       |
| Say a guide is wrong or thin                                     | [Report a problem with a guide]({{repo}}/issues/new?template=3-guide-problem.yml) |
| Propose a change to the site, the MCP server or the command line | [Propose a feature]({{repo}}/issues/new?template=4-feature.yml)                   |
| Report something broken                                          | [Report a bug]({{repo}}/issues/new?template=5-bug.yml)                            |
| Write a guide yourself                                           | Scaffold it, check it, and open a pull request, as below                          |

The site links to these forms with the fields already filled in: from a search that found nothing, from a technique with no guide yet, and from every guide's page. An agent connected over MCP can suggest a repository with the `suggest_repository` tool.

## What gets in

A repository is only studied once there is proof that people noticed it: a post that travelled, a front page, a place on a curated list, or at least 100 stars. This keeps the catalog from filling up with projects nobody has tried. A repository without proof waits, and comes back when proof arrives.

A guide explains how the technique works, in its author's own words, and links the lines it describes at a pinned revision. It never contains upstream code.

## Write a guide by hand

You need a clone and Node.js 22 or later. See [Command line](#docs/cli).

Start from the scaffold. It creates the files in the right place, with the repository's current revision and license filled in and a prompt in every section.

```sh
node cli.mjs goals
node cli.mjs new owner/repo --technique ocean-waves
```

For a technique the catalog has never mapped, say where it belongs:

```sh
node cli.mjs new owner/repo --technique tidal-pools --goal add-water --title "Tidal pools" --category Water
```

Then:

1. Write every section marked `TODO`.
2. Cite at least two line ranges. Each is 1 to 60 lines in one file, with a symbol that appears in those lines.
3. Run the check. `--fix` fills in what can be derived.
4. Open a pull request. The template asks where people noticed the repository.

```sh
node cli.mjs check --changed --live --fix
```

## What the check looks at

The same check runs on every pull request and writes its result there as one comment for the reviewer.

- The repository is public and its owner has not opted out.
- The pinned revision exists, and every cited file is in it.
- Every cited range exists, and its symbol is in those lines.
- The license matches what GitHub reports.
- No run of more than 18 tokens is shared with the cited code.
- Whether people noticed the repository: its stars, or a Hacker News post that travelled.

The last one never fails a pull request. When nothing automatic shows it, the reviewer opens the link you gave.

What is left for a person is what a machine cannot judge: whether the mechanism is right, and whether the guide is deep enough to build from.
