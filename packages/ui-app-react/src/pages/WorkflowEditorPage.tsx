import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Background,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  MarkerType,
  type Connection,
  type EdgeChange,
  type NodeChange,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, ChevronDown, ChevronRight, History, Loader2, Play, Save } from 'lucide-react';
import { useAuth, useDescribe, useResource, useUpdateResource } from '@davepi/ui-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { WorkflowStatusBadge } from '@/components/workflow/badges';
import { NodeConfigPanel } from '@/components/workflow/NodeConfigPanel';
import { NodePalette } from '@/components/workflow/NodePalette';
import { RunsPanel } from '@/components/workflow/RunsPanel';
import { WorkflowNodeView } from '@/components/workflow/WorkflowNodeView';
import {
  connectionError,
  FALLBACK_STATUS_TRANSITIONS,
  genEdgeId,
  genNodeId,
  isTriggerType,
  isValidNewConnection,
  NODE_TYPE_META,
  runsQueryKey,
  TEMPLATE_HINT,
  toBackendGraph,
  toEditorEdges,
  toEditorNodes,
  TRANSITION_LABELS,
  type EditorEdge,
  type EditorNode,
  type WorkflowDoc,
  type WorkflowNodeType,
} from '@/components/workflow/model';

/**
 * Visual workflow editor: React Flow canvas over the davepi workflow
 * plugin's `workflow` resource. Local `{nodes, edges}` state hydrates from
 * the fetched doc and serializes back on Save (`PUT` partial update — the
 * server returns an update summary, not the doc, so we re-fetch after
 * every write). Graph rules the server enforces at activation are
 * mirrored client-side at connect time; anything that still slips through
 * (e.g. activating an incomplete graph) surfaces the server's 400 message
 * inline.
 */
export function WorkflowEditorPage() {
  return (
    <ReactFlowProvider>
      <WorkflowEditor />
    </ReactFlowProvider>
  );
}

const nodeTypes: NodeTypes = { workflow: WorkflowNodeView };

const defaultEdgeOptions = {
  markerEnd: { type: MarkerType.ArrowClosed },
};

