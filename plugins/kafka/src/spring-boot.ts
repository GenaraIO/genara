import { inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import type { Framework } from './app.js';
import { KAFKA_DEPENDENCY, KAFKA_PROTOCOLS, KAFKA_SETTINGS, kafkaConfigurationJava, kafkaPublisherJava } from './spring-boot-files.js';

const TEST_STARTER = '    <dependency>\n      <groupId>org.springframework.boot</groupId>\n      <artifactId>spring-boot-starter-test</artifactId>\n';
const JACKSON = '  jackson:\n';

/** Puts a text before another one, which has to be there: genara/spring-boot writes the file new on every run. */
async function insertBefore(ctx: PluginContext, path: string, anchor: string, text: string): Promise<void> {
  const source = await ctx.workspace.read(path);
  if (!source?.includes(anchor)) throw new Error(`${path} has no line "${anchor.trim()}"`);
  await ctx.workspace.write(path, source.replace(anchor, () => `${text}${anchor}`));
}

export const springBoot: Framework = {
  isApp: async (ctx, { unit }) => (await ctx.workspace.read(inUnit(unit, 'pom.xml')))?.includes('<artifactId>spring-boot-starter-parent</artifactId>') === true,

  async write(ctx, { unit, events }) {
    const main = (await ctx.workspace.list(inUnit(unit, 'src/main/java'))).sort().find((path) => path.endsWith('Application.java'));
    if (main === undefined) throw new Error(`${unit.dir} has no application class`);
    const folder = main.slice(0, main.lastIndexOf('/'));
    const packageName = folder.slice(inUnit(unit, 'src/main/java/').length).replaceAll('/', '.');
    if (events.published.length > 0) await ctx.workspace.write(`${folder}/kafka/KafkaPublisher.java`, kafkaPublisherJava(packageName, events));
    if (events.consumed.length > 0) await ctx.workspace.write(`${folder}/kafka/KafkaConfiguration.java`, kafkaConfigurationJava(packageName));

    // An app without variables of its own has no such file yet.
    const example = inUnit(unit, '.env-example');
    if (!(await ctx.workspace.exists(example))) await ctx.workspace.write(example, `# The variables of ${unit.name}.\n`);
    await insertBefore(ctx, inUnit(unit, 'pom.xml'), TEST_STARTER, KAFKA_DEPENDENCY);
    const settings = inUnit(unit, 'src/main/resources/application.yml');
    await insertBefore(ctx, settings, JACKSON, KAFKA_SETTINGS);
    await ctx.workspace.write(settings, `${(await ctx.workspace.read(settings))!.trimEnd()}\n${KAFKA_PROTOCOLS}`);
  },
};
