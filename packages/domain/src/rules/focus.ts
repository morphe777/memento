// D-213 (user request 20/12/2026): « Focus » of the week (projects of the plan) and of the month (objectives of
// the quarter). One rule for both: the pinned ones first, in the order they were pinned, then the others in their
// own order (planned time for the week, urgency for the month); the first N are the focus, the others « le reste ».
import { DomainError } from '../errors.ts';

/** D-213, D-219: the number of focus, a setting of Configuration (2 by default), one for the week, one for the month. */
export const FOCUS_COUNT_MIN = 1;
export const FOCUS_COUNT_MAX = 20;

export type Ranked<T> = {
  item: T;
  /** 1 = first. */
  rank: number;
  /** Among the first N. */
  focus: boolean;
  pinned: boolean;
  /** D-213: would be in the focus without the pins, pushed out by one: « sorti du focus ». */
  out: boolean;
};

/**
 * D-213: pins come first in pin order (at most N count: a pin never makes the focus bigger), then `sorted` in its
 * order. A pin that names nothing of the list is ignored.
 */
export function rankFocus<T extends { id: string }>(sorted: T[], pins: string[], n: number): Ranked<T>[] {
  const pinned = pins
    .map((id) => sorted.find((x) => x.id === id))
    .filter((x): x is T => !!x)
    .slice(0, n);
  const pinIds = new Set(pinned.map((x) => x.id));
  const plainTop = new Set(sorted.slice(0, n).map((x) => x.id));
  return [...pinned, ...sorted.filter((x) => !pinIds.has(x.id))].map((item, i) => ({
    item,
    rank: i + 1,
    focus: i < n,
    pinned: pinIds.has(item.id),
    out: i >= n && plainTop.has(item.id),
  }));
}

/**
 * D-213: pin (on) or unpin an id. Pins of ids no longer in the list (`known`) are dropped. As many pins as wanted,
 * up to N: one more is refused.
 */
export function nextPins(pins: string[], id: string, on: boolean, n: number, known: string[]): string[] {
  const listed = pins.filter((p) => known.includes(p));
  if (on && listed.includes(id)) return listed; // already pinned: its place is kept
  const kept = listed.filter((p) => p !== id);
  if (!on) return kept;
  if (!known.includes(id))
    throw new DomainError('FOCUS_NOT_LISTED', 'Seul un élément de la liste du focus peut être épinglé.');
  if (kept.length >= n)
    throw new DomainError(
      'FOCUS_PINS_FULL',
      `Déjà ${n} épinglé${n > 1 ? 's' : ''} : c'est le nombre de focus. Retire une étoile d'abord.`,
    );
  return [...kept, id];
}

/** D-214: the lines written by hand, each at the rank of its focus: an emptied one stays, empty, at its place. */
export function rankedLines(lines: string[], n: number): string[] {
  const kept = lines.slice(0, n);
  while (kept.length && !kept[kept.length - 1]) kept.pop();
  return kept;
}

/** D-214: a cap as it is shown or sent: without its empty lines. */
export const shownCap = <T extends { items: { text: string }[] }>(cap: T): T => ({
  ...cap,
  items: cap.items.filter((i) => i.text),
});

/** D-213: the cap is out of date when the focus is no longer the one it was written for (same ids, same order). */
export const capOutdated = (writtenFor: string[] | null | undefined, focus: string[]) =>
  (writtenFor ?? []).join(',') !== focus.join(',');
