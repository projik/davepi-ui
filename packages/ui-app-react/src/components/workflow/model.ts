import type { Edge, Node, Connection } from '@xyflow/react';
import {
  Clock,
  FilePen,
  FilePlus,
  FileX,
  GitBranch,
  Globe,
  MousePointerClick,
  Webhook,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * Shared model for the Workflows editor: backend document shapes (the
 * davepi workflow plugin's `workflow` / `workflow_run` resources), the
 * React Flow node/edge mapping, the node-type catalogue that drives the
 * palette + config panel + node renderer, and the client-side mirror of
 * the graph rules the server enforces at activation (single trigger, no
 * cycles, one outgoing edge per non-condition node, branch-labelled
 * condition edges, triggers never a target).
 */

// ---------------------------------------------------------------------------
// Backend document shapes
// ---------------------------------------------------------------------------

export type WorkflowStatus = 'draft' | 'active' | 'paused' | 'archived';

export type WorkflowNodeType =
  | 'trigger_record'
  | 'trigger_schedule'
  | 'trigger_webhook'
  | 'trigger_manual'
  | 'create_record'
  | 'update_record'
  | 'delete_record'
  | 'http_request'
  | 'condition';

export interface BackendWorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label?: string;
  position?: { x: number; y: number };
  config?: Record<string, unknown>;
}

export interface BackendWorkflowEdge {
  id: string;
  source: string;
  target: string;
  branch?: 'true' | 'false';
}

export interface WorkflowDoc {
  _id: string;
  name: string;
  description?: string;
  status: WorkflowStatus;
  nodes?: BackendWorkflowNode[];
  edges?: BackendWorkflowEdge[];
  triggerKind?: string;
  triggerEvent?: string;
  triggerSchedule?: string;
  triggerTimezone?: string;
  nextRunAt?: string;
  webhookToken?: string;
  webhookSecret?: string;
  lastRunAt?: string;
  runCount?: number;
  failCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export interface WorkflowRunStep {
  nodeId: string;
  type?: string;
  status?: string;
  startedAt?: string;
  durationMs?: number;
  input?: unknown;
  output?: unknown;
  error?: string;
}

export interface WorkflowRun {
  _id: string;
  workflowId: string;
  status: RunStatus;
  triggerKind?: string;
  depth?: number;
  trigger?: unknown;
  steps?: WorkflowRunStep[];
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  createdAt?: string;
}

// ---------------------------------------------------------------------------
// React Flow mapping
// ---------------------------------------------------------------------------

/** Data payload carried on every canvas node. Must stay `type` (not
 * `interface`) so it satisfies React Flow's `Record<string, unknown>`
 * node-data constraint. */
export type WorkflowNodeData = {
  nodeType: WorkflowNodeType;
  label?: string;
  config: Record<string, unknown>;
};

export type EditorNode = Node<WorkflowNodeData, 'workflow'>;
export type EditorEdge = Edge;

const DEFAULT_COLUMNS = 3;
const COLUMN_GAP = 280;
const ROW_GAP = 170;

/** Map stored backend nodes onto canvas nodes; nodes saved without a
 * position (e.g. authored by an agent over MCP) get a stable grid slot. */
export function toEditorNodes(nodes: BackendWorkflowNode[]): EditorNode[] {
  return nodes.map((node, i) => ({
    id: node.id,
    type: 'workflow' as const,
    position: node.position ?? {
      x: 80 + (i % DEFAULT_COLUMNS) * COLUMN_GAP,
      y: 80 + Math.floor(i / DEFAULT_COLUMNS) * ROW_GAP,
    },
    data: {
      nodeType: node.type,
      ...(node.label ? { label: node.label } : {}),
      config: { ...(node.config ?? {}) },
    },
  }));
}

export function toEditorEdges(edges: BackendWorkflowEdge[]): EditorEdge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.branch ? { sourceHandle: edge.branch, label: edge.branch } : {}),
  }));
}

/** Serialize canvas state back into the shape `PUT /api/v1/workflow/:id`
 * expects, carrying the dragged positions along. */
export function toBackendGraph(
  nodes: EditorNode[],
  edges: EditorEdge[]
): { nodes: BackendWorkflowNode[]; edges: BackendWorkflowEdge[] } {
  return {
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.data.nodeType,
      ...(node.data.label ? { label: node.data.label } : {}),
      position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
      config: node.data.config,
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(edge.sourceHandle === 'true' || edge.sourceHandle === 'false'
        ? { branch: edge.sourceHandle }
        : {}),
    })),
  };
}

// ---------------------------------------------------------------------------
// Node-type catalogue
// ---------------------------------------------------------------------------

export type NodeGroup = 'Triggers' | 'Actions' | 'Logic';

