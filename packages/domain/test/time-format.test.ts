// Paris dates: one shared formatter, the same days and hours as before around midnight, clock changes and year ends.
import { describe, expect, it, vi } from 'vitest';

const CASES: [iso: string, date: string, time: string][] = [
  ['2026-12-31T22:59:59Z', '2026-12-31', '23:59'], // last minute of the year in Paris
  ['2026-12-31T23:00:00Z', '2027-01-01', '00:00'], // midnight is 00:00, never 24:00
  ['2026-03-29T00:59:00Z', '2026-03-29', '01:59'], // clocks go forward
  ['2026-03-29T01:00:00Z', '2026-03-29', '03:00'],
  ['2026-10-25T00:30:00Z', '2026-10-25', '02:30'], // clocks go back: 02:30 twice
  ['2026-10-25T01:30:00Z', '2026-10-25', '02:30'],
  ['2026-06-30T21:59:00Z', '2026-06-30', '23:59'], // summer: UTC+2
  ['2026-06-30T22:00:00Z', '2026-07-01', '00:00'],
  ['2028-02-28T23:00:00Z', '2028-02-29', '00:00'], // leap day
];

describe('Paris dates', () => {
  it('trap dates: same day and hour, whatever the order of the calls', async () => {
    const { parisClock, parisDate } = await import('../src/time.ts');
    for (const [iso, date, time] of [...CASES, ...[...CASES].reverse()]) {
      expect(parisDate(new Date(iso))).toBe(date);
      expect(parisClock(new Date(iso))).toEqual({ date, time });
    }
    expect(() => parisDate(new Date('hier'))).toThrow(RangeError);
  });

  it('builds no formatter per call', async () => {
    const { parisClock, parisDate } = await import('../src/time.ts');
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      for (const [iso] of CASES) {
        parisDate(new Date(iso));
        parisClock(new Date(iso));
      }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
