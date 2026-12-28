import { inUnit } from '@genara-io/plugin-sdk';
import type { Framework } from './app.js';
import { buildDependencies, natsListenerJava, natsPublisherJava, natsReaderJava, natsStreamsJava } from './spring-boot-files.js';

const TEST_STARTER = '    <dependency>\n      <groupId>org.springframework.boot</groupId>\n      <artifactId>spring-boot-starter-test</artifactId>\n';

/** genara/spring-boot writes a listener per event and the calls of the publisher around these classes. */
export const springBoot: Framework = {
  isApp: async (ctx, { unit }) => (await ctx.workspace.read(inUnit(unit, 'pom.xml')))?.includes('<artifactId>spring-boot-starter-parent</artifactId>') === true,

  async write(ctx, app) {
    const { unit, events } = app;
    const main = (await ctx.workspace.list(inUnit(unit, 'src/main/java'))).sort().find((path) => path.endsWith('Application.java'));
    if (main === undefined) throw new Error(`${unit.dir} has no application class`);
    const folder = main.slice(0, main.lastIndexOf('/'));
    const packageName = folder.slice(inUnit(unit, 'src/main/java/').length).replaceAll('/', '.');
    const isReader = events.consumed.length > 0;
    await ctx.workspace.write(`${folder}/nats/NatsStreams.java`, natsStreamsJava(packageName, app));
    if (events.published.length > 0) await ctx.workspace.write(`${folder}/nats/NatsPublisher.java`, natsPublisherJava(packageName, events));
    if (isReader) {
      await ctx.workspace.write(`${folder}/nats/NatsListener.java`, natsListenerJava(packageName));
      await ctx.workspace.write(`${folder}/nats/NatsReader.java`, natsReaderJava(packageName));
    }

    // genara/spring-boot writes the file new on every run, so nothing is in it twice.
    const pom = inUnit(unit, 'pom.xml');
    const source = (await ctx.workspace.read(pom))!;
    if (!source.includes(TEST_STARTER)) throw new Error(`${pom} does not have the starter for tests`);
    await ctx.workspace.write(pom, source.replace(TEST_STARTER, () => `${buildDependencies(isReader)}${TEST_STARTER}`));
    // An app without variables of its own has no such file yet.
    const example = inUnit(unit, '.env-example');
    if (!(await ctx.workspace.exists(example))) await ctx.workspace.write(example, `# The variables of ${unit.name}.\n`);
  },
};
