import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Plus, Workflow } from 'lucide-react';
import { useCreateResource, useDescribe, useResourceList, useResourcePerm } from '@davepi/ui-react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { WorkflowStatusBadge } from '@/components/workflow/badges';
import { formatTimestamp, type WorkflowDoc } from '@/components/workflow/model';

/**
 * Workflows index: name / status / trigger / run counters per row, row
 * click into the canvas editor, and a "New workflow" button that creates
 * an empty draft and jumps straight into editing it. When the backend has
 * no `workflow` schema (workflow plugin not installed), an explanatory
 * empty state renders instead of a broken table.
 */
export function WorkflowListPage() {
  const { data: describe, isPending: describePending } = useDescribe();
  const navigate = useNavigate();
  const create = useCreateResource<WorkflowDoc>('workflow');
  const createPerm = useResourcePerm('workflow', 'create');
  const [createError, setCreateError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const backendHasWorkflows = !!describe?.registry.get('workflow');

  const list = useResourceList<WorkflowDoc>('workflow', {
    params: { page, sort: '-createdAt' },
    enabled: backendHasWorkflows,
  });

  async function handleCreate() {
    setCreateError(null);
    try {
      const doc = await create.mutateAsync({ name: 'Untitled workflow', nodes: [], edges: [] });
      // Route-relative: resolves to /workflows/<id> from the section index.
      navigate(doc._id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    }
  }

  if (describePending) {
    return <p className="text-muted-foreground">Loading…</p>;
  }

  if (!backendHasWorkflows) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-border py-16 text-center">
        <Workflow className="h-8 w-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Workflows unavailable</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          This backend doesn&apos;t expose a <code>workflow</code> resource. Install the davepi
          workflow plugin on the server and the editor will light up here automatically.
        </p>
      </div>
    );
  }

  const rows = list.data?.results ?? [];

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Workflows</h1>
          <p className="text-sm text-muted-foreground">
            Event-driven automations executed by the backend.
          </p>
        </div>
        {createPerm.allowed ? (
          <Button type="button" disabled={create.isPending} onClick={() => void handleCreate()}>
            {create.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-1 h-4 w-4" />
            )}
            New workflow
          </Button>
        ) : null}
      </header>

      {createError ? <p className="text-sm text-destructive">{createError}</p> : null}

      <div className="rounded-md border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Trigger</TableHead>
              <TableHead className="text-right">Runs</TableHead>
              <TableHead>Last run</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isPending ? (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            ) : null}
            {list.error ? (
              <TableRow>
                <TableCell colSpan={5} className="text-destructive">
                  {list.error.message}
                </TableCell>
              </TableRow>
            ) : null}
            {!list.isPending && !rows.length ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  No workflows yet — create one to get started.
                </TableCell>
              </TableRow>
            ) : null}
            {rows.map((wf) => (
              <TableRow
                key={wf._id}
                className="cursor-pointer"
                onClick={() => navigate(wf._id)}
              >
                <TableCell className="font-medium">{wf.name || 'Untitled workflow'}</TableCell>
                <TableCell>
                  <WorkflowStatusBadge status={wf.status} />
                </TableCell>
                <TableCell className="text-muted-foreground">{triggerSummary(wf)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {wf.runCount ?? 0}
                  {wf.failCount ? (
                    <span className="text-destructive"> / {wf.failCount} failed</span>
                  ) : null}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatTimestamp(wf.lastRunAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <footer className="flex items-center justify-between text-xs text-muted-foreground">
        <div>
          {list.data
            ? `${list.data.totalResults} total · page ${list.data.page} of ${list.data.totalPages ?? '?'}`
            : null}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!list.data || (list.data.prevPage ?? 0) < 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!list.data?.nextPage}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </footer>
    </div>
  );
}

function triggerSummary(wf: WorkflowDoc): string {
  if (wf.triggerEvent) return `on ${wf.triggerEvent}`;
  if (wf.triggerSchedule) {
    return `cron ${wf.triggerSchedule}${wf.triggerTimezone ? ` (${wf.triggerTimezone})` : ''}`;
  }
  const kind = wf.triggerKind ?? '';
  if (kind.includes('webhook')) return 'webhook';
  if (kind.includes('manual')) return 'manual';
  if (kind.includes('schedule')) return 'schedule';
  if (kind.includes('record')) return 'record event';
  return '—';
}
