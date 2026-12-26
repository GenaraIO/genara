import { definePlugin, rendersService } from '@genara-io/plugin-sdk';
import { buildTypeName } from './java';
import {
  buildPackageName,
  buildServiceFolder,
  collectServiceTypes,
  collectVariables,
  GITIGNORE,
  renderApplication,
  renderApplicationYaml,
  renderController,
  renderEnvExample,
  renderPom,
  renderRecord,
  type Spec,
} from './render';

const OTHER_FRAMEWORKS = ['genara/nestjs', 'genara/nestjs-service', 'genara/fastapi'];

export default definePlugin({
  async apply(ctx) {
    const spec = ctx.specData as unknown as Spec;
    const serviceId = ctx.serviceId!;
    const service = spec.services[serviceId];
    if (!service) throw new Error(`unknown service id ${serviceId}`);
    // Two frameworks would write README.md, .gitignore and .env-example into the same directory.
    const other = OTHER_FRAMEWORKS.find((id) => rendersService(ctx, id));
    if (other !== undefined) throw new Error(`service "${service.name}" is rendered by ${other} too; scope one of the two to the service it owns`);

    const root = buildServiceFolder(service.name);
    const packageName = buildPackageName(service.name);
    const sources = `${root}/src/main/java/${packageName.replaceAll('.', '/')}`;
    const prefix = buildTypeName(service.name);
    const types = collectServiceTypes(spec, serviceId);

    await ctx.workspace.write(`${root}/pom.xml`, renderPom(service.name, service.description));
    await ctx.workspace.write(`${sources}/${prefix}Application.java`, renderApplication(packageName, `${prefix}Application`, service.description));
    await ctx.workspace.write(`${sources}/web/${prefix}Controller.java`, renderController(spec, serviceId, packageName, `${prefix}Controller`, types.length > 0));
    for (const dataTypeId of types) {
      await ctx.workspace.write(`${sources}/model/${buildTypeName(spec.dataTypes[dataTypeId]!.name)}.java`, renderRecord(spec, dataTypeId, packageName));
    }
    await ctx.workspace.write(`${root}/src/main/resources/application.yml`, renderApplicationYaml(service.name));
    const variables = collectVariables(spec, serviceId);
    if (variables.length > 0) await ctx.workspace.write(`${root}/.env-example`, renderEnvExample(variables));
    await ctx.workspace.write(`${root}/.gitignore`, GITIGNORE);
  },
});
