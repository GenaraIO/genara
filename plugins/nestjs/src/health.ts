import { applyModuleRegistration, type AppUnit, inUnit, optionsFor, type PluginContext, referenceOf } from '@genara-io/plugin-sdk';

const controller = (service: string, readiness: boolean, isAccessChecked: boolean): string => `import { Controller, Get } from '@nestjs/common';
${isAccessChecked ? "import { Public } from '@nestjs/authentication';\n" : ''}
${isAccessChecked ? '@Public()\n' : ''}@Controller()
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

/**
 * Liveness and readiness routes in every app, registered in its app module; the option health off writes none.
 * They stay open in the apps of `checked`, whose other routes ask for a token: an orchestrator has none.
 */
export async function writeHealth(ctx: PluginContext, units: AppUnit[], checked: Set<AppUnit>): Promise<void> {
  const own = referenceOf(ctx, 'genara/nestjs');
  for (const unit of units) {
    const options = optionsFor(ctx, own, unit);
    if (options.health === false) continue;
    await ctx.workspace.write(inUnit(unit, 'src/health/health.controller.ts'), controller(unit.name, options.readiness !== false, checked.has(unit)));
    await ctx.workspace.write(inUnit(unit, 'src/health/health.module.ts'), MODULE);

    // app.module.ts is rewritten fresh every run, so this weave must run every time.
    const modulePath = inUnit(unit, 'src/app.module.ts');
    const source = await ctx.workspace.read(modulePath);
    if (source === null) throw new Error(`genara/nestjs left no ${modulePath} to register into`);

    const result = applyModuleRegistration({ path: modulePath, source }, 'imports', [
      { symbol: 'HealthModule', from: './health/health.module' },
    ]);
    for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
    if (result.source !== source) await ctx.workspace.write(modulePath, result.source);
  }
}
