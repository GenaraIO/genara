import { applyModuleRegistration, type PluginContext } from '@genara-io/plugin-sdk';
import { inUnit, type Unit } from './units';

// The runtime class is one for every client of the app, so one filter serves several databases.
const ERROR_FILTER = `import { type ArgumentsHost, Catch, ConflictException, type HttpException, Logger, Module, NotFoundException } from '@nestjs/common';
import { APP_FILTER, BaseExceptionFilter } from '@nestjs/core';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';

// What a refused query means to the caller. An exception the service throws itself comes first; any other error stays a 500.
const ANSWERS: Record<string, (message: string) => HttpException | undefined> = {
  P2002: () => new ConflictException('A value that must be unique is already taken'),
  P2003: () => new ConflictException('A row refers to another one that is missing or still in use'),
  P2025: () => new NotFoundException(),
  // PostgreSQL refuses a text that is no uuid: no row has that id.
  P2007: (message) => (message.includes('type uuid') ? new NotFoundException() : undefined),
};

@Catch(PrismaClientKnownRequestError)
export class PrismaErrorFilter extends BaseExceptionFilter {
  private readonly log = new Logger(PrismaErrorFilter.name);

  catch(error: PrismaClientKnownRequestError, host: ArgumentsHost) {
    const answer = ANSWERS[error.code]?.(error.message);
    if (answer) {
      const request = host.switchToHttp().getRequest<{ method?: string; route?: { path?: string } }>();
      const hint = error.code === 'P2003' ? '. To delete the rows that refer to a deleted one with it, give their column on-delete=cascade in the model' : '';
      // The last line of the message is the reason, the lines before it the call.
      this.log.warn(\`\${request?.method} \${request?.route?.path} answers \${answer.getStatus()}: the database refused the query, \${error.code} \${error.message.trim().split('\\n').at(-1)}\${hint}\`);
    }
    super.catch(answer ?? error, host);
  }
}

@Module({ providers: [{ provide: APP_FILTER, useClass: PrismaErrorFilter }] })
export class PrismaErrorModule {}
`;

/** A NestJS app answers a query that breaks a rule of the model, such as a unique column, with 409 or 404 instead of 500. */
export async function applyErrorFilter(ctx: PluginContext, unit: Unit): Promise<void> {
  await ctx.workspace.write(inUnit(unit, 'src/prisma-error.filter.ts'), ERROR_FILTER);
  const path = inUnit(unit, 'src/app.module.ts');
  const source = await ctx.workspace.read(path);
  if (source === null) return;
  const result = applyModuleRegistration({ path, source }, 'imports', [{ symbol: 'PrismaErrorModule', from: './prisma-error.filter' }]);
  if (result.source !== source) await ctx.workspace.write(path, result.source);
}
