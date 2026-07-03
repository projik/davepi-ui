import { useCallback, useEffect, useRef, useState } from 'react';
import { Send, Bot, User, Wrench, Users, AlertTriangle, Loader2 } from 'lucide-react';
import {
  streamAgentChat,
  type AgentInfo,
  type ChatMessage,
  type AgentRenderPayload,
  type AgentTablePayload,
} from '@davepi/ui-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

/**
 * Standard AI chat interface for the admin dashboard, wired to a
 * `@davepi/agent` process. Rendered by `DashboardPage` in place of the
 * resource-card grid when an agent is detected + reachable (see `useAgent`).
 *
 * It is a plain single-thread chat: the browser always talks to the agent's
 * one `POST /chat` endpoint, so when the agent is a team leader the
 * delegation happens server-side and "chatting with the leader" needs no
 * special handling here. The team roster (if any) is surfaced in the header.
 *
 * This file lives in the app template on purpose — clone-and-edit it to
 * restyle the chat, add message persistence, or render charts.
 */

interface AgentChatProps {
  url: string;
  title: string;
  placeholder: string;
  info: AgentInfo | null;
}

/** One rendered turn. Assistant turns accumulate streamed text + tool traces. */
interface Turn {
  role: 'user' | 'assistant';
  content: string;
  tools: string[];
  renders: AgentRenderPayload[];
  pending: boolean;
  error?: string;
}

function RenderedTable({ payload }: { payload: AgentTablePayload }) {
  return (
    <div className="my-2 overflow-x-auto rounded-md border">
      {payload.title ? (
        <div className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium">
          {payload.title}
        </div>
      ) : null}
      <Table>
        <TableHeader>
          <TableRow>
            {payload.columns.map((c) => (
              <TableHead key={c.key}>{c.label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {payload.rows.map((row, i) => (
            <TableRow key={i}>
              {payload.columns.map((c) => (
                <TableCell key={c.key}>{formatCell(row[c.key])}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function RenderPayload({ payload }: { payload: AgentRenderPayload }) {
  if (payload.type === 'table') return <RenderedTable payload={payload} />;
  // Charts arrive as a Vega-Lite spec. Rendering Vega pulls in a heavy
  // dependency, so the template ships a compact placeholder — drop in
  // `vega-embed` here if you want live charts.
  return (
    <div className="my-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
      📊 {payload.title || 'Chart'} — Vega-Lite spec available (add a chart
      renderer to display it).
    </div>
  );
}

export function AgentChat({ url, title, placeholder, info }: AgentChatProps) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns]);

  // Abort any in-flight stream if the component unmounts mid-turn.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Mutate the trailing (assistant) turn in place as events stream in.
  const patchLast = useCallback((fn: (t: Turn) => Turn) => {
    setTurns((prev) => {
      const last = prev[prev.length - 1];
      if (!last) return prev;
      const next = prev.slice();
      next[next.length - 1] = fn(last);
      return next;
    });
  }, []);

  const send = useCallback(async () => {
    const message = input.trim();
    if (!message || busy) return;

    const history: ChatMessage[] = turns
      .filter((t) => !t.error)
      .map((t) => ({ role: t.role, content: t.content }));

    setInput('');
    setBusy(true);
    setTurns((prev) => [
      ...prev,
      { role: 'user', content: message, tools: [], renders: [], pending: false },
      { role: 'assistant', content: '', tools: [], renders: [], pending: true },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamAgentChat(url, { message, history, signal: controller.signal }, (evt) => {
        switch (evt.type) {
          case 'token':
            patchLast((t) => ({ ...t, content: t.content + evt.text }));
            break;
          case 'tool_call':
            patchLast((t) => ({ ...t, tools: [...t.tools, evt.name] }));
            break;
          case 'render':
            patchLast((t) => ({ ...t, renders: [...t.renders, evt.payload] }));
            break;
          case 'final':
            // The final text is authoritative — replace any streamed draft.
            patchLast((t) => ({ ...t, content: evt.text || t.content, pending: false }));
            break;
          case 'error':
            patchLast((t) => ({
              ...t,
              pending: false,
              error: evt.linkUrl
                ? `${evt.message} (${evt.linkUrl})`
                : evt.message,
            }));
            break;
          case 'done':
            patchLast((t) => ({ ...t, pending: false }));
            break;
        }
      });
    } catch (err) {
      patchLast((t) => ({
        ...t,
        pending: false,
        error: err instanceof Error ? err.message : 'Failed to reach the agent',
      }));
    } finally {
      // Defensive: streamAgentChat synthesises a terminal `done` on EOF, but
      // if it rejected before any event the assistant bubble could still be
      // pending — clear it so the spinner never gets stuck.
      patchLast((t) => (t.pending ? { ...t, pending: false } : t));
      setBusy(false);
      abortRef.current = null;
    }
  }, [input, busy, turns, url, patchLast]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-8rem)] w-full max-w-3xl flex-col">
      <header className="flex items-center gap-3 border-b pb-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Bot className="size-5" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
          {info?.isTeam && info.team.length ? (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Users className="size-3" />
              Team lead · {info.team.map((m) => m.name).join(', ')}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">AI assistant</p>
          )}
        </div>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto py-4">
        {turns.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <Bot className="size-8 opacity-40" />
            <p className="text-sm">Ask {title} anything about your data.</p>
          </div>
        ) : null}

        {turns.map((turn, i) => (
          <div
            key={i}
            className={cn('flex gap-3', turn.role === 'user' ? 'justify-end' : 'justify-start')}
          >
            {turn.role === 'assistant' ? (
              <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Bot className="size-4" />
              </div>
            ) : null}
            <div
              className={cn(
                'max-w-[80%] rounded-lg px-3 py-2 text-sm',
                turn.role === 'user'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted'
              )}
            >
              {turn.tools.length ? (
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {turn.tools.map((name, j) => (
                    <span
                      key={j}
                      className="inline-flex items-center gap-1 rounded bg-background/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                    >
                      <Wrench className="size-3" />
                      {name}
                    </span>
                  ))}
                </div>
              ) : null}

              {turn.content ? (
                <div className="whitespace-pre-wrap break-words">{turn.content}</div>
              ) : turn.pending && !turn.error ? (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              ) : null}

              {turn.renders.map((payload, j) => (
                <RenderPayload key={j} payload={payload} />
              ))}

              {turn.error ? (
                <div className="mt-1 flex items-start gap-1.5 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{turn.error}</span>
                </div>
              ) : null}
            </div>
            {turn.role === 'user' ? (
              <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
                <User className="size-4" />
              </div>
            ) : null}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="flex items-end gap-2 border-t pt-3">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          rows={1}
          className="max-h-40 min-h-[44px] resize-none"
        />
        <Button
          onClick={() => void send()}
          disabled={busy || !input.trim()}
          size="icon"
          className="size-11 shrink-0"
          aria-label="Send message"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        </Button>
      </div>
    </div>
  );
}
