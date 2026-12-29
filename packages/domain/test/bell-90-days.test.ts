import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { makeCtx } from './helpers.ts';

describe('D-117 the bell', () => {
  it('lists every notice kept, beyond 50', () => {
    const ctx = makeCtx('2026-11-09T08:00:00.000Z');
    for (let i = 0; i < 60; i++) D.recordNotification(ctx, { kind: 'daily', title: `n${i}`, html: 'x' });
    const r = D.listNotifications(ctx);
    expect([r.unread, r.items.length]).toEqual([60, 60]);
  });
});
