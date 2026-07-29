import { useMemo, useState, type ReactNode } from 'react';
import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  CONDITION_OPS,
  NODE_TYPE_META,
  RECORD_EVENT_ACTIONS,
  TEMPLATE_HINT,
  UNARY_OPS,
  type EditorNode,
  type WorkflowDoc,
} from './model';

/**
 * Per-node configuration editor rendered beside the canvas for the
 * selected node. Field sets are type-specific and mirror the backend's
 * config shapes so a save doesn't bounce: resource pickers draw from the
 * live registry (minus workflow/workflow_run — record events on those are
 * refused server-side), JSON payloads only commit when they parse, and
 * condition edges get their true/false branch explanation here.
 *
 * The parent must key this component by node id (`key={node.id}`) so the
 * JSON textareas re-seed their local text when selection moves.
 */
export interface NodeConfigPanelProps {
  node: EditorNode;
  doc: WorkflowDoc | undefined;
  apiBaseUrl: string;
  /** Selectable resource paths (registry minus workflow / workflow_run). */
  resourceOptions: string[];
  /** Merge a partial config patch; `undefined` values delete the key. */
  onPatchConfig: (patch: Record<string, unknown>) => void;
  onChangeLabel: (label: string) => void;
  onDelete: () => void;
}

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

export function NodeConfigPanel({
  node,
  doc,
  apiBaseUrl,
  resourceOptions,
  onPatchConfig,
  onChangeLabel,
  onDelete,
}: NodeConfigPanelProps) {
  const meta = NODE_TYPE_META[node.data.nodeType];
  const config = node.data.config;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="text-sm font-semibold">{meta.label}</div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {node.data.nodeType} · <code>{node.id}</code>
        </div>
      </div>

      <Field label="Label">
        <Input
          value={node.data.label ?? ''}
          placeholder={meta.label}
          onChange={(e) => onChangeLabel(e.target.value)}
        />
      </Field>

      {node.data.nodeType === 'trigger_record' ? (
        <RecordTriggerFields
          config={config}
          resourceOptions={resourceOptions}
          onPatchConfig={onPatchConfig}
        />
      ) : null}

      {node.data.nodeType === 'trigger_schedule' ? (
        <ScheduleFields config={config} onPatchConfig={onPatchConfig} />
      ) : null}

      {node.data.nodeType === 'trigger_webhook' ? (
        <WebhookFields
          config={config}
          doc={doc}
          apiBaseUrl={apiBaseUrl}
          onPatchConfig={onPatchConfig}
        />
      ) : null}

      {node.data.nodeType === 'trigger_manual' ? (
        <p className="text-xs text-muted-foreground">
          No configuration. Trigger this workflow with the &quot;Run now&quot; button or the
          manual-run endpoint.
        </p>
      ) : null}

      {node.data.nodeType === 'create_record' ? (
        <>
          <ResourceField
            value={s(config.resource)}
            options={resourceOptions}
            onChange={(v) => onPatchConfig({ resource: v })}
          />
          <JsonField
            key={`${node.id}:data`}
            label="Data"
            value={config.data}
            requireObject
            required
            hint={TEMPLATE_HINT}
            onCommit={(v) => onPatchConfig({ data: v ?? {} })}
          />
        </>
      ) : null}

      {node.data.nodeType === 'update_record' ? (
        <>
          <ResourceField
            value={s(config.resource)}
            options={resourceOptions}
            onChange={(v) => onPatchConfig({ resource: v })}
          />
          <Field label="Record id" hint="Literal id or a template, e.g. {{trigger.record._id}}">
            <Input
              value={s(config.recordId)}
              placeholder="{{trigger.record._id}}"
              onChange={(e) => onPatchConfig({ recordId: e.target.value })}
            />
          </Field>
          <JsonField
            key={`${node.id}:data`}
            label="Data"
            value={config.data}
            requireObject
            required
            hint={TEMPLATE_HINT}
            onCommit={(v) => onPatchConfig({ data: v ?? {} })}
          />
        </>
      ) : null}

      {node.data.nodeType === 'delete_record' ? (
        <>
          <ResourceField
            value={s(config.resource)}
            options={resourceOptions}
            onChange={(v) => onPatchConfig({ resource: v })}
          />
          <Field label="Record id" hint="Literal id or a template, e.g. {{trigger.record._id}}">
            <Input
              value={s(config.recordId)}
              placeholder="{{trigger.record._id}}"
              onChange={(e) => onPatchConfig({ recordId: e.target.value })}
            />
          </Field>
        </>
      ) : null}

      {node.data.nodeType === 'http_request' ? (
        <HttpRequestFields nodeId={node.id} config={config} onPatchConfig={onPatchConfig} />
      ) : null}

      {node.data.nodeType === 'condition' ? (
        <ConditionFields config={config} onPatchConfig={onPatchConfig} />
      ) : null}

      <div className="mt-2 border-t border-border pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onDelete}>
          <Trash2 className="mr-1 h-4 w-4 text-destructive" />
          Delete node
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared field chrome
// ---------------------------------------------------------------------------

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ResourceField({
  value,
  options,
  onChange,
  label = 'Resource',
  allowWildcard = false,
}: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  label?: string;
  allowWildcard?: boolean;
}) {
  return (
    <Field label={label}>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue placeholder="Select a resource…" />
        </SelectTrigger>
        <SelectContent>
          {allowWildcard ? <SelectItem value="*">Any resource (*)</SelectItem> : null}
          {options.map((path) => (
            <SelectItem key={path} value={path}>
              {path}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/**
 * JSON object/value editor: free text locally, committing to node config
 * only while the text parses. Parent keys it by node id so switching
 * selection re-seeds the buffer.
 */
function JsonField({
  label,
  value,
  onCommit,
  required = false,
  requireObject = false,
  hint,
}: {
  label: string;
  value: unknown;
  onCommit: (value: unknown | undefined) => void;
  required?: boolean;
  requireObject?: boolean;
  hint?: string;
}) {
  const [text, setText] = useState(() =>
    value === undefined ? '' : JSON.stringify(value, null, 2)
  );
  const [error, setError] = useState<string | null>(null);

  function handleChange(next: string) {
    setText(next);
    if (!next.trim()) {
      if (required) {
        setError('Required — enter a JSON value.');
      } else {
        setError(null);
        onCommit(undefined);
      }
      return;
    }
    try {
      const parsed: unknown = JSON.parse(next);
      if (requireObject && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) {
        setError('Must be a JSON object, e.g. { "name": "{{trigger.record.name}}" }');
        return;
      }
      setError(null);
      onCommit(parsed);
    } catch {
      setError('Invalid JSON — last valid value is kept until this parses.');
    }
  }

  return (
    <Field label={label} hint={hint} error={error}>
      <Textarea
        value={text}
        rows={6}
        spellCheck={false}
        placeholder={requireObject ? '{ "field": "{{trigger.record.field}}" }' : '{}'}
        className={cn('font-mono text-xs', error && 'border-destructive')}
        onChange={(e) => handleChange(e.target.value)}
      />
    </Field>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      title={`Copy ${label}`}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// trigger_record — event builder + conditions
// ---------------------------------------------------------------------------

interface ConditionRow {
  path: string;
  op: string;
  value?: unknown;
}

function parseEvent(event: string): { resource: string; action: string } {
  if (!event) return { resource: '', action: 'created' };
  if (event === '*') return { resource: '*', action: '*' };
  const dot = event.indexOf('.');
  if (dot === -1) return { resource: event, action: '*' };
  return { resource: event.slice(0, dot), action: event.slice(dot + 1) || '*' };
}

function buildEvent(resource: string, action: string): string {
  if (!resource) return '';
  if (resource === '*') return '*';
  return `${resource}.${action || '*'}`;
}

function RecordTriggerFields({
  config,
  resourceOptions,
  onPatchConfig,
}: {
  config: Record<string, unknown>;
  resourceOptions: string[];
  onPatchConfig: (patch: Record<string, unknown>) => void;
}) {
  const { resource, action } = parseEvent(s(config.event));
  const conditions = useMemo<ConditionRow[]>(
    () => (Array.isArray(config.conditions) ? (config.conditions as ConditionRow[]) : []),
    [config.conditions]
  );

  function commitConditions(next: ConditionRow[]) {
    onPatchConfig({ conditions: next.length ? next : undefined });
  }

  return (
    <>
      <ResourceField
        value={resource}
        options={resourceOptions}
        allowWildcard
        onChange={(v) => onPatchConfig({ event: buildEvent(v, action) })}
      />
      <Field label="Event" hint="Which mutation on the resource fires this workflow.">
        <Select
          value={resource === '*' ? '*' : action || 'created'}
          disabled={resource === '*'}
          onValueChange={(v) => onPatchConfig({ event: buildEvent(resource, v) })}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select an event…" />
          </SelectTrigger>
          <SelectContent>
            {RECORD_EVENT_ACTIONS.map((a) => (
              <SelectItem key={a} value={a}>
                {a === '*' ? 'any (*)' : a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {s(config.event) ? (
        <p className="text-xs text-muted-foreground">
          Fires on <code>{s(config.event)}</code>
        </p>
      ) : null}
      <Field
        label="Conditions"
        hint="All must match for the trigger to fire. Value parses as JSON (numbers, booleans) and falls back to plain text."
      >
        <div className="flex flex-col gap-2">
          {conditions.map((row, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <Input
                value={row.path}
                placeholder="record.path"
                className="h-8 flex-1 text-xs"
                onChange={(e) => {
                  const next = conditions.slice();
                  next[i] = { ...row, path: e.target.value };
                  commitConditions(next);
                }}
              />
              <Select
                value={row.op || 'eq'}
                onValueChange={(op) => {
                  const next = conditions.slice();
                  next[i] = UNARY_OPS.has(op) ? { path: row.path, op } : { ...row, op };
                  commitConditions(next);
                }}
              >
                <SelectTrigger className="h-8 w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONDITION_OPS.map((op) => (
                    <SelectItem key={op} value={op}>
                      {op}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!UNARY_OPS.has(row.op || 'eq') ? (
                <Input
                  value={looseToText(row.value)}
                  placeholder="value"
                  className="h-8 flex-1 text-xs"
                  onChange={(e) => {
                    const next = conditions.slice();
                    next[i] = { ...row, value: parseLoose(e.target.value) };
                    commitConditions(next);
                  }}
                />
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                title="Remove condition"
                onClick={() => commitConditions(conditions.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => commitConditions([...conditions, { path: '', op: 'eq', value: '' }])}
          >
            <Plus className="mr-1 h-4 w-4" />
            Add condition
          </Button>
        </div>
      </Field>
    </>
  );
}

function parseLoose(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

function looseToText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// trigger_schedule
// ---------------------------------------------------------------------------

function ScheduleFields({
  config,
  onPatchConfig,
}: {
  config: Record<string, unknown>;
  onPatchConfig: (patch: Record<string, unknown>) => void;
}) {
  const schedule = s(config.schedule);
  const fieldCount = schedule.trim() ? schedule.trim().split(/\s+/).length : 0;
  const cronError =
    schedule.trim() && fieldCount !== 5
      ? `Expected 5 cron fields (minute hour day month weekday), got ${fieldCount}.`
      : null;

  return (
    <>
      <Field
        label="Cron schedule"
        error={cronError}
        hint="5-field cron: minute hour day-of-month month day-of-week. E.g. 0 9 * * 1-5 = weekdays at 09:00."
      >
        <Input
          value={schedule}
          placeholder="0 9 * * *"
          className="font-mono"
          onChange={(e) => onPatchConfig({ schedule: e.target.value })}
        />
      </Field>
      <Field label="Timezone" hint="IANA name, e.g. America/New_York. Defaults to the server's timezone.">
        <Input
          value={s(config.timezone)}
          placeholder="UTC"
          onChange={(e) => onPatchConfig({ timezone: e.target.value || undefined })}
        />
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------
// trigger_webhook
// ---------------------------------------------------------------------------

function WebhookFields({
  config,
  doc,
  apiBaseUrl,
  onPatchConfig,
}: {
  config: Record<string, unknown>;
  doc: WorkflowDoc | undefined;
  apiBaseUrl: string;
  onPatchConfig: (patch: Record<string, unknown>) => void;
}) {
  const url =
    doc?.webhookToken && doc._id
      ? `${apiBaseUrl}/api/hooks/workflow/${doc._id}/${doc.webhookToken}`
      : null;

  return (
    <>
      <Field
        label="Inbound URL"
        hint={url ? 'POST JSON to this URL to fire the workflow. The body is available as {{trigger.body.*}}.' : undefined}
      >
        {url ? (
          <div className="flex items-center gap-1.5">
            <code className="block flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-border bg-muted px-2 py-1.5 text-xs">
              {url}
            </code>
            <CopyButton text={url} label="webhook URL" />
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-border px-2 py-1.5 text-xs text-muted-foreground">
            Save the workflow to mint the webhook URL.
          </p>
        )}
      </Field>
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label>Require signature</Label>
          <p className="text-xs text-muted-foreground">
            Reject requests without a valid HMAC signature.
          </p>
        </div>
        <Switch
          checked={config.requireSignature === true}
          onCheckedChange={(checked) =>
            onPatchConfig({ requireSignature: checked ? true : undefined })
          }
        />
      </div>
      {config.requireSignature === true && doc?.webhookSecret ? (
        <Field label="Signing secret">
          <div className="flex items-center gap-1.5">
            <code className="block flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-border bg-muted px-2 py-1.5 text-xs">
              {doc.webhookSecret}
            </code>
            <CopyButton text={doc.webhookSecret} label="signing secret" />
          </div>
        </Field>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// http_request
// ---------------------------------------------------------------------------

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function HttpRequestFields({
  nodeId,
  config,
  onPatchConfig,
}: {
  nodeId: string;
  config: Record<string, unknown>;
  onPatchConfig: (patch: Record<string, unknown>) => void;
}) {
  return (
    <>
      <Field label="URL" hint={TEMPLATE_HINT}>
        <Input
          value={s(config.url)}
          placeholder="https://example.com/hook"
          onChange={(e) => onPatchConfig({ url: e.target.value })}
        />
      </Field>
      <Field label="Method">
        <Select
          value={s(config.method) || 'POST'}
          onValueChange={(v) => onPatchConfig({ method: v })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HTTP_METHODS.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <JsonField
        key={`${nodeId}:headers`}
        label="Headers"
        value={config.headers}
        requireObject
        onCommit={(v) => onPatchConfig({ headers: v })}
      />
      <JsonField
        key={`${nodeId}:body`}
        label="Body"
        value={config.body}
        hint="Any JSON value; string values may contain {{templates}}."
        onCommit={(v) => onPatchConfig({ body: v })}
      />
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label>Allow failure</Label>
          <p className="text-xs text-muted-foreground">
            Continue the run even when the request fails.
          </p>
        </div>
        <Switch
          checked={config.allowFailure === true}
          onCheckedChange={(checked) =>
            onPatchConfig({ allowFailure: checked ? true : undefined })
          }
        />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// condition
// ---------------------------------------------------------------------------

function ConditionFields({
  config,
  onPatchConfig,
}: {
  config: Record<string, unknown>;
  onPatchConfig: (patch: Record<string, unknown>) => void;
}) {
  const op = s(config.op) || 'eq';
  return (
    <>
      <Field label="Left" hint={TEMPLATE_HINT}>
        <Input
          value={s(config.left)}
          placeholder="{{trigger.record.status}}"
          onChange={(e) => onPatchConfig({ left: e.target.value })}
        />
      </Field>
      <Field label="Operator">
        <Select value={op} onValueChange={(v) => onPatchConfig({ op: v, ...(UNARY_OPS.has(v) ? { right: undefined } : {}) })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CONDITION_OPS.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {!UNARY_OPS.has(op) ? (
        <Field label="Right" hint="Parses as JSON (numbers, booleans) and falls back to plain text.">
          <Input
            value={looseToText(config.right)}
            placeholder="won"
            onChange={(e) => onPatchConfig({ right: parseLoose(e.target.value) })}
          />
        </Field>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Connect the <span className="font-medium text-emerald-600 dark:text-emerald-400">true</span> and{' '}
        <span className="font-medium text-red-600 dark:text-red-400">false</span> handles to the next
        step for each branch.
      </p>
    </>
  );
}
