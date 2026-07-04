import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Send,
  Bot,
  User,
  Wrench,
  Users,
  AlertTriangle,
  Loader2,
  Plus,
  MessageSquare,
} from 'lucide-react';
import {
  streamAgentChat,
  listConversations,
  getConversation,
  type AgentInfo,
  type ChatMessage,
  type AgentRenderPayload,
  type AgentTablePayload,
  type ConversationSummary,
  type ConversationStatus,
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
 * Persistence & resume (agent ≥ 0.5.0): in *service* mode the agent persists a
 * conversation only when the client sends a stable `conversationId` on
 * `POST /chat`. We mint one per conversation, hold it in `sessionStorage` so a
 * reload continues the same transcript, and send it on every turn. A sidebar
 * lists past conversations (`GET /conversations`) and resumes one on click
 * (`GET /conversations/:id`). The sidebar feature-detects: older agents 404
 * these routes, so it stays hidden and the chat works exactly as before.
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

/**
 * Per-agent `sessionStorage` key for the active conversation id, so a reload
 * (or new tab from the same session) continues the same transcript instead of
 * silently forking a fresh one. Keyed by agent URL to avoid one agent's id
 * leaking into another when the operator repoints the app.
 */
const STORAGE_PREFIX = 'davepi:agent:conversation:';
const storageKey = (url: string) => `${STORAGE_PREFIX}${url}`;

function loadStoredId(url: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(url));
  } catch {
    return null;
  }
}

function storeId(url: string, id: string | null): void {
  try {
    if (id) sessionStorage.setItem(storageKey(url), id);
    else sessionStorage.removeItem(storageKey(url));
  } catch {
    /* private mode / storage disabled — persistence simply degrades to none */
  }
}

