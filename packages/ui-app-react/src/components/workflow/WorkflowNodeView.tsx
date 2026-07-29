import { Handle, Position, type NodeProps } from '@xyflow/react';
import { cn } from '@/lib/utils';
import { isTriggerType, NODE_TYPE_META, type EditorNode } from './model';

/**
 * The single custom React Flow node used for every workflow node type:
 * group-coloured left accent, icon + display label + type sublabel, and a
 * one-line config summary. Triggers render no target handle (the server
 * refuses edges into a trigger); condition nodes swap the single source
 * handle for two labelled branch handles whose ids (`true` / `false`)
 * become the edge's `branch` on connect.
 */
export function WorkflowNodeView({ data, selected }: NodeProps<EditorNode>) {
  const meta = NODE_TYPE_META[data.nodeType];
  const Icon = meta.icon;
  const isTrigger = isTriggerType(data.nodeType);
  const isCondition = data.nodeType === 'condition';

  return (
    <div
      className={cn(
        'w-60 rounded-md border border-border border-l-4 bg-card text-card-foreground shadow-sm transition-shadow',
        meta.accent,
        selected && 'ring-2 ring-ring'
      )}
    >
      {!isTrigger ? (
        <Handle
          type="target"
          position={Position.Top}
          className="!h-2.5 !w-2.5 !border-2 !border-background !bg-muted-foreground"
        />
      ) : null}
      <div className="flex items-start gap-2 px-3 pb-1 pt-2">
        <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', meta.iconAccent)} />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium leading-tight">
            {data.label || meta.label}
          </div>
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {data.nodeType}
          </div>
        </div>
      </div>
      <div className="truncate px-3 pb-2 text-xs text-muted-foreground">
        {meta.summary(data.config)}
      </div>
      {isCondition ? (
        <div className="relative flex justify-between border-t border-border px-4 pb-1.5 pt-1 text-[10px] font-medium">
          <span className="text-emerald-600 dark:text-emerald-400">true</span>
          <span className="text-red-600 dark:text-red-400">false</span>
          <Handle
            id="true"
            type="source"
            position={Position.Bottom}
            style={{ left: '25%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-background !bg-emerald-500"
          />
          <Handle
            id="false"
            type="source"
            position={Position.Bottom}
            style={{ left: '75%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-background !bg-red-500"
          />
        </div>
      ) : (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!h-2.5 !w-2.5 !border-2 !border-background !bg-primary"
        />
      )}
    </div>
  );
}
