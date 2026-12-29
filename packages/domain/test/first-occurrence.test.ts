import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';

describe('D-115 first occurrence from today included, whatever the interval', () => {
  it.each([
    ['Arroser toutes les 2 semaines le lundi', '2026-12-28', '2026-12-28'],
    ['Arroser toutes les 2 semaines le lundi', '2026-12-30', '2027-01-04'],
    ['Relevé tous les 3 mois le 1er', '2026-12-29', '2027-01-01'],
    ['Relevé tous les 2 mois le 15', '2026-12-29', '2027-01-15'],
  ])('%s, from %s', (text, today, dueDate) => {
    const r = D.parseTaskText(text, { today });
    expect(r.dueDate).toBe(dueDate);
    expect(r.recurrenceRule).toMatch(/INTERVAL=/);
  });
});
