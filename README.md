# Open Agentic Web Challenge — working repo

Gokul Jawahar's entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)
(Cognizant × Devpost). **Deadline: 11 Jan 2027, 9:30 PM IST.**

> **Status: base template.** `site/` currently holds the upstream Little Oven Pizza agentified
> example as a working baseline. It will be replaced by our own project once the idea is locked.

## What's here

| Path | What it is |
|---|---|
| `site/` | The open agentic website that gets deployed (HTML/CSS/JS + agent network JSON + browser runtime) |
| `site/agent-manifest.json` | Public manifest: entry agent (`front_man`), network file, LLM router defaults, linking |
| `site/*.network.json` | The agent network (data only: agents, instructions, tools) — must contain no secrets |
| `site/runtime/` | Browser runtime that executes the network with the visitor's own LLM key |
| `site/site-actions.js` | Site functions exposed to the agents as tools (read / write / irreversible) |
| `site/tests/` | Node tests with a scripted model (no LLM calls) |
| `skills/agentify-website/` | Upstream skill a coding agent follows to agentify a site |
| `docs/` | MVP spec, quickstart and LLM provider notes (vendored from upstream) |

## Prerequisites

- Node.js **22+** (`nvm install 22`)
- Git
- An LLM to test with — any of:
  - **Connect with OpenRouter** button in the site's settings panel (free `:free` model, no key to copy; use `http://localhost`)
  - **Otari** — registrants can claim free credits (first 100) via the voucher sent to participants; redeem on the otari.ai billing page
  - **Ollama** locally: `ollama pull gemma4:e4b`, Provider URL `http://127.0.0.1:11434/v1` (local testing only)

## Run locally

```bash
npm run dev     # serves site/ at http://localhost:8080
npm test        # runs the site's Node tests (no LLM calls)
```

Open the page, expand **⚙ AI model settings**, connect a provider, then **Save and start**.

## Deploy

Every push to `main` runs the tests and publishes `site/` to GitHub Pages
(`.github/workflows/pages.yml`). Enable once: **Settings → Pages → Source: GitHub Actions**.

## Submission checklist

- [ ] Public URL of the agentic site (GitHub Pages)
- [ ] Conforming public `.json` agent network + runtime + chat interface + BYOK settings
- [ ] Agents act on the site; optionally call / are called by other agentic sites
- [ ] Text description of features
- [ ] Demo video < 2 min on YouTube, running in a browser, narrated by me (no AI voice, no copyrighted music)
- [ ] Screenshots
- [ ] If using Otari: account email + one problem faced and how Otari could improve
- [ ] Judges' note: "⚙ AI model settings → Connect with OpenRouter (free)"

## Keeping upstream in sync

Upstream changes often. To refresh the runtime/skill:

```bash
git clone --depth 1 https://github.com/cognizant-ai-labs/agentic-web /tmp/agentic-web
cp -R /tmp/agentic-web/skills/agentify-website skills/
cp -R /tmp/agentic-web/skills/agentify-website/runtime/. site/runtime/
npm test
```

## License

Apache-2.0. Includes upstream material from
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) — see `NOTICE`.
