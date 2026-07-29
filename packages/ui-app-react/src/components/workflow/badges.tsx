import { cn } from '@/lib/utils';
import type { RunStatus, WorkflowStatus } from './model';

/**
 * Small inline badges for workflow / run statuses. Built with plain
 * Tailwind (no extra Radix dep) to match the app's badge-less primitive
 * set; tones carry explicit `dark:` variants so they hold up on both
 * themes.
 */

type Tone = 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'gray';

const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-secondary text-secondary-foreground',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  red: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
  gray: 'bg-muted text-muted-foreground',
};

function Badge({ tone, children, className }: { tone: Tone; children: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize',
        TONE_CLASSES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

const WORKFLOW_TONES: Record<WorkflowStatus, Tone> = {
  draft: 'neutral',
  active: 'green',
  paused: 'amber',
  archived: 'gray',
};

export function WorkflowStatusBadge({ status }: { status: WorkflowStatus | string }) {
  const tone = WORKFLOW_TONES[status as WorkflowStatus] ?? 'neutral';
  return <Badge tone={tone}>{status}</Badge>;
}

const RUN_TONES: Record<RunStatus, Tone> = {
  queued: 'neutral',
  running: 'blue',
  succeeded: 'green',
  failed: 'red',
};

export function RunStatusBadge({ status }: { status: RunStatus | string }) {
  const tone = RUN_TONES[status as RunStatus] ?? 'neutral';
  return (
    <Badge tone={tone} className={status === 'running' ? 'animate-pulse' : undefined}>
      {status}
    </Badge>
  );
}
