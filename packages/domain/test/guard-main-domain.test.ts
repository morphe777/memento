import { describe, expect, it } from 'vitest';
import * as D from '../src/index.ts';
import { lookups, makeCtx } from './helpers.ts';

describe('D-226 the Santé / Famille guard looks at the main domain only', () => {
  it('a Maison project with Santé as second domain is not brought back first', () => {
    const ctx = makeCtx('2026-10-20T08:00:00.000Z');
    const { group, domain } = lookups(ctx);
    const add = (title: string, groups: string[], importance: 'low' | 'high') => {
      const p = D.createProject(ctx, {
        title,
        successCriterion: 'Fait',
        importance,
        groupIds: groups.map((g) => group(g).id),
        primaryDomainId: domain('Maison').id,
      } as D.ProjectCreate);
      D.createTask(ctx, { title: `${title} 1`, durationMin: 60, projectId: p.id } as D.TaskCreate);
      D.promoteProject(ctx, p.id);
    };
    for (let i = 0; i < 4; i++) add(`Maison ${i}`, ['Travaux'], 'high');
    add('Mixte', ['Travaux', 'Sport'], 'low');
    const consider = D.getPlanningPage(ctx, '2026-W43').groups.find((g) => g.key === 'consider')!;
    expect(consider.cards.map((c) => c.title)).not.toContain('Mixte');
  });
});
