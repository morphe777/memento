// D-213: Focus of the week and of the month through the API — pins and number of focus with a token; the ↻ of
// the cap (AI) stays for the interface.
import { openDb, runMigrations } from '@memento/db';
import { seed } from '@memento/domain';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { createToken } from '../src/auth.ts';

async function setup() {
  const { db, sqlite } = openDb(':memory:');
  runMigrations(db);
  seed({ db, sqlite, actor: 'me' });
  const app = await buildApp({ db, sqlite, cookieSecure: false, webDist: '/nonexistent' });
  const t = createToken(db, 'bot', 'read_write');
  return { app, bot: { authorization: `Bearer ${t.token}` } };
}

describe('D-213 focus API', () => {
  it('D-219 number of focus read and set with a token, 1 to 20', async () => {
    const { app, bot } = await setup();
    const url = '/api/v1/focus-counts';
    expect((await app.inject({ method: 'GET', url, headers: bot })).json()).toEqual({ week: 2, month: 2 });
    const put = await app.inject({ method: 'PUT', url, headers: bot, payload: { week: 6 } });
    expect(put.json()).toEqual({ week: 6, month: 2 });
    expect((await app.inject({ method: 'PUT', url, headers: bot, payload: { month: 21 } })).statusCode).toBe(
      400,
    );
  });

  it('a pin outside the focus list is refused with its code; the month board is read', async () => {
    const { app, bot } = await setup();
    const pin = await app.inject({
      method: 'PUT',
      url: '/api/v1/week-plans/2026-W47/focus/pins',
      headers: bot,
      payload: { id: 'nope', pinned: true },
    });
    expect(pin.statusCode).toBe(422);
    expect(pin.json().code).toBe('FOCUS_NOT_LISTED');
    const month = await app.inject({ method: 'GET', url: '/api/v1/month-plans/2026-11/focus', headers: bot });
    expect(month.json()).toMatchObject({ month: '2026-11', count: 2, entries: [], cap: null });
    const refresh = await app.inject({
      method: 'POST',
      url: '/api/v1/month-plans/2026-11/focus/refresh',
      headers: bot,
    });
    expect(refresh.statusCode).toBe(403);
  });
});
