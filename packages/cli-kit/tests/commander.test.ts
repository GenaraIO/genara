import { describe, expect, it } from 'bun:test';
import { Command } from 'commander';
import { addGlobalOptions, commandPath, refuseEmptyUpdates, refusal, report } from '../src/commander';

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

describe('an update without a change', () => {
  it('is refused with the options it takes, and runs once one is given', async () => {
    let ran = 0;
    const program = new Command('genara');
    program.command('update').argument('<id>').option('--name <value>', 'new name').option('--project <value>', 'the project').action(() => {
      ran += 1;
    });
    addGlobalOptions(program);
    refuseEmptyUpdates(program);
    const written: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string) => written.push(chunk) > 0) as typeof process.stderr.write;
    try {
      expect(await program.parseAsync(['update', 'x', '--project', 'shop'], { from: 'user' }).then(() => 0, report)).toBe(2);
      expect(await program.parseAsync(['update', 'x', '--name', 'Shop'], { from: 'user' }).then(() => 0, report)).toBe(0);
    } finally {
      process.stderr.write = write;
    }
    expect(ran).toBe(1);
    expect(written.join('')).toContain('genara: nothing to change: give at least one option\n');
    expect(written.join('')).toContain('Options of genara update:\n  --name <value>     new name\n');
  });
});

describe('a paged list of the project API', () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({ id: `p${index + 1}` }));
  const server = (calls: Record<string, string>[]) => async (request: { query?: Record<string, string> }) => {
    calls.push(request.query ?? {});
    const page = Number(request.query?.page ?? 1);
    const limit = Number(request.query?.limit ?? 10);
    return { status: 200, body: { data: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit } };
  };

  it('comes whole: the client fetches the other pages', async () => {
    const calls: Record<string, string>[] = [];
    const { apiTransport } = await import('../src/commander');
    const answer = (await apiTransport(server(calls))({ method: 'GET', path: '/project-service' })) as { data: unknown[]; total: number };
    expect(answer.data).toHaveLength(25);
    expect(answer.total).toBe(25);
    expect(calls).toEqual([{}, { page: '2', limit: '10' }, { page: '3', limit: '10' }]);
  });

  it('stays one page when the command asked for a page itself', async () => {
    const calls: Record<string, string>[] = [];
    const { apiTransport } = await import('../src/commander');
    const answer = (await apiTransport(server(calls))({ method: 'GET', path: '/project-service', query: { page: 2 } })) as { data: unknown[] };
    expect(answer.data).toHaveLength(10);
    expect(calls).toHaveLength(1);
  });
});

describe('a refused call', () => {
  const request = { method: 'POST', path: '/project-service/library/tables' };

  it('names each failing field with the reason the API gives, not the code again, and points to the schema of the part', () => {
    const body = {
      code: 'ERR_TABLE_INVALID',
      details: [
        { field: 'columns.0.id', code: 'ERR_TABLE_INVALID', params: { reason: 'Invalid input: expected string, received undefined' } },
        { field: 'columns.0.type', code: 'ERR_TABLE_INVALID', params: { reason: 'Invalid option: expected one of "text"|"uuid"' } },
        { field: 'name', code: 'ERR_TABLE_INVALID' },
      ],
    };
    const error = refusal(request, { status: 400, body });
    expect(error.message).toEndWith(
      '(400 ERR_TABLE_INVALID: columns.0.id: Invalid input: expected string, received undefined; columns.0.type: Invalid option: expected one of "text"|"uuid"; name)',
    );
    expect(error.hint).toContain('`genara model schema tables` shows its fields and allowed values.');
  });

  it('keeps a field code that differs from the answer code, and names no schema for a resource the specification lacks', () => {
    const body = { code: 'ERR_VALIDATION', details: [{ field: 'fields.0.isArray', code: 'Invalid input: expected boolean, received undefined' }] };
    expect(refusal({ method: 'POST', path: '/project-service/library/data-types' }, { status: 400, body }).message).toEndWith('ERR_VALIDATION: fields.0.isArray: Invalid input: expected boolean, received undefined)');
    expect(refusal({ method: 'POST', path: '/project-service/library/access-control/entries' }, { status: 400, body }).hint).not.toContain('genara model schema');
  });

  it('names the field code and the allowed characters the API gives as its reason (benchmark: "list|books")', () => {
    const body = { code: 'ERR_VALIDATION', details: [{ field: 'name', code: 'ERR_INVALID_CHARACTERS', params: { reason: 'allowed: letters of any script, digits, emoji and _' } }] };
    expect(refusal({ method: 'POST', path: '/project-service/library/services/app/endpoints' }, { status: 400, body }).message).toEndWith(
      '(400 ERR_VALIDATION: name: ERR_INVALID_CHARACTERS (allowed: letters of any script, digits, emoji and _))',
    );
  });
});