/** Mint a stable conversation id, falling back if `crypto.randomUUID` is absent. */
function mintConversationId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** Compact relative-ish timestamp for the sidebar (e.g. "3m ago", "Jul 4"). */
function formatTurnAt(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diffMs = Date.now() - then;
  const min = Math.round(diffMs / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const STATUS_DOT: Record<string, string> = {
  open: 'bg-emerald-500',
  resolved: 'bg-sky-500',
  abandoned: 'bg-muted-foreground/40',
};

function statusDotClass(status: ConversationStatus): string {
  return STATUS_DOT[status] ?? 'bg-muted-foreground/40';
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

/**
 * Left-rail list of persisted conversations. Rendered only when the agent
 * answered `GET /conversations` (see `sidebarAvailable` in `AgentChat`), so
 * older agents that 404 the route never show it.
 */
function ConversationSidebar({
  conversations,
  activeId,
  loading,
  sharedIdentity,
  onSelect,
  onNew,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  loading: boolean;
  sharedIdentity: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r pr-3 md:flex">
      <Button
        onClick={onNew}
        variant="outline"
        size="sm"
        className="mb-3 w-full justify-start gap-2"
      >
        <Plus className="size-4" />
        New chat
      </Button>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {loading && conversations.length === 0 ? (
          <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading…
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            No saved conversations yet.
          </p>
        ) : (
          conversations.map((c) => (
            <button
              key={c.conversationId}
              type="button"
              onClick={() => onSelect(c.conversationId)}
              className={cn(
                'flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent',
                c.conversationId === activeId && 'bg-accent'
              )}
            >
              <span className="flex items-center gap-1.5">
                <span
                  className={cn('size-1.5 shrink-0 rounded-full', statusDotClass(c.status))}
                  title={c.status}
                />
                <span className="truncate">
                  {c.preview || c.conversationId}
                </span>
              </span>
              <span className="pl-3 text-[11px] text-muted-foreground">
                {formatTurnAt(c.lastTurnAt)}
              </span>
            </button>
          ))
        )}
      </div>

      {sharedIdentity ? (
        <p className="mt-2 border-t pt-2 text-[11px] leading-snug text-muted-foreground">
          Conversations are shared by all admins of this deployment.
        </p>
      ) : null}
    </aside>
  );
}

export function AgentChat({ url, title, placeholder, info }: AgentChatProps) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  // Persistence is only meaningful in service mode: there the agent keys the
  // transcript on the `conversationId` we send. In per-user mode it keys on its
  // own cookie and ignores the body value, so we don't mint or send one.
  const persistEnabled = info?.auth === 'service';

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  // `null` = not yet probed; `true`/`false` = the `/conversations` route
  // answered / 404'd. The sidebar renders only when `true`.
  const [sidebarAvailable, setSidebarAvailable] = useState<boolean | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const resumeAbortRef = useRef<AbortController | null>(null);
  // Monotonic token so an out-of-order resume response (rapid clicks) can't
  // clobber the most recent selection.
  const resumeTokenRef = useRef(0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns]);

  // Abort any in-flight stream / resume fetch if the component unmounts.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      resumeAbortRef.current?.abort();
    },
    []
  );

  // Restore the active conversation id for this session so a reload continues
  // the same transcript rather than forking a new one. Service mode only.
  useEffect(() => {
    if (!persistEnabled) {
      setConversationId(null);
      return;
    }
    const stored = loadStoredId(url);
    if (stored) setConversationId(stored);
  }, [persistEnabled, url]);

  // Feature-detect + populate the sidebar. Hides it for good only when the
  // route is *definitively* absent (`unsupported` — an agent < 0.5.0); a
  // transient failure leaves the flag untouched so an established sidebar
  // survives a blip and keeps re-probing on later turns.
  const refreshConversations = useCallback(async () => {
    setListLoading(true);
    const { conversations: rows, unsupported } = await listConversations(url);
    setListLoading(false);
    if (rows) {
      setSidebarAvailable(true);
      setConversations(rows);
    } else if (unsupported) {
      setSidebarAvailable(false);
    }
    // else: transient miss — keep the current availability + last-known list.
  }, [url]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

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
    if (!message || busy || resuming) return;

    const history: ChatMessage[] = turns
      .filter((t) => !t.error)
      .map((t) => ({ role: t.role, content: t.content }));

    // Persist only when the agent is in service mode AND its `/conversations`
    // route wasn't found to be absent — so we skip `conversationId` entirely
    // for older/unreachable agents (`sidebarAvailable === false`). `null`
    // (not yet probed) is treated as supported, so the very first turn still
    // persists rather than racing the health probe.
    const persistSupported = persistEnabled && sidebarAvailable !== false;

    // Mint the conversation id lazily on the first turn, then reuse it for
    // every subsequent turn so they append to one transcript.
    let activeId = conversationId;
    if (persistSupported && !activeId) {
      activeId = mintConversationId();
      setConversationId(activeId);
      storeId(url, activeId);
    }

    setInput('');
    setResumeError(null);
    setBusy(true);
    setTurns((prev) => [
      ...prev,
      { role: 'user', content: message, tools: [], renders: [], pending: false },
      { role: 'assistant', content: '', tools: [], renders: [], pending: true },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamAgentChat(
        url,
        {
          message,
          history,
          conversationId: persistSupported ? activeId ?? undefined : undefined,
          signal: controller.signal,
        },
        (evt) => {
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
      // A completed turn may have created/updated a persisted row — refresh the
      // sidebar so a brand-new conversation shows up (and moves to the top).
      if (sidebarAvailable !== false) void refreshConversations();
    }
  }, [
    input,
    busy,
    resuming,
    turns,
    url,
    patchLast,
    conversationId,
    persistEnabled,
    sidebarAvailable,
    refreshConversations,
  ]);

  // Start a fresh conversation: drop the transcript and mint a new id.
  const newChat = useCallback(() => {
    abortRef.current?.abort();
    resumeAbortRef.current?.abort();
    resumeTokenRef.current += 1;
    setResuming(false);
    setTurns([]);
    setInput('');
    setResumeError(null);
    if (persistEnabled) {
      const id = mintConversationId();
      setConversationId(id);
      storeId(url, id);
    } else {
      setConversationId(null);
    }
  }, [persistEnabled, url]);

  // Load a past conversation's transcript and continue posting to its id.
  // Guards against interleaving: it marks the UI busy (blocking sends), aborts
  // any prior in-flight resume, and drops its own result if a newer resume (or
  // `newChat`) has since bumped the token — so rapid clicks can't apply
  // out-of-order and land on the wrong transcript.
  const resumeConversation = useCallback(
    async (id: string) => {
      if (busy || resuming || id === conversationId) return;
      resumeAbortRef.current?.abort();
      const controller = new AbortController();
      resumeAbortRef.current = controller;
      const token = (resumeTokenRef.current += 1);
      setResuming(true);
      setResumeError(null);
      try {
        const detail = await getConversation(url, id, controller.signal);
        if (token !== resumeTokenRef.current) return; // superseded
        setTurns(
          detail.history.map((m) => ({
            role: m.role,
            content: m.content,
            tools: [],
            renders: [],
            pending: false,
          }))
        );
        setConversationId(detail.conversationId);
        if (persistEnabled) storeId(url, detail.conversationId);
      } catch (err) {
        if (controller.signal.aborted || token !== resumeTokenRef.current) return;
        setResumeError(
          err instanceof Error ? err.message : 'Failed to load that conversation'
        );
      } finally {
        if (token === resumeTokenRef.current) setResuming(false);
      }
    },
    [busy, resuming, conversationId, url, persistEnabled]
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  const showSidebar = sidebarAvailable === true;

  return (
    <div
      className={cn(
        'mx-auto flex h-[calc(100vh-8rem)] w-full gap-4',
        showSidebar ? 'max-w-5xl' : 'max-w-3xl'
      )}
    >
      {showSidebar ? (
        <ConversationSidebar
          conversations={conversations}
          activeId={conversationId}
          loading={listLoading}
          sharedIdentity={persistEnabled}
          onSelect={(id) => void resumeConversation(id)}
          onNew={newChat}
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b pb-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Bot className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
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
        {showSidebar ? (
          <Button
            onClick={newChat}
            variant="ghost"
            size="icon"
            className="shrink-0 md:hidden"
            aria-label="New chat"
          >
            <Plus className="size-4" />
          </Button>
        ) : null}
      </header>

      {resumeError ? (
        <div className="mt-2 flex items-start gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{resumeError}</span>
        </div>
      ) : null}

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
          placeholder={resuming ? 'Loading conversation…' : placeholder}
          rows={1}
          disabled={resuming}
          className="max-h-40 min-h-[44px] resize-none"
        />
        <Button
          onClick={() => void send()}
          disabled={busy || resuming || !input.trim()}
          size="icon"
          className="size-11 shrink-0"
          aria-label="Send message"
        >
          {busy || resuming ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Send className="size-4" />
          )}
        </Button>
      </div>
      </div>
    </div>
  );
}
