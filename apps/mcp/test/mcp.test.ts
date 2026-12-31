import type { AddressInfo } from 'node:net';
import { openDb, runMigrations } from '@memento/db';
import { parisDate, seed } from '@memento/domain';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../api/src/app.ts';
import { createToken, setUserPassword } from '../../api/src/auth.ts';

let api: Awaited<ReturnType<typeof buildApp>>;
let mcpUrl = '';
let token = '';
let cookie = '';
let testDb: ReturnType<typeof openDb>['db'];

async function rpc(method: string, params: unknown, auth = token) {
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}

beforeAll(async () => {
  const { db, sqlite } = openDb(':memory:');
  runMigrations(db);
  testDb = db;
  seed({ db, sqlite, actor: 'me' });
  await setUserPassword(db, 'owner', 'correct horse battery');
  token = createToken(db, 'claude', 'read_write').token;
  api = await buildApp({ db, sqlite, cookieSecure: false, webDist: '/nonexistent' });
  await api.listen({ port: 0, host: '127.0.0.1' });
  const login = await api.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { login: 'owner', password: 'correct horse battery' },
  });
  cookie = `memento_session=${login.cookies[0].value}`;
  process.env.MEMENTO_API_URL = `http://127.0.0.1:${(api.server.address() as AddressInfo).port}/api/v1`;
  process.env.MEMENTO_MCP_NO_LISTEN = '1';
  const { http } = await import('../src/index.ts');
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', () => r()));
  mcpUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
});

afterAll(async () => {
  await api.close();
});

it('API unreachable: /mcp answers 503, not a wrong request', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) =>
    String(url).startsWith(mcpUrl)
      ? real(url, init)
      : Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
  try {
    expect((await rpc('tools/list', {})).status).toBe(503);
  } finally {
    globalThis.fetch = real;
  }
});

