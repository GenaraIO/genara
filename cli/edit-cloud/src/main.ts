import { requireCredentials } from '../../../packages/core/src/config';
import { runExtension, type Extension, type ExtensionCommand } from '../../../packages/cli-kit/src/extension';
import { callPlatformProjectApi } from '../../../packages/cli-kit/src/platform';
import { runResourceCommand } from '../../../packages/cli-kit/src/resource-command';
import { buildResourceSpec, findResource, formatResourceOverview, RESOURCES, VERBS } from '../../../packages/cli-kit/src/resources';

// `genara cloud <noun> <verb>` on the projects of the platform, with the login of `genara login`.

const PREFIX = 'cloud';

const commands: ExtensionCommand[] = RESOURCES.flatMap((resource) =>
  VERBS.map((verb) => ({
    spec: buildResourceSpec(resource, verb, PREFIX),
    run: async (flags) => {
      const credentials = requireCredentials();
      await runResourceCommand(resource, verb, flags, { call: (request) => callPlatformProjectApi(credentials, request) });
    },
  })),
);

export const extension: Extension = {
  package: '@genara-io/cli-edit-cloud',
  summary: 'edit platform projects: genara cloud <noun> <verb> (needs genara login)',
  commands,
  helpTopic: (topic) => {
    const [word, noun] = topic.split(' ');
    if (word !== PREFIX) return undefined;
    if (noun === undefined)
      return ['genara cloud: edit the projects on the platform', '', 'Nouns:', ...RESOURCES.map((resource) => `  cloud ${resource.noun}`.padEnd(28) + resource.summary), '', 'Run `genara cloud <noun> --help` for its commands.'].join('\n');
    const resource = findResource(noun);
    return resource ? formatResourceOverview(resource, PREFIX) : undefined;
  },
};

if (import.meta.main) await runExtension(extension, process.argv.slice(2));
