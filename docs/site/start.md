Blueprint Bin is a catalog of engineering guides to game-engine techniques. Each guide explains how one open-source project builds one thing, such as an FFT ocean, a navmesh or rollback netcode, and links the exact lines it describes at a pinned revision.

It is built for coding agents and the people who direct them. An agent looks up a part, reads how a real implementation does it, and builds its own version in your project. It does not start from nothing, and it does not copy.

## How the catalog is laid out

- **Goals** say what you want, in your words: "I want to add water, oceans and rivers to my game".
- **Techniques** get you there: ocean waves, water surface effects, buoyancy.
- **Implementations** are one repository's approach to a technique, ranked against the others. Each one is a guide.
- **Packs** are sets of guides meant to be built together, in order.

## Three ways to use it

| Way          | Good for                                   | Start                           |
| ------------ | ------------------------------------------ | ------------------------------- |
| This site    | Browsing, and copying a prompt into any AI | [Pick a goal](#explore)         |
| MCP          | An agent that looks things up by itself    | [Connect your agent](#docs/mcp) |
| Command line | Scripts, and working offline from a clone  | [Command line](#docs/cli)       |

The shortest path on the site: type what you need in the search box, press Enter, then press **Copy for AI**. Paste the result into your agent.

## The one rule

Guides explain. They never contain upstream code and never suggest copying it, whatever the license. A license is shown as a fact about the source, not as permission. Your agent reads how something works and writes its own.

## Where next

- [Connect your agent](#docs/mcp) over MCP, in one line.
- [Reading a guide](#docs/guides): what each section is for.
- [Add to the catalog](#docs/contribute): suggest a repository or write a guide.
- [If your repository is here](#docs/owners): what is shown, and how to take it out.