describe('MCP L6', () => {
  it('D-61 complete_task without actualMin checks the task', async () => {
    const tool = async (name: string, args: unknown) => {
      const { body } = await rpc('tools/call', { name, arguments: args });
      const text = body.result.content[0].text;
      return body.result.isError ? text : JSON.parse(text);
    };
    const made = await tool('add_inbox_task', { title: 'Arroser', durationMin: 15 });
    expect(await tool('complete_task', { id: made.id })).toMatchObject({ task: { status: 'done' } });
  });
  it('requires a bearer token', async () => {
    expect((await rpc('tools/list', {}, '')).status).toBe(401);
  });

  it('exposes the §9 tools', async () => {
    await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    const { body } = await rpc('tools/list', {});
    const names = body.result.tools.map((t: { name: string }) => t.name);
    for (const n of [
      'search',
      'get_guide',
      'get_experiences',
      'get_context',
      'list_domains',
      'create_idea',
      'create_project',
      'promote_idea',
      'duplicate_project',
      'duplicate_objective',
      'get_calendar',
      'parse_task',
      'create_tasks',
      'add_inbox_task',
      'get_week_plan',
      'set_week_plan_items',
      'get_report',
      'list_changes',
      'add_resource',
      'list_meta_objectives',
      'get_meta_objective',
      'create_meta_objective',
      'update_meta_objective',
      'set_objective_meta',
      'set_project_dependencies',
      'add_project_dependency',
      'remove_project_dependency',
      'get_plan_graph',
      'preview_plan_changes',
      'apply_plan_changes',
      'reorder_objectives',
    ]) {
      expect(names).toContain(n);
    }
    // D-60: deletion tools exist, for explicit requests only (said in their description).
    for (const n of ['delete_task', 'delete_project', 'delete_objective', 'delete_meta_objective'])
      expect(names).toContain(n);
  });

  it('D-204 to D-206: exact domain names, short name and vault page of a project, obsidian link', async () => {
    const tool = async (name: string, args: unknown) => {
      const { body } = await rpc('tools/call', { name, arguments: args });
      const text = body.result.content[0].text;
      return body.result.isError ? text : JSON.parse(text);
    };
    const domains = await tool('list_domains', {});
    expect(Object.keys(domains[0])).toEqual(['id', 'name', 'description', 'archived']);
    const groups = (await api.inject({ url: '/api/v1/groups', headers: { cookie } })).json();
    const made = await tool('create_project', {
      title: 'Serre du jardin',
      groupIds: [groups[0].id],
      shortName: 'Serre',
      vaultPath: 'Maison/Serre/Serre.md',
      tasks: [{ title: 'Mesurer', durationMin: 15 }],
    });
    expect(made).toMatchObject({ shortName: 'Serre', vaultPath: 'Maison/Serre/Serre.md' });
    await tool('update_project', { id: made.id, shortName: 'Serre 2' });
    expect(await tool('get_project', { id: made.id })).toMatchObject({ shortName: 'Serre 2' });
    const listed = await tool('list_projects', {});
    expect(listed.find((p: { id: string }) => p.id === made.id).shortName).toBe('Serre 2');
    expect(await tool('update_project', { id: made.id, shortName: 'a/b' })).toContain('INVALID_SHORT_NAME');
    const link = { ownerType: 'project', ownerId: made.id, label: 'x' };
    expect(await tool('add_resource', { ...link, url: 'obsidian://open?vault=x&file=y' })).toMatchObject({
      url: 'obsidian://open?vault=x&file=y',
    });
    expect(await tool('add_resource', { ...link, url: 'javascript:alert(1)' })).toContain(
      'UNKNOWN_LINK_SCHEME',
    );
  });

  it('D-60: deletes a task through MCP, journaled as ai:claude', async () => {
    const created = await rpc('tools/call', {
      name: 'add_inbox_task',
      arguments: { title: 'À supprimer', durationMin: 30 },
    });
    const id = JSON.parse(created.body.result.content[0].text).id;
    const { body } = await rpc('tools/call', { name: 'delete_task', arguments: { id } });
    expect(body.result.isError).toBeFalsy();
    const changes = (await api.inject({ url: '/api/v1/changes?actor=ai', headers: { cookie } })).json();
    expect(
      changes.some(
        (c: { action: string; title: string }) => c.action === 'delete' && c.title === 'À supprimer',
      ),
    ).toBe(true);
    await api.inject({
      method: 'POST',
      url: '/api/v1/changes/mark-reviewed',
      headers: { cookie },
      payload: { ids: changes.map((c: { id: string }) => c.id) },
    });
  });

  it('a task created through MCP shows in "À revoir" as ai:claude, and marking it reviewed removes it', async () => {
    // H-15: the database is shared by the file's tests; start from an empty « À revoir », whatever ran before.
    const pending = (await api.inject({ url: '/api/v1/changes?actor=ai', headers: { cookie } })).json();
    await api.inject({
      method: 'POST',
      url: '/api/v1/changes/mark-reviewed',
      headers: { cookie },
      payload: { ids: pending.map((c: { id: string }) => c.id) },
    });
    const { body } = await rpc('tools/call', {
      name: 'add_inbox_task',
      arguments: { title: 'Rappeler le garage', durationMin: 30 },
    });
    expect(body.result.isError).toBeFalsy();
    const changes = (await api.inject({ url: '/api/v1/changes?actor=ai', headers: { cookie } })).json();
    expect(changes[0]).toMatchObject({ actor: 'ai:claude', title: 'Rappeler le garage', action: 'create' });
    await api.inject({
      method: 'POST',
      url: '/api/v1/changes/mark-reviewed',
      headers: { cookie },
      payload: { ids: [changes[0].id] },
    });
    expect((await api.inject({ url: '/api/v1/changes?actor=ai', headers: { cookie } })).json()).toHaveLength(
      0,
    );
  });

  it('get_guide returns the AI guide as Markdown', async () => {
    const res = (await rpc('tools/call', { name: 'get_guide', arguments: {} })).body;
    expect(res.result.content[0].text).toMatch(/^# Mémento — guide de l'API pour une IA/);
  });

  it('business errors come back as tool errors with the readable code', async () => {
    const groups = (await api.inject({ url: '/api/v1/groups', headers: { cookie } })).json();
    const idea = (
      await rpc('tools/call', {
        name: 'create_idea',
        arguments: { title: 'Peinture', groupIds: [groups[0].id] },
      })
    ).body;
    const id = JSON.parse(idea.result.content[0].text).id;
    await rpc('tools/call', { name: 'promote_idea', arguments: { id } });
    const res = (
      await rpc('tools/call', {
        name: 'set_project_month',
        arguments: { id, month: parisDate().slice(0, 7) }, // H-15: the app's month (Paris), not UTC's
      })
    ).body;
    expect(res.result.isError).toBe(true);
    expect(JSON.parse(res.result.content[0].text).code).toBe('MONTH_PROJECT_INCOMPLETE');
  });

  it('Vue Plan: get_plan_graph returns the graph', async () => {
    const res = (await rpc('tools/call', { name: 'get_plan_graph', arguments: { includeReserve: true } }))
      .body;
    expect(res.result.isError).toBeFalsy();
    const graph = JSON.parse(res.result.content[0].text);
    expect(graph.version).toBeTypeOf('string');
    expect(Array.isArray(graph.objectives)).toBe(true);
  });

  it('Vue Plan: a self dependency is refused with DEPENDENCY_SELF', async () => {
    const groups = (await api.inject({ url: '/api/v1/groups', headers: { cookie } })).json();
    const idea = (
      await rpc('tools/call', {
        name: 'create_idea',
        arguments: { title: 'Dépendance', groupIds: [groups[0].id] },
      })
    ).body;
    const id = JSON.parse(idea.result.content[0].text).id;
    const res = (
      await rpc('tools/call', { name: 'set_project_dependencies', arguments: { id, dependsOn: [id] } })
    ).body;
    expect(res.result.isError).toBe(true);
    expect(JSON.parse(res.result.content[0].text).code).toBe('DEPENDENCY_SELF');
  });

  it('Vue Plan: a read-only token previews but cannot apply', async () => {
    const ro = createToken(testDb, 'lecteur', 'read').token;
    const ops = [
      { op: 'reorderObjectives', quarter: '2026-Q4', ids: ['00000000-0000-4000-8000-000000000001'] },
    ];
    const prev = (await rpc('tools/call', { name: 'preview_plan_changes', arguments: { ops } }, ro)).body;
    expect(JSON.parse(prev.result.content[0].text).code).not.toBe('READ_ONLY_TOKEN');
    const res = (await rpc('tools/call', { name: 'apply_plan_changes', arguments: { ops } }, ro)).body;
    expect(res.result?.isError ?? !!res.error).toBe(true);
  });
});

describe('get_context follows the clock of Paris', () => {
  it('on the 1st at 00:30 in Paris, the month projects are those of the new month', async () => {
    const before = new Date();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:30:00Z'), shouldAdvanceTime: true });
    const spy = vi.spyOn(globalThis, 'fetch');
    try {
      await rpc('tools/call', { name: 'get_context', arguments: {} });
      const urls = spy.mock.calls.map((c) => String(c[0]));
      expect(urls.find((u) => u.includes('/projects?'))).toContain('month=2027-01');
    } finally {
      spy.mockRestore();
      // H-15: back to the clock of the suite. The real one may be over 30 days later: the session would be expired.
      if (process.env.MEMENTO_TEST_NOW) vi.setSystemTime(before);
      else vi.useRealTimers();
    }
  });
});

describe('H-12 tools an AI can use safely', () => {
  type Tool = {
    name: string;
    annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
    inputSchema: { properties?: Record<string, { description?: string }> };
  };
  const tools = async (auth = token) => (await rpc('tools/list', {}, auth)).body.result.tools as Tool[];

  it('every parameter is described; reading and destructive tools are marked', async () => {
    const all = await tools();
    const undescribed = all.flatMap((t) =>
      Object.entries(t.inputSchema.properties ?? {})
        .filter(([, v]) => !v.description)
        .map(([k]) => `${t.name}.${k}`),
    );
    expect(undescribed).toEqual([]);
    const byName = new Map(all.map((t) => [t.name, t.annotations]));
    expect(byName.get('get_project')).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(byName.get('delete_task')).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(byName.get('set_week_plan_items')).toMatchObject({ destructiveHint: true });
    expect(byName.get('complete_task')).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });

  it('a read token sees only the reading tools', async () => {
    const ro = createToken(testDb, 'lecteur-h12', 'read').token;
    const names = (await tools(ro)).map((t) => t.name);
    expect(names).toContain('get_project');
    expect(names).toContain('list_tasks');
    expect(names.some((n) => /^(delete|create|update|complete)_/.test(n))).toBe(false);
  });

  it('list_inbox, list_tasks and get_task read the tasks', async () => {
    const created = await api.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: { cookie },
      payload: { title: 'Lire le contrat', durationMin: 15 },
    });
    const id = created.json().id;
    const call = async (name: string, args: object) =>
      JSON.parse((await rpc('tools/call', { name, arguments: args })).body.result.content[0].text);
    expect((await call('list_inbox', {})).map((t: { id: string }) => t.id)).toContain(id);
    expect(
      (await call('list_tasks', { projectId: 'inbox', limit: 500 })).map((t: { id: string }) => t.id),
    ).toContain(id);
    expect((await call('get_task', { id })).title).toBe('Lire le contrat');
  });

  it('an unknown token is refused at once', async () => {
    expect((await rpc('tools/list', {}, 'not-a-token')).status).toBe(401);
  });

  it('D-146: a well-formed but unknown token, and a revoked one, are refused too, whatever the call', async () => {
    const gone = createToken(testDb, 'gone', 'read_write');
    await api.inject({ method: 'DELETE', url: `/api/v1/tokens/${gone.id}`, headers: { cookie } });
    for (const t of ['mem_unknown', gone.token]) {
      expect((await rpc('tools/list', {}, t)).status).toBe(401);
      expect((await rpc('tools/call', { name: 'list_inbox', arguments: {} }, t)).status).toBe(401);
    }
  });
});

