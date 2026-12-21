import { describe, expect, it } from 'bun:test';
import { Command } from 'commander';
import { addGlobalOptions, commandPath, report } from '../src/commander';

describe('a usage error of a rendered program', () => {
  const build = (): Command => {
    const program = new Command('genara');
    program.command('services').command('delete').argument('<id>').option('--cascade').action(() => undefined);
    addGlobalOptions(program);
    return program;
  };

  it('names the words that call a command', () => {
    const program = build();
    const remove = program.commands[0]!.commands[0]!;
    expect(commandPath(remove)).toBe('genara services delete');
  });

  it('points the hint at the help of the command that failed', async () => {
    const written: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string) => written.push(chunk) > 0) as typeof process.stderr.write;
    try {
      const code = await build()
        .parseAsync(['services', 'delete', 'x', '--bogus'], { from: 'user' })
        .then(() => 0, report);
      expect(code).toBe(2);
    } finally {
      process.stderr.write = write;
    }
    expect(written.join('')).toContain("unknown option '--bogus'");
    expect(written.join('')).toContain('hint: See `genara services delete --help`.');
  });

  it('names every missing required option and lists all options of the command, the global ones left out', async () => {
    const program = new Command('genara');
    program.command('create').requiredOption('--name <value>', 'name of the project').requiredOption('--slug <value>', 'short name').option('--template <value>', 'template to start from').action(() => undefined);
    addGlobalOptions(program);
    const written: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string) => written.push(chunk) > 0) as typeof process.stderr.write;
    try {
      expect(await program.parseAsync(['create', '--slug', 'shop'], { from: 'user' }).then(() => 0, report)).toBe(2);
      expect(await program.parseAsync(['create'], { from: 'user' }).then(() => 0, report)).toBe(2);
    } finally {
      process.stderr.write = write;
    }
    const text = written.join('');
    expect(text).toContain('genara: required option --name not given\n');
    expect(text).toContain('genara: required options --name, --slug not given\nhint: genara create --name <value> --slug <value> …');
    expect(text).toContain('Options of genara create:\n  --name <value>      name of the project (required)\n  --slug <value>      short name (required)\n  --template <value>  template to start from\n');
    expect(text).not.toContain('--quiet');
  });
});
