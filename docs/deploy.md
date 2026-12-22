# Publishing Blueprint Bin on Cloudflare

One Worker does three jobs: it serves the site from `dist/`, answers a small API under `/api`, and runs the pipeline on a schedule. The ledger is a D1 database. Keys are Worker secrets and never enter the repository.

Scheduled runs make more than 50 outbound requests, so the Worker needs the Workers Paid plan.

## Once

```sh
npx wrangler login
npx wrangler d1 create blueprintbin
```

Put the database id it prints into `wrangler.jsonc`, and set `BLUEPRINTBIN_REPO` there to the repository's `owner/name`.

```sh
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put BLUEPRINTBIN_GITHUB_TOKEN
npx wrangler secret put ADMIN_TOKEN
```

`BLUEPRINTBIN_GITHUB_TOKEN` is a fine-grained token for the Blueprint Bin repository with read and write access to contents, pull requests and issues. Optional: `X_BEARER_TOKEN`, `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`.

## Optional sign-in

Nobody has to sign in to read. Signing in adds shared votes, comments, likes and packs that follow the person across devices, a token for their agent and, with GitHub, one-click removal of their own repository. What someone saved on a device before signing in moves to their account the first time they do. A provider turns on when its client id and secret are set. Only a public profile is requested and kept: id, display name, handle and avatar address.

```sh
npx wrangler secret put SESSION_SECRET        # any long random string
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put X_CLIENT_ID
npx wrangler secret put X_CLIENT_SECRET
```

| Provider | Where to create the app                                                                      | Callback URL                              | Scopes                  |
| -------- | -------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------- |
| GitHub   | Settings → Developer settings → OAuth Apps                                                   | `https://<site>/api/auth/github/callback` | `read:user`             |
| Google   | Google Cloud console → Google Auth Platform → Clients → OAuth client, type Web application   | `https://<site>/api/auth/google/callback` | `openid profile`        |
| X        | console.x.com → Apps → your app → User authentication settings, type "Web app", confidential | `https://<site>/api/auth/x/callback`      | `users.read tweet.read` |

Google only lets the app be published, so that anyone can sign in, once the Branding page of the Auth Platform has a home page, a privacy policy link and the site as an authorised domain. The privacy link can be the site's own Accounts and privacy page, `https://<site>/docs/accounts`. Leave the logo empty: an app with a logo has to pass Google's verification first.

