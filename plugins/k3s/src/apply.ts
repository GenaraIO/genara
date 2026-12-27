import { definePlugin } from '@genara-io/plugin-sdk';
import * as cluster from './cluster.js';

export { TOFU_ROOT } from './cluster.js';

export default definePlugin({
  async apply(ctx) {
    const slug = ctx.specData.slug;
    if (!slug) throw new Error('the specification has no slug — nothing stable to name the cluster after');

    const files: Record<string, string> = {
      'versions.tf': cluster.VERSIONS_TF,
      'variables.tf': cluster.VARIABLES_TF(slug),
      'nodes.tf': cluster.NODES_TF,
      'main.tf': cluster.MAIN_TF,
      'outputs.tf': cluster.OUTPUTS_TF,
    };
    for (const [path, content] of Object.entries(files)) {
      await ctx.workspace.write(`${cluster.TOFU_ROOT}/${path}`, content);
    }

    ctx.log('info', `the tofu root takes server_ip and ssh_private_key_path as variables; the cluster is named ${slug}`);
  },
});
