import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  NODE_GROUPS,
  NODE_TYPE_META,
  NODE_TYPES_BY_GROUP,
  type WorkflowNodeType,
} from './model';

/**
 * Add-node palette, grouped Triggers / Actions / Logic. A workflow gets at
 * most one trigger (server rule), so every trigger button disables once
 * one is on the canvas.
 */
export interface NodePaletteProps {
  hasTrigger: boolean;
  onAdd: (type: WorkflowNodeType) => void;
}

export function NodePalette({ hasTrigger, onAdd }: NodePaletteProps) {
  return (
    <div className="flex flex-col gap-3">
      {NODE_GROUPS.map((group) => (
        <div key={group} className="flex flex-col gap-1">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {group}
          </div>
          {NODE_TYPES_BY_GROUP[group].map((type) => {
            const meta = NODE_TYPE_META[type];
            const Icon = meta.icon;
            const disabled = group === 'Triggers' && hasTrigger;
            return (
              <Button
                key={type}
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                title={disabled ? 'A workflow can only have one trigger' : `Add ${meta.label}`}
                onClick={() => onAdd(type)}
                className="justify-start"
              >
                <Icon className={cn('mr-1 h-4 w-4', meta.iconAccent)} />
                {meta.label}
              </Button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
