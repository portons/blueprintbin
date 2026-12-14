<!--
Keep the part that fits and delete the other. One guide, or one change, per pull request.
A check reads the content you changed and writes a summary here for the reviewer.
-->

## A guide

- Repository:
- Where people noticed it (a post, a front page, a curated list, or its star count):
- What kind: a new technique / another implementation of a technique / a fix to a guide

- [ ] I started from `node cli.mjs new owner/repo --technique <id>`, or edited an existing file
- [ ] `node cli.mjs check --changed --live` passes
- [ ] The guide is in my own words. It holds no upstream code and never suggests copying any
- [ ] Anything I recommend beyond what the code does is marked as a proposed choice

## A change to the site, the MCP server, the command line or the pipeline

- What changes for the person using it:
- The issue it answers, if there is one:

- [ ] `npm test` passes
- [ ] A line in `docs/site/changes.json` says what was added, removed, changed or fixed
- [ ] I saw it working, and say where: in a browser, in a terminal, or from an agent
- [ ] Nothing in `pipeline/` except `node.mjs` uses a Node API
