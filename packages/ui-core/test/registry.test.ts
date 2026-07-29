import { describe, it, expect } from 'vitest';
import { SchemaRegistry } from '../src/describe/registry.js';
import { manifest } from './fixtures/manifest.js';

describe('SchemaRegistry', () => {
  const registry = new SchemaRegistry(manifest);

  it('lists short paths in sorted order', () => {
    expect(registry.paths()).toEqual(['account', 'contact', 'deal', 'workflow']);
  });

  it('resolves a resource by short path', () => {
    const entry = registry.get('account');
    expect(entry?.collection).toBe('account');
  });

  it('uses explicit label/pluralLabel/displayField when provided', () => {
    const display = registry.display('account');
    expect(display).toEqual({
      label: 'Account',
      pluralLabel: 'Accounts',
      displayField: 'accountName',
    });
  });

  it('falls back to labelize + pluralize when hints are absent', () => {
    const display = registry.display('contact');
    expect(display.label).toBe('Contact');
    expect(display.pluralLabel).toBe('Contacts');
    // First searchable String non-FK field wins (first_name).
    expect(display.displayField).toBe('first_name');
  });

  it('surfaces backend-synthesised inverse hasMany from sibling belongsTo', () => {
    const rels = registry.relations('account');
    const dealsEdge = rels.find((r) => r.target === 'deal');
    expect(dealsEdge).toBeDefined();
    expect(dealsEdge?.foreignKey).toBe('accountId');
    expect(dealsEdge?.kind).toBe('hasMany');
    // `inverse: true` on the backend translates to `declared: false`
    // (the parent didn't author it) plus the explicit `inverse: true` flag.
    expect(dealsEdge?.declared).toBe(false);
    expect(dealsEdge?.inverse).toBe(true);
    // Backend marks synthetic inverses `callable: false` — they're
    // discovery hints, not addressable via REST `__include` / MCP /
    // GraphQL. Consumers (RelatedList) fetch via a foreign-key filter.
    expect(dealsEdge?.callable).toBe(false);
  });

  it('does not synthesise an inverse for stamped tenant fields like contact.accountId', () => {
    const rels = registry.relations('account');
    const contactsEdge = rels.find((r) => r.target === 'contact');
    // Contact's accountId is the tenant marker (stamped), not a parent
    // FK — backend does not auto-synthesise an inverse without a
    // belongsTo declaration. UI hides the field from forms instead.
    expect(contactsEdge).toBeUndefined();
  });

  it('exposes declared relations on deal', () => {
    const rels = registry.relations('deal');
    const account = rels.find((r) => r.name === 'account');
    expect(account?.declared).toBe(true);
    expect(account?.kind).toBe('belongsTo');
    expect(account?.foreignKey).toBe('accountId');
    expect(account?.inverse).toBeUndefined();
  });

  it('returns empty relations for resources with no relations block', () => {
    expect(registry.relations('contact')).toEqual([]);
  });

  it('exposes callable:false on edges so consumers can filter them from UI tabs', () => {
    const rels = registry.relations('account');
    const callable = rels.filter((r) => r.callable !== false);
    const nonCallable = rels.filter((r) => r.callable === false);
    // The `deals` inverse edge is callable:false — it must NOT appear in UI tabs.
    expect(nonCallable.map((r) => r.name)).toContain('deals');
    // After filtering, the callable list must not include the `deals` edge.
    expect(callable.map((r) => r.name)).not.toContain('deals');
  });

  it('previews a record using displayField', () => {
    expect(registry.preview('account', { accountName: 'Acme' })).toBe('Acme');
    expect(registry.preview('account', { _id: 'abc123' })).toBe('abc123');
  });

  it('exposes a declared state machine via stateMachine()', () => {
    const machine = registry.stateMachine('workflow', 'status');
    expect(machine).toBeDefined();
    expect(machine?.initial).toBe('draft');
    expect(machine?.states).toEqual(['draft', 'active', 'paused', 'archived']);
    expect(machine?.transitions.draft).toEqual(['active', 'archived']);
  });

  it('returns undefined from stateMachine() for fields / resources without one', () => {
    expect(registry.stateMachine('workflow', 'name')).toBeUndefined();
    expect(registry.stateMachine('account', 'status')).toBeUndefined();
    expect(registry.stateMachine('nope', 'status')).toBeUndefined();
  });

  it('lists legal next states via transitionsFrom()', () => {
    expect(registry.transitionsFrom('workflow', 'status', 'draft')).toEqual([
      'active',
      'archived',
    ]);
    expect(registry.transitionsFrom('workflow', 'status', 'paused')).toEqual([
      'active',
      'archived',
    ]);
  });

  it('returns [] from transitionsFrom() for terminal / unknown states and missing machines', () => {
    // Terminal state declares an explicit empty transition list.
    expect(registry.transitionsFrom('workflow', 'status', 'archived')).toEqual([]);
    // States the machine has never heard of are treated as terminal.
    expect(registry.transitionsFrom('workflow', 'status', 'bogus')).toEqual([]);
    // No machine at all → [] so callers can render buttons unguarded.
    expect(registry.transitionsFrom('account', 'status', 'draft')).toEqual([]);
  });

  it('surfaces endpoints.mcp when the backend declares MCP tools', () => {
    expect(registry.get('workflow')?.endpoints.mcp).toContain('create_workflow');
    expect(registry.get('account')?.endpoints.mcp).toBeUndefined();
  });
});
