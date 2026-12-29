import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';

describe('D-115 an emoji does not shift what is read after it', () => {
  it.each(['🎁 Cadeau demain 30 min', '🎁🎉 Cadeau demain 30 min'])('%s', (text) => {
    const r = D.parseTaskText(text, { today: '2026-12-29' });
    expect(r).toMatchObject({ dueDate: '2026-12-30', durationMin: 30 });
    expect(r.title).toBe(text.replace(' demain 30 min', ''));
  });
});
