import { buildAppUnits, ciFileOf, definePlugin, findServiceRuntime, type RuntimeProfile } from '@genara-io/plugin-sdk';

const GITLAB_CI = 'genara/gitlab-ci-yml';
const PRISMA = 'genara/prisma';

type Container = RuntimeProfile['container'];
type Copy = Container['copy'][number];

// Prisma 7 loads prisma.config.ts and the schema at runtime, so both must be in the image.
const PRISMA_COPIES: Copy[] = [
  { source: 'prisma', target: './prisma' },
  { source: 'prisma.config.ts', target: './' },
];

// An ENV value with whitespace or quotes, which Docker needs quoted.
const NEEDS_QUOTES = /[\s"']/;

const formatEnv = (env: Record<string, string>): string =>
  Object.entries(env)
    .map(([key, value]) => `${key}=${NEEDS_QUOTES.test(value) ? JSON.stringify(value) : value}`)
    .join(' ');

const formatExec = (command: string[]): string => `[${command.map((part) => JSON.stringify(part)).join(', ')}]`;

/** One COPY line per stage and target, sources in the order they were first named. */
function formatCopies(copies: Copy[]): string[] {
  const groups = new Map<string, { from?: string; target: string; sources: string[] }>();
  for (const copy of copies) {
    const key = `${copy.from ?? ''}\u0000${copy.target}`;
    const group = groups.get(key) ?? { from: copy.from, target: copy.target, sources: [] };
    group.sources.push(copy.source);
    groups.set(key, group);
  }
  return [...groups.values()].map(
    (group) => `COPY ${group.from ? `--from=${group.from} ` : ''}${group.sources.join(' ')} ${group.target}`,
  );
}

function renderDockerfile(container: Container, extraCopies: Copy[]): string {
  const lines = ['# syntax=docker/dockerfile:1'];
  if (container.builder) {
    lines.push(`FROM ${container.builder.image} AS build`, 'WORKDIR /build');
    // Each source keeps its own path: one `COPY pom.xml src ./` would flatten src/ into the workdir.
    for (const source of container.builder.copy) lines.push(`COPY ${source} ./${source}`);
    lines.push(...container.builder.run.map((command) => `RUN ${command}`), '');
  } else {
    lines.push('# COPY-only runtime image; the build happens in CI, distroless has no shell for RUN.');
  }
  lines.push(`FROM ${container.image}`);
  if (container.env && Object.keys(container.env).length > 0) lines.push(`ENV ${formatEnv(container.env)}`);
  lines.push('WORKDIR /app', ...formatCopies([...container.copy, ...extraCopies]), 'USER 65532');
  lines.push(container.entrypoint ? `ENTRYPOINT ${formatExec(container.entrypoint)}` : `CMD ${formatExec(container.cmd!)}`);
  return `${lines.join('\n')}\n`;
}

// Registry mechanics shared by every service pipeline — appended to the base file once.
const BASE_CI_TEMPLATES = `
# --- appended by genara/dockerfile ---
.image:
  stage: package
  needs: ["$[[ inputs.unit ]]:build"]
  image:
    name: ghcr.io/osscontainertools/kaniko:v1.29.0-debug@sha256:350929376b8a69afb1d8b362086c809e4ef6799fa1bcb317c2806ae1447b3845
    entrypoint: [""]
  script:
    - test -n "$SERVICE_NAME" || { echo "SERVICE_NAME missing"; exit 1; }
    - mkdir -p /kaniko/.docker
    - printf '{"auths":{"%s":{"auth":"%s"}}}' "$CI_REGISTRY" "$(printf '%s:%s' "$CI_REGISTRY_USER" "$CI_REGISTRY_PASSWORD" | base64 | tr -d '\\n')" > /kaniko/.docker/config.json
    - >-
      /kaniko/executor
      --context "$CI_PROJECT_DIR/$SERVICE_PATH"
      --dockerfile "$CI_PROJECT_DIR/$SERVICE_PATH/Dockerfile"
      --custom-platform "linux/$ARCHTAG"
      --destination "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA-$ARCHTAG"

.manifest:
  stage: manifest
  needs: ["$[[ inputs.unit ]]:image:amd64", "$[[ inputs.unit ]]:image:arm64"]
  image:
    name: gcr.io/go-containerregistry/crane/debug:v0.21.9
    entrypoint: [""]
  script:
    - echo "$CI_REGISTRY_PASSWORD" | crane auth login "$CI_REGISTRY" -u "$CI_REGISTRY_USER" --password-stdin
    - crane index append -t "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA" -m "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA-amd64" -m "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA-arm64"
    - crane tag "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA" latest
    - echo "IMAGE_DIGEST=$(crane digest "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA")" > deploy.env
  artifacts:
    reports:
      dotenv: deploy.env

.scan:
  stage: scan
  needs: ["$[[ inputs.unit ]]:manifest"]
  image:
    name: aquasec/trivy:0.73.0
    entrypoint: [""]
  variables:
    GIT_STRATEGY: none
  script:
    - trivy registry login --username "$CI_REGISTRY_USER" --password "$CI_REGISTRY_PASSWORD" "$CI_REGISTRY"
    - trivy image --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed "$CI_REGISTRY_IMAGE/$SERVICE_NAME:$CI_COMMIT_SHORT_SHA"
`;

const formatScript = (commands: string[]): string => commands.map((command) => `    - ${command}`).join('\n');

// Without a CI build step the Dockerfile builds itself, so the image jobs wait on the tests.
const buildJob = (runtime: RuntimeProfile): string =>
  runtime.build
    ? `"$[[ inputs.unit ]]:build":
  stage: build
  needs: ["$[[ inputs.unit ]]:test"]
  image: ${runtime.toolchain.image}
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - !reference [.${runtime.toolchain.name}-install, script]
${formatScript(runtime.build.run)}
  artifacts:
    expire_in: 2h
    paths:
${runtime.build.artifacts.map((path) => `      - "$SERVICE_PATH/${path}"`).join('\n')}

`
    : '';

const imageJob = (arch: string, waitOnTests: boolean): string => `"$[[ inputs.unit ]]:image:${arch}":
  extends: .image
${waitOnTests ? '  needs: ["$[[ inputs.unit ]]:test"]\n' : ''}  tags: [${arch}]
  variables:
    ARCHTAG: ${arch}
`;

// Appended to the per-service pipeline gitlab-ci wrote. Top-level YAML keys append
// safely as text; a structural YAML merge is not needed for whole-job blocks.
const renderServiceJobs = (runtime: RuntimeProfile): string => `
# --- appended by genara/dockerfile ---
${buildJob(runtime)}${imageJob('amd64', !runtime.build)}
${imageJob('arm64', !runtime.build)}
"$[[ inputs.unit ]]:manifest":
  extends: .manifest

"$[[ inputs.unit ]]:scan":
  extends: .scan
`;

export default definePlugin({
  async apply(ctx) {
    const own = ((ctx.specData.plugins ?? []) as { id: string; serviceIds?: string[] }[]).find((entry) => entry.id === 'genara/dockerfile' || entry.id === ctx.plugins.get('genara/dockerfile')?.artifactId);
    for (const app of buildAppUnits(ctx)) {
      if (own?.serviceIds?.length && !app.serviceIds.some((id) => own.serviceIds!.includes(id))) continue;
      // The runtime of an app is the one of its first service: the services of a group share one framework plugin.
      const found = findServiceRuntime(ctx, app.serviceIds[0]);
      if (!found) {
        ctx.log('warn', `app "${app.name}" has no framework plugin with a runtime profile; no Dockerfile written`);
        continue;
      }
      const { runtime } = found;
      const at = (path: string): string => `${app.dir}/${path}`;
      // genara/prisma ran before and writes these files only for a service that reaches a database; a group's app copies none.
      const hasPrisma = ctx.plugins.has(PRISMA) && !app.grouped && (await ctx.workspace.exists(at('prisma.config.ts')));
      const extraCopies = hasPrisma ? PRISMA_COPIES : [];
      await ctx.workspace.write(at('Dockerfile'), renderDockerfile(runtime.container, extraCopies));
      await ctx.workspace.write(at('.dockerignore'), `${runtime.container.ignore.join('\n')}\n`);

      if (!ctx.plugins.has(GITLAB_CI)) continue;

      const basePath = 'services/.gitlab-ci-service-base.yml';
      const base = await ctx.workspace.read(basePath);
      // Runs once per app; the shared templates go in exactly once.
      if (base !== null && !base.includes('.image:')) {
        await ctx.workspace.write(basePath, base + BASE_CI_TEMPLATES);
      }

      const ciPath = ciFileOf(app);
      const ci = await ctx.workspace.read(ciPath);
      if (ci !== null && !ci.includes(':image:amd64":')) {
        await ctx.workspace.write(ciPath, ci + renderServiceJobs(runtime));
      }
    }
  },
});
