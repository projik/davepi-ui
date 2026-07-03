---
'create-davepi-ui': minor
---

Add `--agent-url <url>` to the scaffolder. When passed, it writes `VITE_AGENT_URL` into the generated `.env`, which the app config reads into `config.agent.url` — so the scaffolded admin's dashboard becomes a chat panel wired to a `@davepi/agent` process. `create-davepi-app` passes this automatically for templates that ship an agent (default agent HTTP port `:5060`); omit it for a plain resource dashboard.