describe('a required option checked before the action', () => {
  it('lets commander pass it, keeps "required" in the help, and throws what explain builds when it is missing', async () => {
    const { describeOption, requireBeforeAction } = await import('../src/commander');
    const { CliError } = await import('../../core/src/errors');
    const program = new Command('genara');
    const ran: string[] = [];
    const list = program.command('endpoints').command('list').requiredOption('--service <value>', 'id of the service').option('--other <value>', 'something else');
    list.action((options: { service: string }) => void ran.push(options.service));
    program.command('plain').requiredOption('--name <value>', 'a name').action(() => undefined);
    requireBeforeAction(program, '--service', async (command) => new CliError('missing_value', `missing in ${command.name()}`, 'the services: app'));
    const service = list.options.find((option) => option.long === '--service')!;
    expect(service.mandatory).toBe(false);
    expect(describeOption(service)).toBe('required: id or name of the service');
    expect(describeOption(list.options.find((option) => option.long === '--other')!)).toBe('something else');
    await expect(program.parseAsync(['endpoints', 'list'], { from: 'user' })).rejects.toMatchObject({ message: 'missing in list', hint: 'the services: app' });
    await program.parseAsync(['endpoints', 'list', '--service', 'app'], { from: 'user' });
    expect(ran).toEqual(['app']);
  });
});

describe('an option alias', () => {
  it('spells --service as --service-id for a command that has only --service-id, in either form, and says so in its help', async () => {
    const { acceptOptionAlias, renameOptionWord } = await import('../src/commander');
    const program = new Command('genara');
    const seen: unknown[] = [];
    const link = program.command('link').argument('<id>').requiredOption('--service-id <value>', 'id of the service').option('--access <value>', 'level');
    link.action((_id: string, options: unknown) => void seen.push(options));
    program.command('list').requiredOption('--service <value>', 'id of the service').action(() => undefined);
    acceptOptionAlias(program, '--service', '--service-id');
    expect(link.options.find((option) => option.long === '--service-id')!.description).toBe('id of the service; also --service');
    await program.parseAsync(['link', 'db', '--service', 'app'], { from: 'user' });
    await program.parseAsync(['link', 'db', '--service=app', '--access', 'read'], { from: 'user' });
    expect(seen).toEqual([{ serviceId: 'app' }, { serviceId: 'app', access: 'read' }]);
    expect(renameOptionWord(program, ['link', 'db', '--access', '--service', '--', '--service'], '--service', '--service-id')).toEqual(['link', 'db', '--access', '--service', '--', '--service']);
    expect(renameOptionWord(program, ['list', '--service', 'app'], '--service', '--service-id')).toEqual(['list', '--service', 'app']);
  });
});

describe('an option word where a value belongs', () => {
  it('is refused instead of taken as the value (benchmark: save-canvas --version --elements …)', async () => {
    const { findOptionWithoutValue, refuseOptionAsValue } = await import('../src/commander');
    const program = new Command('genara');
    const seen: unknown[] = [];
    program
      .command('save')
      .argument('<id>')
      .option('--version <number>', 'version')
      .option('--elements <json>', 'boxes')
      .option('--tag [name]', 'optional value')
      .option('--force', 'no value')
      .action((_id: string, options: unknown) => void seen.push(options));
    refuseOptionAsValue(program);
    await expect(program.parseAsync(['save', 'w', '--version', '--elements', '{}'], { from: 'user' })).rejects.toMatchObject({
      code: 'missing_value',
      message: 'option --version needs a value, and --elements is the next option',
      hint: 'Give it one: --version <value>, or leave --version out.',
    });
    await program.parseAsync(['save', 'w', '--version', '3', '--elements', '{}', '--tag', '--force'], { from: 'user' });
    expect(seen).toEqual([{ version: '3', elements: '{}', tag: true, force: true }]);
    expect(findOptionWithoutValue(program, ['save', 'w', '--version=--elements', '--elements', '--x'])).toBeNull();
    expect(findOptionWithoutValue(program, ['save', 'w', '--', '--version', '--elements'])).toBeNull();
    expect(findOptionWithoutValue(program, ['save', 'w', '--version'])).toBeNull();
  });
});
