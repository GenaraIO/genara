import { applyModuleRegistration, type PluginContext } from '@genara-io/plugin-sdk';
import { inUnit, optionsFor, referenceOf, unitsOf } from './units.js';

const controller = (service: string, readiness: boolean): string => `import { Controller, Get } from '@nestjs/common';

@Controller()
export class HealthController {
  @Get('health')
  live(): { status: 'ok'; service: string } {
    return { status: 'ok', service: ${JSON.stringify(service)} };
  }
${
  readiness
    ? `
  @Get('ready')
  ready(): { status: 'ready' } {
    return { status: 'ready' };
  }
`
    : ''
}}
`;

const MODULE = `import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';

@Module({
  controllers: [HealthController],
})
export class HealthModule {}
`;

/** Liveness and readiness routes in every app, registered in its app module; the option health off writes none. */
export async function writeHealth(ctx: PluginContext): Promise<void> {
  const own = referenceOf(ctx, 'genara/nestjs');
  for (const unit of unitsOf(ctx)) {
    const options = optionsFor(ctx, own, unit);
    if (options.health === false) continue;
    await ctx.workspace.write(inUnit(unit, 'src/health/health.controller.ts'), controller(unit.name, options.readiness !== false));
    await ctx.workspace.write(inUnit(unit, 'src/health/health.module.ts'), MODULE);

    // app.module.ts is rewritten fresh every run, so this weave must run every time.
    const modulePath = inUnit(unit, 'src/app.module.ts');
    const source = await ctx.workspace.read(modulePath);
    if (source === null) throw new Error(`io.genara.nestjs left no ${modulePath} to register into`);

    const result = applyModuleRegistration({ path: modulePath, source }, 'imports', [
      { symbol: 'HealthModule', from: './health/health.module' },
    ]);
    for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
    if (result.source !== source) await ctx.workspace.write(modulePath, result.source);
  }
}
