Reading is open to everyone. The address is:

```text
{{mcp}}
```

## Connect

Each app keeps its own list of servers, so connect every app you want to use it from. Adding it to Claude Code does not add it to the Claude app, and the other way round.

- **Claude and ChatGPT, the chat apps,** draw cards in the chat that you can act on. They are connected in the app's settings, not from a terminal.
- **Claude Code, Codex, Cursor and VS Code** get every tool and answer in text. They do not draw cards.

### Claude, on the web and the desktop app

1. Open **Settings**, then **Connectors**.
2. Press **Add custom connector**, name it Blueprint Bin and paste the address above.
3. Press **Add**.
4. In a new chat, press **+**, open **Connectors** and switch Blueprint Bin on.

Then ask for a technique, such as "show me Blueprint Bin techniques for ocean waves", and the answer comes as cards. On a Team or Enterprise plan an owner adds the connector first, under Organization settings.

### ChatGPT

1. Open **Settings**, then **Apps**, then **Advanced settings**, and switch **Developer mode** on.
2. Press **Create app** and paste the address above as the MCP server URL. No authentication is needed to read.
3. In a new chat, pick Blueprint Bin from the tools menu.

Developer mode needs a paid plan.

### Claude Code

Text answers, no cards.

```sh
claude mcp add --transport http blueprintbin {{mcp}}
```

### Codex

```sh
codex mcp add blueprintbin --url {{mcp}}
```

### Cursor

Put this in `.cursor/mcp.json` in your project, or in `~/.cursor/mcp.json` to have it in every project.

```json
{
  "mcpServers": {
    "blueprintbin": { "url": "{{mcp}}" }
  }
}
```

### VS Code

```sh
code --add-mcp '{"name":"blueprintbin","type":"http","url":"{{mcp}}"}'
```

Or put this in `.vscode/mcp.json` in your project.

```json
{
  "servers": {
    "blueprintbin": { "type": "http", "url": "{{mcp}}" }
  }
}
```

### Anything else

Add a remote MCP server that uses the streamable HTTP transport, at the address above. The server keeps no session, so there is nothing to renew and nothing that expires. It answers the current protocol revision (2026-07-28, where every request stands on its own) and the earlier ones that open with `initialize`. Requests are `POST` only.

## Try it

Ask your agent for something like this:

- "Use Blueprint Bin to find how open-source projects build ocean waves, and compare the implementations."
- "Get the Blueprint Bin guide for rollback netcode and plan how it would fit this project. Don't write code yet."
- "Take the Blueprint Bin Implement prompt for `ocean-waves`, targeting Rust and wgpu, and follow it."

## Cards in the chat

In a chat app that supports MCP Apps, such as Claude or ChatGPT, the agent does not only describe what it found. It calls `show_techniques` and you get cards in the conversation: each technique with its picture, its implementations ranked, and for each one the repository, the stack, the upstream license, when it was last checked and how many of its claims the audit found supported.

From a card you can:

- pick an implementation and press **Implement in this chat**, **Research** or **Improve**, with a target stack if you want one. The request goes into the conversation and the agent fetches the handoff prompt and follows it.
- copy the same prompt, to paste into a coding agent somewhere else.
- read the whole guide without leaving the chat.
- open the page on the site.
- vote for an implementation and save it to your account, when the connection carries your token.

A pack shows its guides in the order they are meant to be integrated. An app that cannot draw cards gets the same list as text, so nothing is lost there.

## Tools

{{tools}}

## Let your agent vote and comment as you

Reading needs nothing. Voting, saving, commenting and suggesting a repository happen in someone's name, so they need a personal token.

1. Sign in on the site.
2. Open your account menu and press **Create a token**. It starts with `pb_` and is shown once. The site also shows the connect line with the token already in it.
3. Send it as a header with every request.

For Claude Code:

```sh
claude mcp add --transport http blueprintbin {{mcp}} --header "Authorization: Bearer pb_your_token"
```

For Codex, which reads the token from an environment variable:

```sh
export BLUEPRINTBIN_TOKEN=pb_your_token
codex mcp add blueprintbin --url {{mcp}} --bearer-token-env-var BLUEPRINTBIN_TOKEN
```

For the Claude app, remove the connector and add it again, and in the **Request headers** part of the dialog add a header named `Authorization` with the value `Bearer pb_your_token`. The cards then show their vote and save buttons.

For Cursor and VS Code, add a `headers` object next to `url`:

```json
"headers": { "Authorization": "Bearer pb_your_token" }
```

Creating a new token retires the old one. Only a hash of the token is kept. What an agent posts is marked as written through an agent.

Each person gets a daily allowance: 10 suggestions, 30 comments, 200 votes and 400 saves. One address may send 240 requests a minute.

Chat apps that only take an address, with no place for a header, can read and show cards. Voting and saving from there wait for sign-in through the app itself, which is not built yet.

## From a clone, offline

The same tools run from a clone of the repository, reading the catalog in the folder. See [Command line](#docs/cli) for the clone itself.

```sh
claude mcp add blueprintbin -- node /path/to/blueprintbin/mcp.mjs
```

To send votes and comments from the local server to the shared site, set `BLUEPRINTBIN_API` to `{{site}}/api` and `BLUEPRINTBIN_TOKEN` to your token.

## If something goes wrong

| What you see                                                | What it means                                                                 |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A page of plain text when you open the address in a browser | The address answers agents. The text repeats the connect lines.               |
| "This needs a personal token"                               | The tool writes in someone's name. Create a token and send it as shown above. |
| "This token is not known"                                   | The token was replaced by a newer one. Connect again with the new one.        |
| "Too many requests"                                         | One address sent more than 240 requests in a minute. Wait a minute.           |
| An answer with `next_offset`                                | There is more. Call `search_techniques` again with that `offset`.             |
| "That is enough for today"                                  | The daily allowance is used up. It resets the next day, UTC.                  |
