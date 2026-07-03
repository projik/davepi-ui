---
'@davepi/ui-core': minor
'@davepi/ui-react': minor
---

Detect a `@davepi/agent` and turn the dashboard into a chat panel.

When the app config declares an agent and it is reachable, the admin portal replaces the dashboard's resource-card grid with a standard AI chat interface wired to the agent. If the agent is a team, you chat with the leader — delegation happens server-side, so the browser always talks to the one `POST /chat` endpoint.

- `@davepi/ui-core`: new `AgentConfig` on `DavepiUiConfig.agent` (`url`, optional `enabled` / `title` / `placeholder`).
- `@davepi/ui-react`: new `useAgent()` hook (reads `config.agent`, probes the agent's `GET /health` for liveness + identity, and reports `available` so a down agent transparently falls back to the plain dashboard), plus a standalone agent client (`probeAgent`, `streamAgentChat`, and the `AgentInfo` / `AgentChatEvent` / `AgentRenderPayload` / `ChatMessage` types). The client is decoupled from the davepi HTTP client because the agent is a separate process; chat runs as the agent's configured identity.
- `@davepi/ui-app-react` (template): a new `AgentChat` component (streaming text, tool-call chips, `render_table` tables, team roster in the header) and a `DashboardPage` that swaps to it when `useAgent().available`. Reads the agent base URL from `VITE_AGENT_URL` (auto-wired by create-davepi-app for templates that ship an agent).