function WorkflowEditor() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? '';
  const { client, baseUrl } = useAuth();
  const { data: describe } = useDescribe();
  const qc = useQueryClient();
  const rf = useReactFlow<EditorNode, EditorEdge>();

  const doc = useResource<WorkflowDoc>('workflow', id);

  const [nodes, setNodes, onNodesChange] = useNodesState<EditorNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<EditorEdge>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [dirty, setDirty] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [graphNote, setGraphNote] = useState<string | null>(null);

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;
  const hydratedRef = useRef(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Monotonic edit revision, bumped by every local edit. A save snapshots
   * it at start and only clears `dirty` when it is unchanged on success —
   * edits made while the PUT was in flight keep the doc dirty, so the
   * hydrate-unless-dirty effect can't clobber them with the refetch. */
  const editRevRef = useRef(0);

  const markDirty = useCallback(() => {
    editRevRef.current += 1;
    setDirty(true);
  }, []);

  // Warn before the tab unloads while there are unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // Hydrate local editor state from the fetched doc — on first load and
  // after each save-triggered refetch — but never over unsaved local edits.
  useEffect(() => {
    if (!doc.data || dirtyRef.current) return;
    const selectedIds = new Set(nodesRef.current.filter((n) => n.selected).map((n) => n.id));
    setNodes(
      toEditorNodes(doc.data.nodes ?? []).map((n) =>
        selectedIds.has(n.id) ? { ...n, selected: true } : n
      )
    );
    setEdges(toEditorEdges(doc.data.edges ?? []));
    setName(doc.data.name ?? '');
    setDescription(doc.data.description ?? '');
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      window.requestAnimationFrame(() => {
        void rf.fitView({ padding: 0.2, maxZoom: 1 });
      });
    }
  }, [doc.data, rf, setEdges, setNodes]);

  function showGraphNote(message: string) {
    setGraphNote(message);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setGraphNote(null), 4000);
  }

  const handleNodesChange = useCallback(
    (changes: NodeChange<EditorNode>[]) => {
      if (changes.some((c) => c.type !== 'select' && c.type !== 'dimensions')) markDirty();
      onNodesChange(changes);
    },
    [markDirty, onNodesChange]
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange<EditorEdge>[]) => {
      if (changes.some((c) => c.type !== 'select')) markDirty();
      onEdgesChange(changes);
    },
    [markDirty, onEdgesChange]
  );

  const isValidConnection = useCallback(
    (conn: EditorEdge | Connection) => isValidNewConnection(conn, nodesRef.current, edgesRef.current),
    []
  );

  const onConnect = useCallback(
    (conn: Connection) => {
      const error = connectionError(conn, nodesRef.current, edgesRef.current);
      if (error) {
        showGraphNote(error);
        return;
      }
      const branch =
        conn.sourceHandle === 'true' || conn.sourceHandle === 'false'
          ? conn.sourceHandle
          : undefined;
      setEdges((eds) => [
        ...eds,
        {
          id: genEdgeId(eds),
          source: conn.source,
          target: conn.target,
          ...(branch ? { sourceHandle: branch, label: branch } : {}),
        },
      ]);
      markDirty();
    },
    [markDirty, setEdges]
  );

  const addNode = useCallback(
    (type: WorkflowNodeType) => {
      setNodes((nds) => {
        const maxY = nds.length ? Math.max(...nds.map((n) => n.position.y)) : -90;
        const node: EditorNode = {
          id: genNodeId(type, nds),
          type: 'workflow',
          position: { x: 120, y: maxY + 170 },
          selected: true,
          data: { nodeType: type, config: NODE_TYPE_META[type].defaultConfig() },
        };
        return [...nds.map((n) => (n.selected ? { ...n, selected: false } : n)), node];
      });
      markDirty();
    },
    [markDirty, setNodes]
  );

  const patchNodeConfig = useCallback(
    (nodeId: string, patch: Record<string, unknown>) => {
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n;
          const config = { ...n.data.config };
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) delete config[key];
            else config[key] = value;
          }
          return { ...n, data: { ...n.data, config } };
        })
      );
      markDirty();
    },
    [markDirty, setNodes]
  );

  const setNodeLabel = useCallback(
    (nodeId: string, label: string) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, ...(label ? { label } : { label: undefined }) } }
            : n
        )
      );
      markDirty();
    },
    [markDirty, setNodes]
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      markDirty();
    },
    [markDirty, setEdges, setNodes]
  );

  // --- server interactions -------------------------------------------------

  const save = useUpdateResource('workflow');
  const statusChange = useUpdateResource('workflow');

  async function handleSave() {
    setActionError(null);
    setNotice(null);
    const revAtSave = editRevRef.current;
    try {
      const graph = toBackendGraph(nodes, edges);
      // PUT responds with an update summary, not the doc; the hook's
      // invalidation re-fetches and the hydration effect re-syncs.
      await save.mutateAsync({ id, body: { name, description, ...graph } });
      // Editing stays enabled while the PUT is in flight. Only mark the doc
      // clean when nothing changed since the snapshot we sent — otherwise
      // leave it dirty so the refetch can't clobber the newer edits.
      if (editRevRef.current === revAtSave) {
        setDirty(false);
        setNotice('Saved.');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleStatusChange(status: string) {
    setActionError(null);
    setNotice(null);
    try {
      await statusChange.mutateAsync({ id, body: { status } });
      setNotice(`Status → ${status}.`);
    } catch (err) {
      // Activation runs the server's strict graph validation; surface its
      // { error: { message } } verbatim so the user can fix the graph.
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  const runNow = useMutation({
    mutationFn: () =>
      client.request<{ runId: string }>({
        method: 'POST',
        path: `/api/v1/workflow/${id}/run`,
      }),
    onSuccess: (res) => {
      setNotice(`Run queued (${res.runId}).`);
      setRunsOpen(true);
      void qc.invalidateQueries({ queryKey: runsQueryKey(id) });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : String(err));
    },
  });

  // --- derived -------------------------------------------------------------

  const selectedNode = useMemo(() => nodes.find((n) => n.selected), [nodes]);
  const hasTrigger = nodes.some((n) => isTriggerType(n.data.nodeType));

  const resourceOptions = useMemo(() => {
    if (!describe) return [];
    return describe.registry.paths().filter((p) => p !== 'workflow' && p !== 'workflow_run');
  }, [describe]);

  const status = doc.data?.status;
  const transitionTargets = useMemo(() => {
    if (!status) return [];
    const machine = describe?.registry.stateMachine('workflow', 'status');
    if (machine && describe) return describe.registry.transitionsFrom('workflow', 'status', status);
    // Backend predates the stateMachines manifest field — mirror the
    // plugin's documented status machine client-side.
    return FALLBACK_STATUS_TRANSITIONS[status] ?? [];
  }, [describe, status]);

  // --- render --------------------------------------------------------------

  if (!id) {
    return <p className="text-destructive">Missing workflow id.</p>;
  }

  if (doc.isPending) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading workflow…
      </p>
    );
  }

  if (doc.error) {
    return (
      <div className="space-y-3">
        <p className="text-destructive">{doc.error.message}</p>
        <Button asChild variant="outline" size="sm">
          <Link to="..">
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back to workflows
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[480px] flex-col gap-3">
      <header className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="icon" title="Back to workflows">
          <Link
            to=".."
            onClick={(event) => {
              if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) {
                event.preventDefault();
              }
            }}
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <Input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            markDirty();
          }}
          className="h-9 w-64 font-medium"
          aria-label="Workflow name"
        />
        {status ? <WorkflowStatusBadge status={status} /> : null}
        {dirty ? <span className="text-xs text-amber-600 dark:text-amber-400">Unsaved changes</span> : null}
        {notice && !dirty ? <span className="text-xs text-muted-foreground">{notice}</span> : null}
        <div className="ml-auto flex items-center gap-2">
          {transitionTargets.map((target) => (
            <Button
              key={target}
              type="button"
              variant="outline"
              size="sm"
              disabled={dirty || statusChange.isPending}
              title={dirty ? 'Save your changes first' : `Set status to ${target}`}
              onClick={() => void handleStatusChange(target)}
            >
              {TRANSITION_LABELS[target] ?? target}
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={runNow.isPending}
            title={dirty ? 'Runs execute the last saved graph' : 'Queue a manual run'}
            onClick={() => runNow.mutate()}
          >
            {runNow.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Play className="mr-1 h-4 w-4" />
            )}
            Run now
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!dirty || save.isPending}
            onClick={() => void handleSave()}
          >
            {save.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-1 h-4 w-4" />
            )}
            Save
          </Button>
        </div>
      </header>

      {actionError ? (
        <div className="flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span>{actionError}</span>
          <button type="button" className="text-xs underline" onClick={() => setActionError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="flex min-h-[320px] flex-1 gap-3">
        <aside className="w-44 shrink-0 overflow-y-auto">
          <NodePalette hasTrigger={hasTrigger} onAdd={addNode} />
        </aside>

        <div className="relative min-w-0 flex-1 overflow-hidden rounded-md border border-border">
          <ReactFlow<EditorNode, EditorEdge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            defaultEdgeOptions={defaultEdgeOptions}
            deleteKeyCode={['Backspace', 'Delete']}
            fitView
            fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
            minZoom={0.25}
          >
            <Background gap={16} />
            <Controls />
            {graphNote ? (
              <Panel position="top-center">
                <div className="rounded-md border border-amber-500/50 bg-amber-100 px-3 py-1.5 text-xs text-amber-900 shadow-sm dark:bg-amber-500/15 dark:text-amber-200">
                  {graphNote}
                </div>
              </Panel>
            ) : null}
            {!nodes.length ? (
              <Panel position="top-center">
                <div className="mt-10 rounded-md border border-dashed border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                  Add a trigger from the palette to get started.
                </div>
              </Panel>
            ) : null}
          </ReactFlow>
        </div>

        <aside className="w-80 shrink-0 overflow-y-auto rounded-md border border-border bg-card p-3">
          {selectedNode ? (
            <NodeConfigPanel
              key={selectedNode.id}
              node={selectedNode}
              doc={doc.data}
              apiBaseUrl={baseUrl}
              resourceOptions={resourceOptions}
              onPatchConfig={(patch) => patchNodeConfig(selectedNode.id, patch)}
              onChangeLabel={(label) => setNodeLabel(selectedNode.id, label)}
              onDelete={() => deleteNode(selectedNode.id)}
            />
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <div className="text-sm font-semibold">Workflow</div>
                <p className="text-xs text-muted-foreground">
                  Select a node to configure it, or edit the workflow itself below.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Description</Label>
                <Textarea
                  value={description}
                  rows={4}
                  placeholder="What does this workflow do?"
                  onChange={(e) => {
                    setDescription(e.target.value);
                    markDirty();
                  }}
                />
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                <p className="mb-1 font-medium text-foreground">Graph rules</p>
                <ul className="list-inside list-disc space-y-0.5">
                  <li>At most one trigger; it can&apos;t be an edge target.</li>
                  <li>Non-condition nodes have at most one outgoing edge.</li>
                  <li>Condition nodes branch via their true / false handles.</li>
                  <li>No cycles.</li>
                </ul>
                <p className="mt-2">{TEMPLATE_HINT}</p>
              </div>
            </div>
          )}
        </aside>
      </div>

      <div className="shrink-0 rounded-md border border-border bg-card">
        <button
          type="button"
          onClick={() => setRunsOpen((open) => !open)}
          className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium hover:bg-accent/50"
        >
          {runsOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <History className="h-4 w-4 text-muted-foreground" />
          Runs
          {doc.data?.runCount != null ? (
            <span className={cn('text-xs text-muted-foreground')}>
              {doc.data.runCount} total
              {doc.data.failCount ? ` · ${doc.data.failCount} failed` : ''}
            </span>
          ) : null}
        </button>
        {runsOpen ? (
          <div className="h-64 border-t border-border">
            <RunsPanel workflowId={id} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
