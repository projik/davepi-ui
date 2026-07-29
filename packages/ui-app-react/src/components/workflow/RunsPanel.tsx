import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { useAuth } from '@davepi/ui-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { RunStatusBadge } from './badges';
import {
  formatDuration,
  formatTimestamp,
  runsQueryKey,
  type WorkflowRun,
  type WorkflowRunStep,
} from './model';

/**
 * Execution history for one workflow: newest-first `workflow_run` list
 * with expandable per-step detail (status, duration, pretty-printed
 * input/output/error). Polls every couple of seconds while any listed run
 * is still queued/running — TanStack's `refetchInterval` callback reads
 * the freshest data, so polling stops by itself once everything settles.
 */
export function RunsPanel({ workflowId }: { workflowId: string }) {
  const { client } = useAuth();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const runs = useQuery({
    queryKey: runsQueryKey(workflowId),
    queryFn: () =>
      client.list<WorkflowRun>('/api/v1/workflow_run', {
        filter: { workflowId },
        sort: '-createdAt',
      }),
    refetchInterval: (query) => {
      const results = query.state.data?.results ?? [];
      return results.some((r) => r.status === 'queued' || r.status === 'running') ? 2000 : false;
    },
  });

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const results = runs.data?.results ?? [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
        <div className="text-xs text-muted-foreground">
          {runs.data ? `${runs.data.totalResults} run(s)` : 'Loading…'}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void runs.refetch()}
          title="Refresh runs"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', runs.isFetching && 'animate-spin')} />
        </Button>
      </div>
      <div className="flex-1 overflow-auto">
        {runs.error ? (
          <p className="px-3 py-2 text-xs text-destructive">{runs.error.message}</p>
        ) : null}
        {!runs.isPending && !results.length ? (
          <p className="px-3 py-4 text-center text-xs text-muted-foreground">
            No runs yet. Trigger the workflow or use &quot;Run now&quot;.
          </p>
        ) : null}
        <div className="divide-y divide-border">
          {results.map((run) => (
            <Fragment key={run._id}>
              <button
                type="button"
                onClick={() => toggle(run._id)}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-xs hover:bg-accent/50"
              >
                {expanded.has(run._id) ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
                <RunStatusBadge status={run.status} />
                <span className="text-muted-foreground">{run.triggerKind ?? '—'}</span>
                <span className="text-muted-foreground">{formatTimestamp(run.createdAt)}</span>
                <span className="ml-auto text-muted-foreground">
                  {formatDuration(run.durationMs)}
                </span>
              </button>
              {expanded.has(run._id) ? <RunDetail run={run} /> : null}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

function RunDetail({ run }: { run: WorkflowRun }) {
  const steps = run.steps ?? [];
  return (
    <div className="space-y-2 bg-muted/40 px-3 py-2">
      {run.error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {run.error}
        </div>
      ) : null}
      {!steps.length ? (
        <p className="text-xs text-muted-foreground">No steps recorded.</p>
      ) : (
        steps.map((step, i) => <StepDetail key={`${step.nodeId}-${i}`} step={step} />)
      )}
    </div>
  );
}

function StepDetail({ step }: { step: WorkflowRunStep }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent/50"
      >
        {open ? (
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
        )}
        <code className="font-medium">{step.nodeId}</code>
        {step.type ? <span className="text-muted-foreground">{step.type}</span> : null}
        <RunStatusBadge status={step.status ?? 'queued'} />
        <span className="ml-auto text-muted-foreground">{formatDuration(step.durationMs)}</span>
      </button>
      {open ? (
        <div className="space-y-2 border-t border-border px-2 py-2">
          {step.error ? <JsonBlock label="Error" value={step.error} isError /> : null}
          <JsonBlock label="Input" value={step.input} />
          <JsonBlock label="Output" value={step.output} />
        </div>
      ) : null}
    </div>
  );
}

function JsonBlock({
  label,
  value,
  isError = false,
}: {
  label: string;
  value: unknown;
  isError?: boolean;
}) {
  if (value === undefined) return null;
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return (
    <div>
      <div
        className={cn(
          'mb-0.5 text-[10px] font-semibold uppercase tracking-wide',
          isError ? 'text-destructive' : 'text-muted-foreground'
        )}
      >
        {label}
      </div>
      <pre
        className={cn(
          'max-h-48 overflow-auto rounded-md bg-muted px-2 py-1.5 text-[11px] leading-snug',
          isError && 'bg-destructive/10 text-destructive'
        )}
      >
        {text}
      </pre>
    </div>
  );
}
