Nobody has to sign in to read, search, copy a prompt or connect an agent.

## What signing in adds

- Votes and comments on implementations, shared with everyone
- Likes and packs that follow you across devices
- A token that lets your agent vote and comment as you
- With GitHub, a button that files the removal of your own repository, already verified

What you saved on a device before signing in moves to your account the first time you do.

You can sign in with GitHub, Google or X.

## What is kept

- From the provider, only a public profile: an id, a display name, a handle and a picture. No email address, and no access to anything else in that account. The provider's token is used once to read the profile and then dropped.
- What you do here: your votes, comments, likes and packs.
- A hash of your agent token, if you made one. The token itself is not kept.
- A session cookie that lasts 30 days.

## Counts

The site counts how often a guide is copied, downloaded or read by an agent over MCP, once per visitor per guide per day for each. To do that it keeps a one-way hash for the rest of that day. It never stores an address, and the previous day's marks are deleted daily.

The MCP endpoint counts the agents that use it, once per client per day, by the name the client sends. It uses the same kind of one-day mark.

Visits to the site are counted with Cloudflare Web Analytics. Cloudflare, which also serves the site, adds a small script to the page. It sets no cookie, keeps no profile of you and does not follow you to other sites.

Beyond that the site loads nothing from third parties. The one exception is the cited source lines of a guide, which your browser reads from GitHub when you open one.

## Your comments

You can hide any comment you wrote. A moderator can hide any comment.

## Tokens

A token starts with `pb_` and is shown once. Creating a new one retires the old one. [Connect your agent](#docs/mcp) shows how to use it.