X bills its API by use, from credits bought in its console. Each sign-in reads one profile, which X prices at $0.01 (December 2026, [X API pricing](https://docs.x.com/x-api/getting-started/pricing)). GitHub and Google charge nothing for a sign-in.

Name the moderators in `wrangler.jsonc` under `vars`, as `BLUEPRINTBIN_ADMINS`: `"github:someone,x:someone"`. A moderator can hide any comment.

The three sign-in flows are covered by tests against stand-in providers. Against the real providers, GitHub and X have been run end to end and Google as far as its consent page. For a local trial without the apps above, put `SESSION_SECRET` and `DEV_LOGIN=1` in `.dev.vars`: the site then offers a test account. Never set `DEV_LOGIN` on the deployed Worker.

Create the labels the issue forms and the pipeline rely on. GitHub drops a label a form names when the repository does not have it:

```sh
node scripts/labels.mjs owner/name
```

## Each release

Every update to `main` deploys itself. The `deploy` job in `.github/workflows/ci.yml` runs once the tests pass, so the site and the pipeline's view of the catalog match the repository. It needs two secrets, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` from Cloudflare's "Edit Cloudflare Workers" token template. Pull requests never reach that job.

Actions secrets are kept in an environment named `production` (Settings, Environments), limited to the `main` branch, and the repository itself holds none. A workflow pushed to any other branch therefore gets no keys. `main` takes changes only through a pull request approved by a code owner (`.github/CODEOWNERS`), so the workflows that do get the keys cannot change without that review.

By hand it is one command, which builds `dist/` and deploys:

```sh
npm run deploy
```

The build takes two addresses from `package.json`: `repository`, for the links to issue forms, and `homepage`, the published site's own address. A fork sets `BLUEPRINTBIN_REPO=owner/name` and `BLUEPRINTBIN_SITE=https://its.site` for the build instead.

The site's address also goes into the tags that give a shared link its picture, `public/social.png`. That picture and the icons beside it are drawn by `npm run brand` from the site's own page, so run it again after the mark, the name or the tagline changes.

The site's Docs tab is written in [docs/site/](site). The build also publishes those pages as Markdown at `/docs/<page>.md` and an index at `/llms.txt`, for agents that read a site before they connect to it.

## The www address

The site's pages are static assets, which Cloudflare serves before any Worker code runs, so the main Worker cannot redirect `www`. A second, tiny Worker does. `worker/www.mjs` answers every request with a permanent redirect to the bare address, path and query kept, and `wrangler.www.jsonc` gives it the `www` address. Put your own address there, then deploy it once:

```sh
npm run deploy:www
```

Cloudflare creates the DNS record and the certificate. It needs deploying again only when `worker/www.mjs` changes.

## What runs when

| Schedule               | Job                                                             |
| ---------------------- | --------------------------------------------------------------- |
| minute 7 of every hour | discover, triage, pull request outcomes, removal requests       |
| every 10 minutes       | one map or one draft, under the day's caps                      |
| 04:23 UTC daily        | forget old visit marks, then update the "Pipeline digest" issue |

## API

| Route                                                                         | Use                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/status`                                                             | the digest as Markdown                                                                                                                                                                                                                             |
| `GET /api/status.json`                                                        | the digest as data                                                                                                                                                                                                                                 |
| `POST /api/miss` `{ "q": "..." }`                                             | the site reports a search that found nothing                                                                                                                                                                                                       |
| `GET /api/me`                                                                 | who is signed in, and which sign-in providers are on                                                                                                                                                                                               |
| `GET /api/auth/<provider>/start`                                              | begin sign-in with `github`, `google` or `x`                                                                                                                                                                                                       |
| `GET /api/state`                                                              | everything the page needs in one request: who is signed in, votes, likes, download, copy and agent-read counts, and the person's own packs                                                                                                         |
| `GET /api/votes`, `POST /api/vote` `{ "id": "..." }`                          | everyone's votes; cast or take back yours                                                                                                                                                                                                          |
| `POST /api/like` `{ "id": "..." }`                                            | save a technique, guide or pack to your account. Likes are counted for everyone                                                                                                                                                                    |
| `POST /api/packs` `{ "packs": [...] }`                                        | keep your own packs with your account                                                                                                                                                                                                              |
| `POST /api/count` `{ "what": "download", "id": "..." }`                       | count a download or a prompt copy, once per visitor per item per day. No address is stored, only a keyed hash that is deleted the next day                                                                                                         |
| `GET /api/comments?id=`, `POST /api/comment` `{ "id": "...", "text": "..." }` | comments on one guide                                                                                                                                                                                                                              |
| `POST /api/comment/hide` `{ "key": "..." }`                                   | hide a comment: its author or a moderator                                                                                                                                                                                                          |
| `POST /api/token`                                                             | a token for the signed-in person's agent. Send it as `Authorization: Bearer pb_...`                                                                                                                                                                |
| `POST /api/mcp`                                                               | the MCP endpoint for coding agents (streamable HTTP, one request at a time, nothing kept between calls). Open for reading. Voting, commenting and suggesting a repository need the person's token, and a person can suggest ten repositories a day |
| `GET /api/usage`                                                              | the agents that used the MCP endpoint, per day for the last 30 days, as text. Each client is counted once a day. For a signed-in moderator                                                                                                         |
| `POST /api/removal` `{ "repo": "owner/name" }`                                | the repository's owner, signed in with GitHub, takes it out                                                                                                                                                                                        |
| `POST /api/suggest` `{ "repo": "owner/name", "x": "...", "likes": 0 }`        | queue a repository. Needs `Authorization: Bearer <ADMIN_TOKEN>`                                                                                                                                                                                    |
| `POST /api/run` `{ "job": "hourly" }`                                         | run `hourly`, `work` or `daily` now. Needs the admin token                                                                                                                                                                                         |

## Try it locally

```sh
npm run build
npx wrangler dev --test-scheduled
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=7+*+*+*+*"
```

Local secrets go in `.dev.vars`, which git ignores.

## Where the model budget comes from

Checked against the providers' own pages on 13 December 2026.

**OpenAI.** ChatGPT Pro includes monthly API credits equal to the plan price: $100, $200 or $500. They are not automatic. The subscription owner claims them once, in ChatGPT under Settings → Billing, after the subscription has been active for seven days, and links one API organization. Credits arrive at each renewal and expire at the end of that billing cycle. They pay for the Responses API, images and built-in tools. They do not pay for Codex used through an API key, and they do not raise signed-in Codex limits. The pipeline calls the Responses API directly for that reason. Source: [API credits benefit for eligible ChatGPT subscriptions](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

Signed-in Codex has a much larger allowance, but OpenAI's guide on [Codex account auth in CI/CD](https://developers.openai.com/codex/auth/ci-cd-auth) says not to use it for public or open-source repositories. Use it for runs on your own machine only.

**Google.** Google AI Ultra includes monthly Google Cloud credits usable for the Gemini API: $40 on Ultra 5x, $100 on Ultra 20x. The primary subscriber claims them in Google AI Studio under "Claim monthly credits", which needs a Cloud Billing account with at least $5 prepaid. Each grant lasts 12 months and grants stack. The subscription's own quota covers the Gemini app, AI Studio and Antigravity. It does not cover API calls. Source: [Google AI plans](https://aistudio.google.com/docs/google-ai-plans).

So the hosted pipeline uses an OpenAI key from the organization that holds the Pro credits for mapping, drafting and pictures, and a Gemini key on the billing account that holds the Ultra credits for auditing. Without a Gemini key the audit runs on the OpenAI setting too.
