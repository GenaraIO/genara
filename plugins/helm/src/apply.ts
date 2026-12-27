import { buildAppGraph, ciFileOf, definePlugin, mergeDatabaseFiles, type PluginContext } from '@genara-io/plugin-sdk';
import { chartModelOf, listPostgresFiles, type ChartModel } from './capabilities.js';
import {
  CHART_YAML,
  HELPERS_TPL,
  HTTPROUTES_YAML,
  IDENTITY_YAML,
  MIGRATION_JOBS_YAML,
  NAMESPACE_YAML,
  POSTGRES_YAML,
  VALUES_YAML,
  WORKLOADS_YAML,
} from './chart.js';
import { GUARANTEES_MD, STATEFUL_MD } from './docs.js';

const GITLAB_CI = 'genara/gitlab-ci-yml';
const OPENBAO_SECRETS = 'genara/openbao';
export const CHART_ROOT = 'deployment-config/app';

const deployJob = (name: string): string => `
# --- appended by genara/helm ---
# The pipeline does not run helm. It commits the digest it just built into an overlay values file
# and the GitOps controller rolls the change out — so the diff in git IS the rollout, and a deploy
# nobody can point at a commit for cannot happen.
#
# ${CHART_ROOT}/image-digests.yaml is written by THIS job and deliberately NOT shipped by the
# generator. A file both CI and the generator write is a conflict on every regeneration; leaving
# it out of the generated set makes CI its only owner. The job creates it on the first run; until
# then the chart falls back to image.tag and the ArgoCD application ignores the missing file.
"$[[ inputs.unit ]]:deploy:digest":
  stage: deploy
  needs: ["$[[ inputs.unit ]]:manifest", "$[[ inputs.unit ]]:scan"]
  image: alpine/git:2.49.1
  variables:
    GIT_STRATEGY: none
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
  script:
    - test -n "$IMAGE_DIGEST" || { echo "IMAGE_DIGEST missing — the manifest stage sets it"; exit 1; }
    - test -n "$DIGEST_PUSH_TOKEN" || { echo "DIGEST_PUSH_TOKEN missing (a masked, protected CI variable with a project access token that has write_repository)"; exit 1; }
    - git clone --depth 1 --branch "$CI_DEFAULT_BRANCH" "https://oauth2:$DIGEST_PUSH_TOKEN@$CI_SERVER_HOST/$CI_PROJECT_PATH.git" repo
    - cd repo/${CHART_ROOT}
    - git config user.name "gitlab-ci"
    - git config user.email "ci@$CI_SERVER_HOST"
    - |
      for attempt in 1 2 3 4 5; do
        git fetch origin "$CI_DEFAULT_BRANCH" && git reset --hard FETCH_HEAD
        [ -f image-digests.yaml ] || printf '# CI-owned: the deploy job of each service writes its line; the chart reads it as a second values file.\\ndigests:\\n' > image-digests.yaml
        if grep -qE "^  ${name}:" image-digests.yaml; then
          sed -i "s|^  ${name}:.*|  ${name}: \\"$IMAGE_DIGEST\\"|" image-digests.yaml
        else
          printf '  %s: "%s"\\n' "${name}" "$IMAGE_DIGEST" >> image-digests.yaml
        fi
        if git diff --quiet && git ls-files --error-unmatch image-digests.yaml >/dev/null 2>&1; then echo "digest unchanged — nothing to roll out"; exit 0; fi
        git add image-digests.yaml
        git commit -m "deploy(${name}): $IMAGE_DIGEST"
        git push origin "HEAD:$CI_DEFAULT_BRANCH" && exit 0
        sleep "$attempt"
      done
      echo "push did not go through after 5 attempts"; exit 1
`;

async function writeChart(ctx: PluginContext, chart: ChartModel): Promise<void> {
  await ctx.workspace.write(`${CHART_ROOT}/values.yaml`, VALUES_YAML(chart));
  await ctx.workspace.write(`${CHART_ROOT}/STATEFUL.md`, STATEFUL_MD(chart));

  const files: Record<string, string> = {
    'Chart.yaml': CHART_YAML(chart),
    'templates/_helpers.tpl': HELPERS_TPL,
    'templates/namespace.yaml': NAMESPACE_YAML,
    'templates/workloads.yaml': WORKLOADS_YAML,
    'templates/identity.yaml': IDENTITY_YAML,
    'templates/httproutes.yaml': HTTPROUTES_YAML,
    'templates/postgres.yaml': POSTGRES_YAML,
    'templates/migration-jobs.yaml': MIGRATION_JOBS_YAML,
    'GUARANTEES.md': GUARANTEES_MD(chart),
  };

  for (const [path, content] of Object.entries(files)) {
    await ctx.workspace.write(`${CHART_ROOT}/${path}`, content);
  }
}

export default definePlugin({
  async apply(ctx) {
    // A group of genara/postgresql is one database of the cluster: one Database, one migrator, one URL.
    const graph = mergeDatabaseFiles(buildAppGraph(ctx), listPostgresFiles(ctx));

    if (graph.workloads.length === 0) {
      ctx.log('info', 'no services in the specification — nothing to deploy');
      return;
    }

    // The chart runs PostgreSQL through CloudNativePG and has no MongoDB yet: refused, not a chart whose services lack their database.
    const documentDatabases = graph.databases.filter((database) => database.engine === 'mongodb').map((database) => database.name);
    if (documentDatabases.length > 0) {
      throw new Error(
        `the helm chart cannot deploy MongoDB databases yet (${documentDatabases.join(', ')}). ` +
          'Remove genara/helm from the stack and use genara/docker-compose, or keep these databases out of this export.',
      );
    }

    // Errors are refused, warnings are reported. An edge to a service that does not exist would
    // render a policy nobody can satisfy and a URL to nowhere; that is not a warning.
    const errors = graph.findings.filter((finding) => finding.severity === 'error');
    if (errors.length > 0) {
      throw new Error(errors.map((finding) => `${finding.code}: ${finding.message}`).join('; '));
    }
    for (const finding of graph.findings) {
      ctx.log('warn', `${finding.code}: ${finding.message}`);
    }
    // What the merge of a group did to the rights of its services: a person has to see it.
    for (const warning of graph.warnings) ctx.log('warn', warning);


    // The chart names the keys; the delivery plugin writes templates/secrets.yaml and values-secrets.yaml.
    if (!ctx.plugins.has(OPENBAO_SECRETS)) {
      for (const workload of graph.workloads) {
        if (workload.secrets.length === 0) continue;
        ctx.log('warn', `${workload.name}: declares ${workload.secrets.join(', ')} but no delivery plugin is in the stack — the container starts without them`);
      }
    }

    const chart = chartModelOf(ctx, graph);
    if (!chart.platform.imageRegistry) ctx.log('warn', 'option imageRegistry is not set: the chart names its images without a registry');
    if (!chart.platform.gatewayName && graph.workloads.some((workload) => workload.exposed)) {
      ctx.log('warn', 'option gatewayName is not set: the chart renders no route, so nothing outside the cluster reaches the project');
    }
    await writeChart(ctx, chart);

    if (!ctx.plugins.has(GITLAB_CI)) return;
    // Not gated: genara/gitlab-ci-yml writes the pipeline of every app unconditionally, BY
    // DESIGN, exactly so readers like this one always see it fresh this same run.
    for (const workload of graph.workloads) {
      const path = ciFileOf(workload);
      const pipeline = await ctx.workspace.read(path);
      if (pipeline === null || pipeline.includes(':deploy:digest":')) continue;
      await ctx.workspace.write(path, pipeline + deployJob(workload.name));
    }
  },
});
