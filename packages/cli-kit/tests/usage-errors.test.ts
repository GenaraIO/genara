import { describe, expect, it } from 'bun:test';
import { Command } from 'commander';
import { EventEmitter } from 'node:events';
import { endQuietlyOnClosedPipe, unknownOptionOf } from '../src/commander';
import { buildRenderError } from '../src/render-output';

const create = (): Command => {
  const root = new Command('genara').option('--json');
  return root.command('services').command('create').requiredOption('--name <value>').option('--base-url <value>');
};

describe('usage errors', () => {
  it('names a mistyped option, with the one meant, before the required one it hides', () => {
    expect(unknownOptionOf(create(), ['services', 'create', '--nme', 'x'])).toMatchObject({ code: 'unknown_option', message: 'unknown option --nme', hint: 'Did you mean --name?' });
  });

  it('knows the options of the command and of its parents', () => {
    expect(unknownOptionOf(create(), ['services', 'create', '--json', '--base-url=/x'])).toBeNull();
  });

  it('ends quietly when the reader of the pipe is gone', () => {
    const stream = new EventEmitter() as unknown as NodeJS.WriteStream;
    const codes: number[] = [];
    endQuietlyOnClosedPipe(stream, (code) => codes.push(code));
    endQuietlyOnClosedPipe(stream, (code) => codes.push(code));
    stream.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
    expect(codes).toEqual([0]);
  });

  it('says what to do when no plugin is enabled, and how to see the plugins under --quiet', () => {
    expect(buildRenderError({ errors: ['ERR_NO_PLUGIN_ENABLED'] }).hint).toContain('genara install genara/nestjs');
    expect(buildRenderError({ errors: ['boom'] }, { quiet: true }).hint).toBe('Run it again without --quiet to see what the plugins said.');
  });

  it('names the upgrade when a plugin uses a manifest field this genara does not know', () => {
    const readHint = (error: string) => buildRenderError({ errors: [error] }).hint;
    expect(readHint('genara/nestjs@0.25.1: invalid manifest: (root): Unrecognized key: "frameworkVersion"')).toContain('genara extension upgrade');
    expect(readHint('genara/nestjs@0.25.1: invalid manifest: version: Invalid string')).toBe('See the messages above.');
  });
});

describe('help', () => {
  it('marks a required option', async () => {
    const { addGlobalOptions } = await import('../src/commander');
    const root = new Command('genara');
    const create = root.command('create').requiredOption('--name <value>', 'name of the service').option('--description <value>', 'what it is for');
    addGlobalOptions(root);
    const help = create.helpInformation();
    expect(help).toMatch(/--name <value>\s+required: name of the service/);
    expect(help).toMatch(/--description <value>\s+what it is for/);
  });
});
