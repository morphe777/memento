// D-220: « Aujourd'hui » through the API with a token — choose a task of the week, read it, refusal outside the week.
import { openDb, runMigrations } from '@memento/db';
import { seed } from '@memento/domain';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { createToken } from '../src/auth.ts';

describe('D-220 tasks of the day API', () => {
  it('PUT /tasks/:id/today: refused outside the week, then shown in the execution of the week', async () => {
    const { db, sqlite } = openDb(':memory:');
    runMigrations(db);
    seed({ db, sqlite, actor: 'me' });
    const app = await buildApp({ db, sqlite, cookieSecure: false, webDist: '/nonexistent' });
    const headers = { authorization: `Bearer ${createToken(db, 'bot', 'read_write').token}` };
    const call = (method: 'GET' | 'POST' | 'PUT', path: string, payload?: object) =>
      app.inject({ method, url: `/api/v1${path}`, headers, payload });
    const task = (await call('POST', '/tasks', { title: 'Colis', durationMin: 15 })).json();
    const refused = await call('PUT', `/tasks/${task.id}/today`, { today: true });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().code).toBe('NOT_IN_WEEK');
    await call('PUT', `/tasks/${task.id}/current-week`, { inWeek: true });
    expect((await call('PUT', `/tasks/${task.id}/today`, { today: true })).statusCode).toBe(200);
    const { currentWeek } = (await call('GET', '/auth/me')).json();
    const ex = (await call('GET', `/weeks/${currentWeek}/execution`)).json();
    expect(ex.tasks).toMatchObject([{ taskId: task.id, today: true }]);
  });
});
