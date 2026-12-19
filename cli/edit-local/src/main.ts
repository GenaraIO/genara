import { runExtension, type Extension, type ExtensionCommand } from '../../../packages/cli-kit/src/extension';
import { runResourceCommand } from '../../../packages/cli-kit/src/resource-command';
import { buildResourceSpec, findResource, formatResourceOverview, RESOURCES, VERBS } from '../../../packages/cli-kit/src/resources';
import { openLocalApi } from '../../../packages/cli-kit/src/serve-link';

// `genara <noun> <verb>` on the local projects: every call goes to `genara serve api`, which holds the database.

const commands: ExtensionCommand[] = RESOURCES.flatMap((resource) =>
  VERBS.map((verb) => ({
    spec: buildResourceSpec(resource, verb),
    run: async (flags) => {
      const link = openLocalApi();
      try {
        await runResourceCommand(resource, verb, flags, { call: link.call });
      } finally {
        link.close();
      }
    },
  })),
);

export const extension: Extension = {
  package: '@genara-io/cli-edit-local',
  summary: 'edit local projects: services, endpoints, data types and the rest (needs the serve extension)',
  commands,
  helpTopic: (topic) => {
    const resource = findResource(topic);
    return resource ? formatResourceOverview(resource) : undefined;
  },
};

if (import.meta.main) await runExtension(extension, process.argv.slice(2));
