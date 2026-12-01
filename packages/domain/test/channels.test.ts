// D-200: each notice (evening recap, week / month / quarter report) chooses its channels: the app (Web Push on
// every subscribed device) and Telegram.
import { eq, schema } from '@memento/db';
import { describe, expect, it } from 'vitest';
import { setTelegramToken } from '../src/services/daily.ts';
import { notifyFrozenReports, runDailyRecapJob, runDueJobs } from '../src/services/jobs.ts';
import { runDataMigrations } from '../src/services/migrations.ts';
import { addPushSubscription, type PushSender } from '../src/services/push.ts';
import { getSettings, patchSettings } from '../src/settings.ts';
import { makeCtx } from './helpers.ts';

const all = { app: true, telegram: true };

function setup() {
  const ctx = makeCtx('2026-11-02T07:00:00.000Z'); // Monday W45, 08:00 Paris
  addPushSubscription(ctx, {
    endpoint: 'https://web.push.apple.com/iphone',
    keys: { p256dh: 'p', auth: 'a' },
    label: 'iphone',
  });
  setTelegramToken(ctx, '123456:ABC-def');
  patchSettings(ctx, { 'notify.telegram_chat_id': '42', 'notify.daily_recap': { time: '19:30', ai: false } });
  const pushed: string[] = [];
  const sender: PushSender = async (_s, payload) => {
    pushed.push(JSON.parse(payload).title);
  };
  const telegram: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    telegram.push(String(JSON.parse(String(init?.body)).text));
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }) as typeof fetch;
  return { ctx, sender, pushed, telegram, restore: () => (globalThis.fetch = realFetch) };
}

describe('D-200 a channel per notice', () => {
  it('all notices go everywhere by default', () => {
    expect(getSettings(makeCtx())['notify.channels']).toEqual({
      daily: all,
      week: all,
      month: all,
      quarter: all,
    });
  });

  it('a report goes only through its checked channels; none checked = not sent', async () => {
    const { ctx, sender, pushed, telegram, restore } = setup();
    try {
      patchSettings(ctx, {
        'notify.channels': {
          daily: all,
          week: { app: true, telegram: false },
          month: { app: false, telegram: true },
          quarter: { app: false, telegram: false },
        },
      });
      const out = await notifyFrozenReports(ctx, {}, runDueJobs(ctx), sender);
      expect(out).toEqual({ notify_week: 'done', notify_month: 'done', notify_quarter: 'skipped' });
      expect(pushed).toEqual(['📊 Rapport de la semaine prêt']);
      expect(telegram).toHaveLength(1);
      expect(telegram[0]).toContain('Rapport du mois prêt');
    } finally {
      restore();
    }
  });

  it('the evening recap: app only, then nowhere (the job skips)', async () => {
    const { ctx, sender, pushed, telegram, restore } = setup();
    try {
      ctx.setNow('2026-11-02T18:31:00.000Z'); // 19:31 Paris
      const channels = getSettings(ctx)['notify.channels'];
      patchSettings(ctx, { 'notify.channels': { ...channels, daily: { app: true, telegram: false } } });
      expect(await runDailyRecapJob(ctx, {}, sender)).toBe('done');
      expect(pushed).toHaveLength(1);
      expect(telegram).toHaveLength(0);
      ctx.setNow('2026-11-03T18:31:00.000Z');
      patchSettings(ctx, { 'notify.channels': { ...channels, daily: { app: false, telegram: false } } });
      expect(await runDailyRecapJob(ctx, {}, sender)).toBe('skipped');
      expect(pushed).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it('migration: a recap or reports turned off before stay off on both channels', () => {
    const ctx = makeCtx();
    const { setting } = schema;
    ctx.db
      .insert(setting)
      .values({ key: 'notify.daily_recap', value: { enabled: false, time: '19:30', ai: true } })
      .onConflictDoUpdate({
        target: setting.key,
        set: { value: { enabled: false, time: '19:30', ai: true } },
      })
      .run();
    ctx.db.insert(setting).values({ key: 'notify.reports', value: false }).onConflictDoNothing().run();
    ctx.db.delete(setting).where(eq(setting.key, 'migration.d200_channels')).run();
    runDataMigrations(ctx);
    const none = { app: false, telegram: false };
    expect(getSettings(ctx)['notify.channels']).toEqual({
      daily: none,
      week: none,
      month: none,
      quarter: none,
    });
  });
});
