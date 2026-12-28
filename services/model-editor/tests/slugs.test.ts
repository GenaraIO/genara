import { describe, expect, it } from 'bun:test';
import { answersProjects, joinSlugs, readSlugs } from '../src/slugs.js';

const slugs = readSlugs([{ projectId: 'p1', slug: 'shop' }]);

describe('the slug of a local project', () => {
  it('stands after the name, in one project, a list and a page', () => {
    const shown = { id: 'p1', name: 'Shop', slug: 'shop', tags: [] };
    const project = { id: 'p1', name: 'Shop', tags: [] };
    expect(Object.keys(joinSlugs(project, slugs) as object)).toEqual(['id', 'name', 'slug', 'tags']);
    expect(joinSlugs([project], slugs)).toEqual([shown]);
    expect(joinSlugs({ data: [project], total: 1 }, slugs)).toEqual({ data: [shown], total: 1 });
  });

  it('leaves alone what is no project of this computer', () => {
    for (const answer of [{ id: 'p2', name: 'Other' }, { success: true }, undefined, 'text']) expect(joinSlugs(answer, slugs)).toEqual(answer);
  });

  it('is joined to the answers that carry projects only', () => {
    expect(['/project-service', '/project-service/shop', '/project-service/shop/duplicate', '/project-service/trash'].every(answersProjects)).toBe(true);
    expect(['/project-service/shop/services', '/project-local/slugs', '/history-service/feed'].some(answersProjects)).toBe(false);
  });
});
