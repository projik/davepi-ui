---
'@davepi/ui-core': minor
---

Mirror the davepi backend's new `/_describe` manifest fields: `DescribeSchemaEntry.stateMachines` (per-field `{ initial?, states, transitions }` graphs) and `DescribeEndpoints.mcp` (MCP tool names exposed for the resource). `SchemaRegistry` gains two helpers on top: `stateMachine(path, field)` returns the declared graph or `undefined`, and `transitionsFrom(path, field, currentState)` returns the legal next states (`[]` for terminal / unknown states or when no machine is declared), so UIs can render state-transition buttons straight off the manifest.
