import { definePlugin, rendersService } from '@genara-io/plugin-sdk';
import { mergePythonRequirements } from '@genara-io/plugin-sdk/declaration';
import {
  AUTH_PY,
  CLAUDE_MD,
  GITIGNORE,
  renderEnvExample,
  renderInit,
  renderMain,
  renderReadme,
  OTEL_REQUIREMENT,
  REQUIREMENT,
} from './files';
import { collectSettings, renderConfig, SETTINGS_REQUIREMENT } from './config';
import { renderRoutes } from './routes';
import { renderSchemas } from './schemas';
import { readSpec } from './spec';

export default definePlugin({
  async apply(ctx) {
    const spec = readSpec(ctx);
    const serviceId = ctx.serviceId!;
    const service = spec.services[serviceId];
    if (!service) throw new Error(`unknown service id ${serviceId}`);
    // Both would write README.md, .gitignore and .env-example into the same directory.
    for (const other of ['genara/nestjs', 'genara/nestjs-service']) {
      if (rendersService(ctx, other)) {
        throw new Error(
          `service "${service.name}" is rendered by io.${other.replace('/', '.')} too; scope one of the two to the service it owns`,
        );
      }
    }

    // The same directory io.genara.pydantic writes requirements.txt into.
    const root = `services/${service.name}`;
    const manifests = ctx.plugins.all().map((info) => info.manifest);

    const settings = collectSettings(spec, serviceId);
    const requirements = `${root}/requirements.txt`;
    const additions = settings.length > 0 ? [REQUIREMENT, OTEL_REQUIREMENT, SETTINGS_REQUIREMENT] : [REQUIREMENT, OTEL_REQUIREMENT];
    await ctx.workspace.write(requirements, mergePythonRequirements(await ctx.workspace.read(requirements), additions));

    await ctx.workspace.write(`${root}/app/__init__.py`, renderInit(service.name));
    if (settings.length > 0) await ctx.workspace.write(`${root}/app/config.py`, renderConfig(settings));
    await ctx.workspace.write(`${root}/app/main.py`, renderMain(service.name, service.description, settings.length > 0));
    await ctx.workspace.write(`${root}/app/routes.py`, renderRoutes(spec, serviceId));
    await ctx.workspace.write(`${root}/app/schemas.py`, renderSchemas(spec, serviceId, manifests));
    await ctx.workspace.write(`${root}/app/auth.py`, AUTH_PY);
    await ctx.workspace.write(`${root}/.env-example`, renderEnvExample(spec, serviceId));
    await ctx.workspace.write(`${root}/.gitignore`, GITIGNORE);
    await ctx.workspace.write(`${root}/README.md`, renderReadme(spec, serviceId));
    await ctx.workspace.write(`${root}/CLAUDE.md`, CLAUDE_MD);
  },
});