describe('C-03 a tool only reaches its own route', () => {
  const addTask = async (title: string) =>
    JSON.parse(
      (await rpc('tools/call', { name: 'add_inbox_task', arguments: { title, durationMin: 30 } })).body.result
        .content[0].text,
    ).id as string;
  const exists = async (id: string) =>
    (await api.inject({ url: `/api/v1/tasks/${id}`, headers: { cookie } })).statusCode === 200;

  it.each([
    (id: string) => `../tasks/${id}`,
    (id: string) => `..%2Ftasks%2F${id}`,
    (id: string) => `%2e%2e/tasks/${id}`,
    () => '..',
    () => '',
  ])('remove_vacation with a path in « from » is refused and the task stays', async (from) => {
    const id = await addTask('Ne pas supprimer');
    const res = (await rpc('tools/call', { name: 'remove_vacation', arguments: { from: from(id) } })).body;
    expect(res.result?.isError ?? !!res.error).toBe(true);
    expect(await exists(id)).toBe(true);
  });

  it('path parameters are encoded segments: `..` and empty values are refused', async () => {
    const { p } = await import('../src/index.ts');
    expect(p`/vacations/${'2026-11-10'}`).toBe('/vacations/2026-11-10');
    expect(p`/reports/by-period/${'week'}/${'a/b?c'}`).toBe('/reports/by-period/week/a%2Fb%3Fc');
    expect(() => p`/vacations/${'..'}`).toThrow();
    expect(() => p`/vacations/${'.'}`).toThrow();
    expect(() => p`/reports/by-period/${undefined}/${'2026-W45'}`).toThrow();
  });

  it('week, date and period parameters follow the domain schemas', async () => {
    for (const [name, args] of [
      ['get_week_plan', { isoWeek: '../tasks' }],
      ['propose_week_plan', { isoWeek: '2026-45' }],
      ['get_report', { kind: 'week', periodKey: '../../tasks' }],
      ['get_daily_recap', { date: '2026-13-45' }],
      ['add_vacation', { from: '2026-10-45', to: '2026-10-46' }],
    ] as const) {
      const res = (await rpc('tools/call', { name, arguments: args })).body;
      expect([name, res.result?.isError ?? !!res.error]).toEqual([name, true]);
    }
  });
});

describe('C-05 the MCP refuses an invalid recurrence rule', () => {
  it.each(['FREQ=DAILY;INTERVAL=abc', 'FREQ=NOPE', 'FREQ=WEEKLY;BYDAY=XX', 'FREQ=DAILY;INTERVAL=0'])(
    'update_task %s: tool error INVALID_RECURRENCE, the API still answers',
    async (rule) => {
      const created = (
        await rpc('tools/call', { name: 'add_inbox_task', arguments: { title: 'Arroser', durationMin: 5 } })
      ).body;
      const id = JSON.parse(created.result.content[0].text).id;
      const res = (await rpc('tools/call', { name: 'update_task', arguments: { id, recurrenceRule: rule } }))
        .body;
      expect(res.result.isError).toBe(true);
      expect(JSON.parse(res.result.content[0].text).code).toBe('INVALID_RECURRENCE');
      expect((await api.inject({ url: '/api/v1/health' })).statusCode).toBe(200);
    },
  );
});
