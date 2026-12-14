Most guides start in a pipeline that runs on a schedule. A person reviews every result before it is published.

## Where repositories come from

- GitHub searches under game and graphics topics
- New repositories from people already in the catalog
- Links added to curated lists and newsletters
- Posts on Hacker News, Reddit and X that link a repository
- [Suggestions](#docs/contribute) from people and their agents
- Searches on this site that found nothing, which count as demand

## What gets one in

A repository gets a model's time only when there is proof that people noticed it. One of these is enough:

- a post on X that links it, with at least 50 likes
- a Hacker News post with at least 30 points
- a Reddit post with at least 50 points
- a place on a watched curated list or newsletter
- at least 50 stars
- a maintainer vouching for it

A repository without proof is turned away as "no traction yet". It comes back when new proof arrives.

## From repository to guide

1. **Map.** A model reads the repository's layout and names the subsystems worth a guide, each tied to a goal in the catalog.
2. **Draft.** A model writes the guide from the source, citing the lines each claim rests on. Citations that do not hold are repaired or the draft is dropped.
3. **Audit.** A second model checks every factual claim in the draft against the cited lines and marks it supported, unsupported or contradicted. The share of supported claims is shown on the guide.
4. **Overlap check.** The draft is compared with the cited code. A run of more than 18 shared tokens fails it, because a guide explains and does not reproduce.
5. **Review.** The result is proposed as a pull request with a report. A person reads it against the source and accepts it or turns it away with a reason, which the pipeline learns from.

## After publishing

Once a day, every guide is compared with its repository, and the catalog is brought up to date without waiting for anyone. Each change is a line in the changelog.

| What changed upstream                  | What happens                                                               |
| -------------------------------------- | -------------------------------------------------------------------------- |
| Nothing in the cited files             | Nothing. The guide's "Checked" date moves to today                         |
| The cited lines moved                  | The guide moves to the new revision, with the new line ranges              |
| The cited logic changed                | The guide is drafted and audited again, and replaces the old one           |
| The new draft fails its audit          | The guide stays pinned to the code it describes, marked "upstream changed" |
| A cited file or the repository is gone | The guide is marked, and its pinned links stay                             |
| The repository was archived            | The guide is marked                                                        |
| The license changed                    | The guide shows the new license                                            |
| The owner [opted out](#docs/owners)    | The repository and its guides are removed                                  |

The pipeline's code is in the repository, in `pipeline/`. `docs/pipeline.md` there covers running it yourself.
