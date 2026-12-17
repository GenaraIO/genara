import { definePlugin } from '@genara-io/plugin-sdk';
import * as cluster from './cluster.js';

export { TOFU_ROOT } from './cluster.js';

export default definePlugin({
  async apply(ctx) {
    const slug = ctx.specData.slug;
    if (!slug) throw new Error('the specification has no slug — nothing stable to name the cluster after');

    const files: Record<string, string> = {
      'versions.tf': cluster.VERSIONS_TF,
      'variables.tf': cluster.VARIABLES_TF,
      'nodes.tf': cluster.NODES_TF,
      'main.tf': cluster.MAIN_TF,
      'outputs.tf': cluster.OUTPUTS_TF,
      'terraform.tfvars.example': cluster.TFVARS_EXAMPLE,
    };
    for (const [path, content] of Object.entries(files)) {
      await ctx.workspace.write(`${cluster.TOFU_ROOT}/${path}`, content);
    }

    // At the repository root: the steps reach beyond the tofu directory (secret storage, identity, GitOps).
    await ctx.workspace.write('GENESIS.md', cluster.CHECKLIST_MD(ctx.specData.name, slug));

    ctx.log('info', 'the tofu root is applyable; GENESIS.md carries the steps between the applies that no code can take');
  },
});
