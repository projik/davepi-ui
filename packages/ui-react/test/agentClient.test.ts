import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  probeAgent,
  streamAgentChat,
  listConversations,
  getConversation,
  type AgentChatEvent,
} from '../src/agent/client.js';

/**
 * Coverage for the standalone agent client: the `/health` probe (which drives
 * the dashboard→chat swap) and the SSE frame parser for `/chat`. The parser
 * must reassemble events split across chunk boundaries and forward the
 * orchestrator's event types unchanged.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, init: { status?: number; ok?: boolean } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
  } as unknown as Response;
}

/** Build a mock streaming Response whose body yields the given chunks. */
function sseResponse(chunks: string[]) {
  const encoder = new TextEncoder();
  let i = 0;
  const reader = {
    read: async () => {
      if (i < chunks.length) return { value: encoder.encode(chunks[i++]), done: false };
      return { value: undefined, done: true };
    },
  };
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/event-stream' }),
    body: { getReader: () => reader },
  } as unknown as Response;
}

describe('probeAgent', () => {
  it('returns the identity payload for a reachable davepi agent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          ok: true,
          agent: 'davepi-agent',
          auth: 'service',
          agentKey: 'content-lead',
          name: 'Content Lead',
          isTeam: true,
          team: [{ key: 'writer', name: 'Writer' }],
        })
      )
    );
    const info = await probeAgent('http://localhost:5060');
    expect(info).not.toBeNull();
    expect(info!.name).toBe('Content Lead');
    expect(info!.isTeam).toBe(true);
    expect(info!.team).toEqual([{ key: 'writer', name: 'Writer' }]);
  });

  it('returns null for a non-agent response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ hello: 'world' })));
    expect(await probeAgent('http://localhost:5060')).toBeNull();
  });

  it('returns null (never throws) on a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect(await probeAgent('http://localhost:5060')).toBeNull();
  });
});

describe('streamAgentChat', () => {
  it('parses SSE frames split across chunk boundaries', async () => {
    // A `token` frame deliberately split mid-JSON, then a `done` frame.
    const chunks = [
      'event: token\ndata: {"type":"to',
      'ken","text":"Hel',
      'lo"}\n\n',
      'event: done\ndata: {"type":"done"}\n\n',
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(chunks)));
    const events: AgentChatEvent[] = [];
    await streamAgentChat('http://localhost:5060', { message: 'hi' }, (e) => events.push(e));
    expect(events).toEqual([
      { type: 'token', text: 'Hello' },
      { type: 'done' },
    ]);
  });

  it('parses CRLF-delimited SSE frames', async () => {
    const chunks = [
      'event: token\r\ndata: {"type":"token","text":"hi"}\r\n\r\n',
      'event: done\r\ndata: {"type":"done"}\r\n\r\n',
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(chunks)));
    const events: AgentChatEvent[] = [];
    await streamAgentChat('http://localhost:5060', { message: 'hi' }, (e) => events.push(e));
    expect(events).toEqual([
      { type: 'token', text: 'hi' },
      { type: 'done' },
    ]);
  });

  it('synthesises a terminal done event when the stream ends without one', async () => {
    // Server drops the connection after a token, never sending done/final.
    const chunks = ['event: token\ndata: {"type":"token","text":"x"}\n\n'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(chunks)));
    const events: AgentChatEvent[] = [];
    await streamAgentChat('http://localhost:5060', { message: 'hi' }, (e) => events.push(e));
    expect(events).toEqual([
      { type: 'token', text: 'x' },
      { type: 'done' },
    ]);
  });

  it('does not double-emit done when the server already sent one', async () => {
    const chunks = ['event: done\ndata: {"type":"done"}\n\n'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(chunks)));
    const events: AgentChatEvent[] = [];
    await streamAgentChat('http://localhost:5060', { message: 'hi' }, (e) => events.push(e));
    expect(events).toEqual([{ type: 'done' }]);
  });

  it('forwards tool_call, render, and final events verbatim', async () => {
    const chunks = [
      'event: tool_call\ndata: {"type":"tool_call","name":"list_article"}\n\n',
      'event: render\ndata: {"type":"render","payload":{"type":"table","title":null,"columns":[{"key":"a","label":"A"}],"rows":[{"a":1}]}}\n\n',
      'event: final\ndata: {"type":"final","text":"done","history":[]}\n\n',
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(chunks)));
    const events: AgentChatEvent[] = [];
    await streamAgentChat('http://localhost:5060', { message: 'go' }, (e) => events.push(e));
    expect(events.map((e) => e.type)).toEqual(['tool_call', 'render', 'final']);
    expect(events[1]).toMatchObject({ type: 'render', payload: { type: 'table' } });
  });

  it('surfaces a non-stream JSON error as an error event', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          { error: { code: 'UNLINKED', message: 'link first', linkUrl: 'http://x/link/1' } },
          { status: 401, ok: false }
        )
      )
    );
    const events: AgentChatEvent[] = [];
    await streamAgentChat('http://localhost:5060', { message: 'hi' }, (e) => events.push(e));
    expect(events).toEqual([
      { type: 'error', code: 'UNLINKED', message: 'link first', linkUrl: 'http://x/link/1' },
    ]);
  });

  it('sends conversationId in the body only when provided', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse(['event: done\ndata: {"type":"done"}\n\n']));
    vi.stubGlobal('fetch', fetchMock);

    await streamAgentChat('http://localhost:5060', { message: 'hi' }, () => {});
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('conversationId');

    await streamAgentChat(
      'http://localhost:5060',
      { message: 'hi', conversationId: 'sess-3f9c' },
      () => {}
    );
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      conversationId: 'sess-3f9c',
    });
  });
});

