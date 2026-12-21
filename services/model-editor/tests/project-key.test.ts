import { describe, expect, it } from 'bun:test';
import { Command } from 'commander';
import { pickProject, projectKeyOf } from '../src/setup';

const projects = [
  { id: 'id-shop', name: 'Shop', slug: 'shop' },
  { id: 'id-blog-1', name: 'Blog', slug: 'blog' },
  { id: 'id-blog-2', name: 'Blog', slug: 'blog-2' },
];

describe('a platform project named by slug or name', () => {
  it('takes the slug first, then a name only one project has, case ignored', () => {
    expect(pickProject(projects, 'SHOP')).toBe('id-shop');
    expect(pickProject(projects, 'blog-2')).toBe('id-blog-2');
    expect(pickProject([{ id: 'id-x', name: 'Genara OSS', slug: 'genara-oss' }], 'genara oss')).toBe('id-x');
  });

  it('refuses a name two projects share, with their slugs, and an unknown one', () => {
    expect(() => pickProject([{ ...projects[1]!, slug: 'blog-1' }, projects[2]!], 'blog')).toThrow('2 platform projects are named blog');
    expect(() => pickProject(projects, 'nope')).toThrow('no platform project with the slug or name nope');
  });

  it('reads the project from a <project> argument or --project, and leaves an id alone', async () => {
    const seen: (string | undefined)[] = [];
    const program = new Command().exitOverride();
    program.hook('preAction', (_program, action) => void seen.push(projectKeyOf(action)));
    program.command('get').argument('<project>').action(() => undefined);
    program.command('list').option('--project <value>').action(() => undefined);
    await program.parseAsync(['get', 'genara-oss'], { from: 'user' });
    await program.parseAsync(['list', '--project', 'Genara OSS'], { from: 'user' });
    await program.parseAsync(['get', '09f09525-b286-4c27-b77e-d348898aa86f'], { from: 'user' });
    expect(seen).toEqual(['genara-oss', 'Genara OSS', undefined]);
  });
});