export interface NodeTypeMeta {
  label: string;
  group: NodeGroup;
  icon: LucideIcon;
  /** Left-border / icon accent, one class string per group flavour. */
  accent: string;
  iconAccent: string;
  defaultConfig: () => Record<string, unknown>;
  summary: (config: Record<string, unknown>) => string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const NODE_TYPE_META: Record<WorkflowNodeType, NodeTypeMeta> = {
  trigger_record: {
    label: 'Record event',
    group: 'Triggers',
    icon: Zap,
    accent: 'border-l-amber-500',
    iconAccent: 'text-amber-500',
    defaultConfig: () => ({ event: '' }),
    summary: (c) => str(c.event) || 'No event selected',
  },
  trigger_schedule: {
    label: 'Schedule',
    group: 'Triggers',
    icon: Clock,
    accent: 'border-l-amber-500',
    iconAccent: 'text-amber-500',
    defaultConfig: () => ({ schedule: '0 9 * * *' }),
    summary: (c) =>
      str(c.schedule)
        ? `${str(c.schedule)}${str(c.timezone) ? ` (${str(c.timezone)})` : ''}`
        : 'No schedule set',
  },
  trigger_webhook: {
    label: 'Webhook',
    group: 'Triggers',
    icon: Webhook,
    accent: 'border-l-amber-500',
    iconAccent: 'text-amber-500',
    defaultConfig: () => ({}),
    summary: (c) => (c.requireSignature ? 'Inbound POST (signed)' : 'Inbound POST'),
  },
  trigger_manual: {
    label: 'Manual',
    group: 'Triggers',
    icon: MousePointerClick,
    accent: 'border-l-amber-500',
    iconAccent: 'text-amber-500',
    defaultConfig: () => ({}),
    summary: () => 'Run with the "Run now" button',
  },
  create_record: {
    label: 'Create record',
    group: 'Actions',
    icon: FilePlus,
    accent: 'border-l-sky-500',
    iconAccent: 'text-sky-500',
    defaultConfig: () => ({ resource: '', data: {} }),
    summary: (c) => (str(c.resource) ? `Create ${str(c.resource)}` : 'No resource selected'),
  },
  update_record: {
    label: 'Update record',
    group: 'Actions',
    icon: FilePen,
    accent: 'border-l-sky-500',
    iconAccent: 'text-sky-500',
    defaultConfig: () => ({ resource: '', recordId: '', data: {} }),
    summary: (c) =>
      str(c.resource)
        ? `Update ${str(c.resource)} ${truncate(str(c.recordId), 24)}`
        : 'No resource selected',
  },
  delete_record: {
    label: 'Delete record',
    group: 'Actions',
    icon: FileX,
    accent: 'border-l-sky-500',
    iconAccent: 'text-sky-500',
    defaultConfig: () => ({ resource: '', recordId: '' }),
    summary: (c) =>
      str(c.resource)
        ? `Delete ${str(c.resource)} ${truncate(str(c.recordId), 24)}`
        : 'No resource selected',
  },
  http_request: {
    label: 'HTTP request',
    group: 'Actions',
    icon: Globe,
    accent: 'border-l-sky-500',
    iconAccent: 'text-sky-500',
    defaultConfig: () => ({ url: '', method: 'POST' }),
    summary: (c) =>
      str(c.url) ? `${str(c.method) || 'POST'} ${truncate(str(c.url), 32)}` : 'No URL set',
  },
  condition: {
    label: 'Condition',
    group: 'Logic',
    icon: GitBranch,
    accent: 'border-l-violet-500',
    iconAccent: 'text-violet-500',
    defaultConfig: () => ({ left: '', op: 'eq', right: '' }),
    summary: (c) =>
      str(c.left)
        ? `${truncate(str(c.left), 18)} ${str(c.op) || 'eq'} ${truncate(loose(c.right), 12)}`
        : 'No condition set',
  },
};

export const NODE_GROUPS: NodeGroup[] = ['Triggers', 'Actions', 'Logic'];

export const NODE_TYPES_BY_GROUP: Record<NodeGroup, WorkflowNodeType[]> = {
  Triggers: ['trigger_record', 'trigger_schedule', 'trigger_webhook', 'trigger_manual'],
  Actions: ['create_record', 'update_record', 'delete_record', 'http_request'],
  Logic: ['condition'],
};

export function isTriggerType(type: WorkflowNodeType): boolean {
  return type.startsWith('trigger_');
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function loose(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// Ops + template hints
// ---------------------------------------------------------------------------

export const CONDITION_OPS = [
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'exists',
  'not_exists',
] as const;

export type ConditionOp = (typeof CONDITION_OPS)[number];

export const UNARY_OPS: ReadonlySet<string> = new Set(['exists', 'not_exists']);

export const RECORD_EVENT_ACTIONS = ['created', 'updated', 'deleted', '*'] as const;

export const TEMPLATE_HINT =
  'Templates: {{trigger.record.*}}, {{trigger.body.*}} (webhook), {{steps.<nodeId>.*}}, {{workflow.id}}, {{now}}';

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------

/** Short, template-friendly node ids (`{{steps.<nodeId>.*}}`), e.g.
 * `create_record_2` — unique against the current graph. */
export function genNodeId(type: WorkflowNodeType, existing: readonly { id: string }[]): string {
  const taken = new Set(existing.map((n) => n.id));
  for (let i = 1; ; i += 1) {
    const candidate = `${type}_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function genEdgeId(existing: readonly { id: string }[]): string {
  const taken = new Set(existing.map((e) => e.id));
  for (let i = 1; ; i += 1) {
    const candidate = `edge_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
}

// ---------------------------------------------------------------------------
// Graph rules (client-side mirror of server activation checks)
// ---------------------------------------------------------------------------

/** Would adding source→target close a cycle? True when `target` can
 * already reach `source` through existing edges. */
export function wouldCreateCycle(
  source: string,
  target: string,
  edges: readonly EditorEdge[]
): boolean {
  if (source === target) return true;
  const out = new Map<string, string[]>();
  for (const edge of edges) {
    const list = out.get(edge.source) ?? [];
    list.push(edge.target);
    out.set(edge.source, list);
  }
  const seen = new Set<string>();
  const stack = [target];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === source) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of out.get(current) ?? []) stack.push(next);
  }
  return false;
}

/**
 * Full connection check mirroring the server's activation rules, so the
 * canvas refuses edges the save/activate call would reject:
 *   - trigger nodes are never a target (they also render no target handle);
 *   - non-condition sources get at most one outgoing edge;
 *   - condition sources get one edge per branch handle (`true` / `false`);
 *   - no cycles, no self-loops.
 * Returns `null` when the connection is fine, else a human-readable reason.
 */
export function connectionError(
  conn: { source: string | null; target: string | null; sourceHandle?: string | null },
  nodes: readonly EditorNode[],
  edges: readonly EditorEdge[]
): string | null {
  if (!conn.source || !conn.target) return 'Incomplete connection.';
  if (conn.source === conn.target) return 'A node cannot connect to itself.';
  const sourceNode = nodes.find((n) => n.id === conn.source);
  const targetNode = nodes.find((n) => n.id === conn.target);
  if (!sourceNode || !targetNode) return 'Unknown node.';
  if (isTriggerType(targetNode.data.nodeType)) return 'A trigger cannot be the target of an edge.';
  if (sourceNode.data.nodeType === 'condition') {
    const branch = conn.sourceHandle;
    if (branch !== 'true' && branch !== 'false') {
      return 'Connect from the true or false handle of the condition.';
    }
    if (edges.some((e) => e.source === conn.source && e.sourceHandle === branch)) {
      return `The ${branch} branch already has an edge.`;
    }
  } else if (edges.some((e) => e.source === conn.source)) {
    return 'This node already has an outgoing edge.';
  }
  if (wouldCreateCycle(conn.source, conn.target, edges)) {
    return 'That connection would create a cycle.';
  }
  return null;
}

export function isValidNewConnection(
  conn: Connection | EditorEdge,
  nodes: readonly EditorNode[],
  edges: readonly EditorEdge[]
): boolean {
  return (
    connectionError(
      { source: conn.source, target: conn.target, sourceHandle: conn.sourceHandle },
      nodes,
      edges
    ) === null
  );
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

/** Query key for the editor's runs panel (kept outside the ui-react
 * `['davepi','resource',…]` namespace so resource invalidation heuristics
 * don't fight the panel's own polling). */
export function runsQueryKey(workflowId: string): readonly unknown[] {
  return ['davepi', 'workflow-runs', workflowId];
}

export function formatTimestamp(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function formatDuration(ms: number | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

/** Human labels for status-transition buttons. */
export const TRANSITION_LABELS: Record<string, string> = {
  active: 'Activate',
  paused: 'Pause',
  archived: 'Archive',
  draft: 'Back to draft',
};

/** Client-side fallback for the workflow status machine, used only when
 * the backend's `/_describe` predates the `stateMachines` manifest field. */
export const FALLBACK_STATUS_TRANSITIONS: Record<WorkflowStatus, WorkflowStatus[]> = {
  draft: ['active', 'archived'],
  active: ['paused', 'archived'],
  paused: ['active', 'archived'],
  archived: [],
};