describe('listConversations', () => {
  it('returns sanitised rows on success (unsupported: false)', async () => {
    const rows = [
      { conversationId: 'sess-3f9c', channelUserId: null, status: 'open', lastTurnAt: 'x', preview: 'hi' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ conversations: rows })));
    const result = await listConversations('http://localhost:5060');
    expect(result.unsupported).toBe(false);
    expect(result.conversations).toEqual([
      {
        conversationId: 'sess-3f9c',
        channelUserId: null,
        status: 'open',
        lastTurnAt: 'x',
        snapshotAt: null,
        preview: 'hi',
      },
    ]);
  });

  it('drops malformed rows so callers can render without guards', async () => {
    const rows = [
      { conversationId: 'ok', status: 'open', lastTurnAt: 'x' },
      { status: 'open' }, // no conversationId → dropped
      null, // → dropped
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ conversations: rows })));
    const result = await listConversations('http://localhost:5060');
    expect(result.conversations?.map((c) => c.conversationId)).toEqual(['ok']);
  });

  it('flags a 404 as definitively unsupported (agent < 0.5.0)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, { status: 404, ok: false })));
    expect(await listConversations('http://localhost:5060')).toEqual({
      conversations: null,
      unsupported: true,
    });
  });

  it('treats a network error / 5xx / malformed body as a transient miss (not unsupported)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect(await listConversations('http://localhost:5060')).toEqual({
      conversations: null,
      unsupported: false,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, { status: 503, ok: false })));
    expect(await listConversations('http://localhost:5060')).toEqual({
      conversations: null,
      unsupported: false,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ nope: true })));
    expect(await listConversations('http://localhost:5060')).toEqual({
      conversations: null,
      unsupported: false,
    });
  });
});

describe('getConversation', () => {
  it('returns the transcript and path-encodes the id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        conversationId: 'a/b',
        status: 'open',
        lastTurnAt: 'x',
        history: [{ role: 'user', content: 'hi' }],
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const detail = await getConversation('http://localhost:5060', 'a/b');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:5060/conversations/a%2Fb');
    expect(detail.history).toEqual([{ role: 'user', content: 'hi' }]);
  });

  it('throws on 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, { status: 404, ok: false })));
    await expect(getConversation('http://localhost:5060', 'nope')).rejects.toThrow(
      'Conversation not found'
    );
  });

  it('defaults history to an empty array when missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ conversationId: 'x', status: 'open', lastTurnAt: 'x' }))
    );
    const detail = await getConversation('http://localhost:5060', 'x');
    expect(detail.history).toEqual([]);
  });

  it('filters malformed turns out of history', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          conversationId: 'x',
          status: 'open',
          lastTurnAt: 'x',
          history: [
            { role: 'user', content: 'hi' },
            { role: 'system', content: 'nope' }, // bad role → dropped
            { role: 'assistant', content: 42 }, // non-string content → dropped
            { role: 'assistant', content: 'ok' },
          ],
        })
      )
    );
    const detail = await getConversation('http://localhost:5060', 'x');
    expect(detail.history).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'ok' },
    ]);
  });
});
