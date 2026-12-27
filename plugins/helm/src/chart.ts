import type { ChartDatabase, ChartModel as Graph, ChartWorkload as Workload } from './capabilities.js';

/**
 * The chart text. Every apiVersion and field shape below is taken from the manifests this
 * platform actually runs (deployment-config/app-argocd/templates/*) rather than from upstream
 * docs: the installed CRD is what decides, and that tree is the measured form of it.
 *
 * The chart is DATA-DRIVEN on purpose — one workload is a `workloads[]` entry, not a new
 * template. One spec field produces
 * every artifact that follows from it, and no name is typed twice.
 */

/** CloudNativePG's PostgreSQL image: standard type (locales, pgaudit, pgvector), Debian trixie, minor pinned. */
export const buildPostgresImage = (version: string): string => `ghcr.io/cloudnative-pg/postgresql:${version}-standard-trixie`;

export const CHART_YAML = (graph: Graph): string => `apiVersion: v2
name: ${graph.slug}-apps
description: |-
  Deployment chart for ${graph.project}, generated from the project specification.

  One workload is one entry under \`workloads\` in values.yaml — ports, routes, identities,
  secret wiring and the network edges are all rendered from that list. A new service is a list
  entry, never a new template.

  Values the PLATFORM injects at sync time and that are deliberately empty here:
  \`domain\` and \`trustDomain\`. They belong to the cluster, not to the project, and a literal
  default would drift the moment the chart is deployed anywhere else.
type: application
version: 0.1.0
appVersion: "0.1.0"
`;

const yamlList = (values: readonly (string | number)[]): string =>
  values.length === 0 ? '[]' : `[${values.join(', ')}]`;

const databaseEntry = (database: ChartDatabase): string =>
  [
    `  - name: ${database.name}`,
    `    migrate: ${database.migrate}`,
    ...(database.runner === 'prisma' ? [] : [`    runner: ${database.runner}`]),
    database.services.length === 0
      ? '    services: []'
      : ['    services:', ...database.services.map((member) => `      - { name: ${member.name}, access: ${member.level} }`)].join('\n'),
  ].join('\n');

const bucketEntry = (bucket: Graph['buckets'][number]): string =>
  [
    `  - name: ${bucket.name}`,
    bucket.services.length === 0
      ? '    services: []'
      : ['    services:', ...bucket.services.map((member) => `      - { name: ${member.name}, access: ${member.level} }`)].join('\n'),
  ].join('\n');

const workloadEntry = (workload: Workload, graph: Graph): string => {
  const lines = [
    `  - name: ${workload.name}`,
    `    port: ${workload.port}`,
    `    replicas: ${workload.replicas}`,
  ];

  if (workload.databases.length > 0) {
    lines.push(
      '    # The databases its connections reach; access levels become grants (templates/migration-jobs.yaml).',
      `    databases: ${yamlList(workload.databases.map((use) => use.name))}`,
    );
  }
  if (workload.grouped) {
    lines.push('    # A workload of several services: it reads HOST, and <DATABASE>_DATABASE_URL even for one database.', '    grouped: true');
  }
  if (workload.buckets.length > 0) {
    lines.push(
      '    # The buckets its connections reach; every service with a connection into the tool reads and writes (genara/buckets).',
      `    buckets: ${yamlList(workload.buckets.map((use) => use.name))}`,
    );
  }
  if (workload.exposed) {
    lines.push(
      '    # Graph root: no service in the spec is allowed to call this one, so it is the way in',
      '    # and gets an HTTPRoute on the platform gateway.',
      '    exposed: true',
    );
  }
  if (workload.cronOnly) {
    lines.push(
      '    # Only cron jobs start its functions: no Deployment and no Service, just the identity the CronJob pods wear.',
      '    cronOnly: true',
    );
  }
  const callers = graph.edges.filter((edge) => edge.to === workload.name);
  if (callers.length > 0) {
    lines.push('    # Who may call, and on which path: the calls its connections allow, reversed.');
    lines.push('    callers:');
    for (const edge of callers) {
      lines.push(`      - { app: ${edge.from}, path: "${edge.path}" }`);
    }
  }
  const targets = [...new Set(graph.edges.filter((e) => e.from === workload.name).map((e) => e.to))].sort();
  if (targets.length > 0) {
    lines.push(`    calls: ${yamlList(targets)}`);
  }
  lines.push(`    secrets: ${yamlList(workload.secrets.map((key) => key))}`);
  return lines.join('\n');
};

/** Top-level key and its entries; an entry without a value is left out. */
const block = (key: string, entries: Record<string, string | undefined>): string =>
  [`${key}:`, ...Object.entries(entries).flatMap(([name, value]) => (value ? [`  ${name}: ${value}`] : []))].join('\n');

const quote = (value: string | undefined): string | undefined => (value ? JSON.stringify(value) : undefined);

export const VALUES_YAML = (graph: Graph): string => `# Generated from the project specification. Edit the SPEC, not this file: a hand edit here is
# reported as a conflict on the next generation rather than being overwritten, but it also has no
# upstream — the next person reading the spec will not see it.
#
# NORMALISATION RULE, inherited from the platform chart this mirrors: every fact appears exactly
# once. Ports live on the workload and nowhere else; both halves of a network edge come from the
# single \`callers\` entry; a secret's KEY is the same string as its env var and its KV property.

# ── Injected by the platform at sync time. Empty on purpose. ──────────────────────────────────
# domain:      base of every route host (<name>.<domain>)
# trustDomain: SPIFFE trust domain; MUST match the cluster's, or no SVID validates
domain: ""
trustDomain: ""

# Business namespace = the spec's own slug. It addresses state (ArgoCD sync history, KV paths,
# the SPIFFE DNS names that become database users), so it comes from the one stable spec key.
namespace: ${graph.namespace}

${block('image', { registry: quote(graph.platform.imageRegistry), tag: 'latest', pullPolicy: 'Always' })}
${graph.platform.imagePullSecret ? `
# The dockerconfigjson Secret in this namespace every workload pulls its image with.
imagePullSecret: ${JSON.stringify(graph.platform.imagePullSecret)}
` : ''}
# The platform gateway the routes attach to; without a name no route is rendered.
${block('gateway', { name: quote(graph.platform.gatewayName), namespace: quote(graph.platform.gatewayNamespace), tls: 'true' })}
${graph.platform.otlpEndpoint ? `
# Environment every workload receives. With an OTLP endpoint in it the namespace carries
# genara.io/otlp-client, which the platform collector admits.
globalEnv:
  OTEL_EXPORTER_OTLP_ENDPOINT: ${JSON.stringify(graph.platform.otlpEndpoint)}
` : ''}
# How each workload's secrets reach its container: { <name>: { mode: env | file } }. Written by the
# delivery plugin (genara/openbao) into values-secrets.yaml, not here. Empty means a
# workload that declares secrets gets none — reported at generation time, not discovered in the pod.
secretDelivery: {}

# Plaintext variables per workload: { <name>: { KEY: value } }, the service's own value else the
# project default. A map by workload name and not a field of workloads[]: a values file per
# environment REPLACES a list wholesale but MERGES a map, so only this shape lets one environment
# change a single key (measured with Helm 4.3.0).
workloadEnv:${graph.workloads.every((workload) => Object.keys(workload.env).length === 0) ? ' {}' : ''}
${graph.workloads
  .filter((workload) => Object.keys(workload.env).length > 0)
  .map((workload) => `  ${workload.name}:\n${Object.entries(workload.env).map(([key, value]) => `    ${key}: ${JSON.stringify(value)}`).join('\n')}`)
  .join('\n')}

# The front door, when genara/envoy is in the stack (values-edge.yaml): one HTTPRoute for
# the project host then lands on edge.frontDoor, and the per-workload routes are not rendered.
edge: {}

# Secret files per workload, written by a secrets plugin (genara/openbao) into its
# values file: <workload>: [{ key, fileName, path }]. Each is mounted from the Secret
# <workload>-secret-files and its env var \`key\` holds the path.
secretFiles: {}

postgres:
  # Stateful. Read templates/postgres.yaml before changing anything here.
  storage: 10Gi
  instances: 1
  # PostgreSQL ${graph.postgres.version}: option version of genara/postgresql, the same the CI check and the migrate image use.
  # A new major here is an offline major upgrade of the running cluster: read CloudNativePG's "PostgreSQL Upgrades" first.
  imageName: ${buildPostgresImage(graph.postgres.version)}
  # cnpg: CloudNativePG's own CA. openbao: cert-manager issues the server and replication certificates
  # from the ClusterIssuer openbao-cnpg, and the cluster trusts the client CA in the secret pki-root-trust.
  certificates: ${graph.postgres.certificates}
  # Daily base backup plus WAL archive into the platform's object store (objectStore below).
  # schedule has SIX fields, seconds first: five fields read as "every minute" to CloudNativePG.
  backup:
    enabled: ${graph.postgres.backup}
    schedule: "0 0 ${graph.postgres.backupHour} * * *"
    retention: ${graph.postgres.retentionDays}d

workloads:
${graph.workloads.map((workload) => workloadEntry(workload, graph)).join('\n')}

# One entry per database: a group of genara/postgresql is one. A migrator role owns it and its tables;
# each service gets the grants its connections give it. migrate: genara/prisma, genara/goose,
# genara/alembic or genara/postgresql built the migrate image; runner: goose, alembic or psql for
# theirs, Prisma's image otherwise.
databases:${graph.databases.length === 0 ? ' []' : ''}
${graph.databases.map(databaseEntry).join('\n')}

# One entry per bucket of the spec (genara/buckets): each service gets read or read and write
# through the bucket policy, with its own object store user.
buckets:${graph.buckets.length === 0 ? ' []' : ''}
${graph.buckets.map(bucketEntry).join('\n')}

# The platform's Rook object store. Injected at sync time like domain; empty on purpose.
# name: CephObjectStore, namespace: where it runs, storageClass: the bucket StorageClass.
objectStore:
  name: ""
  namespace: ""
  storageClass: ""
  port: 8080
`;

export const HELPERS_TPL = `{{/*
  Two helpers, and deliberately only two: the chart is data-driven, so most "derivations" are
  just a lookup in .Values.workloads.
*/}}

{{/*
  The image of a workload. With a digest from image-digests.yaml (written by the deploy job, loaded
  as a second values file) the reference is immutable: a digest commit IS the rollout. Without one
  — before the first build — the tag is the fallback, and that is the only time it is used.
*/}}
{{- define "genara.image" -}}
{{- $root := .root -}}{{- $w := .workload -}}
{{- $digest := index ($root.Values.digests | default dict) $w.name | default "" -}}
{{- $path := ternary (printf "%s/%s" $root.Values.image.registry $w.name) $w.name (not (empty $root.Values.image.registry)) -}}
{{- if $digest -}}
{{ $path }}@{{ $digest }}
{{- else -}}
{{ $path }}:{{ $root.Values.image.tag }}
{{- end -}}
{{- end -}}

{{/* Host of an exposed workload. Fails loudly rather than rendering a route to nowhere. */}}
{{- define "genara.host" -}}
{{- $root := .root -}}{{- $w := .workload -}}
{{- if not $root.Values.domain }}{{- fail "domain is empty: the platform injects it at sync time as a Helm parameter (option domain of genara/argocd)" }}{{- end -}}
{{ $w.name }}.{{ $root.Values.domain }}
{{- end -}}

{{/*
  In-cluster URL of a call target. The port is looked up in workloads[] rather than repeated at
  the caller — one fact, one place. An edge naming a workload that does not exist is a render
  error, not a runtime surprise: the alternative is a service starting with a URL to nowhere.
*/}}
{{- define "genara.url" -}}
{{- $root := .root -}}{{- $target := .target -}}
{{- $port := 0 -}}
{{- range $root.Values.workloads }}{{- if eq .name $target }}{{- $port = .port }}{{- end }}{{- end -}}
{{- if not $port }}{{- fail (printf "calls names %q, but no workloads[] entry has that name" $target) }}{{- end -}}
https://{{ $target }}.{{ $root.Values.namespace }}.svc.cluster.local:{{ $port }}
{{- end -}}

{{/*
  The migrate image of a database (unit databases/<name>/, image <name>-database), tag
  \`migrate\`. Built by the CI jobs of genara/prisma, genara/goose, genara/alembic or genara/postgresql; the digest machinery does not cover
  this second image yet.
*/}}
{{- define "genara.migrateImage" -}}
{{- $root := .root -}}{{- $db := .database -}}
{{- if $root.Values.image.registry -}}
{{ $root.Values.image.registry }}/{{ $db.name }}-database:migrate
{{- else -}}
{{ $db.name }}-database:migrate
{{- end -}}
{{- end -}}

{{/*
  The grants the connections draw on one database, run by its migrator after the migrations. A role that lost its connection loses
  its grants.
*/}}
{{- define "genara.grants" -}}
{{- $db := . -}}
DO $grants$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT grantee FROM information_schema.role_table_grants
    WHERE table_schema = 'public' AND grantee NOT IN ('PUBLIC', '{{ $db.name }}-migrator'{{- range $db.services }}, '{{ .name }}'{{- end }})
  LOOP
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r.grantee);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r.grantee);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r.grantee);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r.grantee);
  END LOOP;
END
$grants$;
{{- range $db.services }}
{{- $privileges := ternary "SELECT, INSERT, UPDATE, DELETE" "SELECT" (eq .access "readwrite") }}
{{- $sequences := ternary "USAGE, SELECT" "SELECT" (eq .access "readwrite") }}
GRANT USAGE ON SCHEMA public TO "{{ .name }}";
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "{{ .name }}";
GRANT {{ $privileges }} ON ALL TABLES IN SCHEMA public TO "{{ .name }}";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM "{{ .name }}";
GRANT {{ $sequences }} ON ALL SEQUENCES IN SCHEMA public TO "{{ .name }}";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM "{{ .name }}";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT {{ $privileges }} ON TABLES TO "{{ .name }}";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM "{{ .name }}";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT {{ $sequences }} ON SEQUENCES TO "{{ .name }}";
{{- end }}
{{- end -}}

{{/*
  Certificate login to the project's Postgres: the SVID's CN is the role, the bundle verifies the
  server, the database is one the connections of the workload reach (templates/postgres.yaml).
*/}}
{{- define "genara.databaseUrl" -}}
{{- $root := .root -}}{{- $w := .workload -}}
postgresql://{{ $w.name }}@{{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local:5432/{{ .database }}?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem
{{- end -}}
`;

export const NAMESPACE_YAML = `# The business namespace belongs to THIS repo, not to the platform — the platform deliberately
# does not create it (CONTRACT.md: "no repo manages the other's namespaces"). What this repo owes
# in return is correct LABELLING: the cluster-wide baseline policy (default-deny + DNS egress)
# attaches to every namespace carrying genara.io/managed, and the gateway only accepts routes
# from a namespace carrying genara.io/gateway-ingress. Get a label wrong and nothing fails to
# render — the workload simply has no network.
apiVersion: v1
kind: Namespace
metadata:
  name: {{ .Values.namespace }}
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/warn: restricted
    genara.io/managed: "true"
    genara.io/gateway-ingress: "true"
    {{- if (.Values.globalEnv | default dict).OTEL_EXPORTER_OTLP_ENDPOINT }}
    # The collector's ingress policy admits spans only from namespaces with this label (CONTRACT.md §6).
    genara.io/otlp-client: "true"
    {{- end }}
`;

export const WORKLOADS_YAML = `{{- $root := . }}
{{- range .Values.workloads }}
{{- $w := . }}
# ── {{ $w.name }} ─────────────────────────────────────────────────────────────────────────────
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ $w.name }}
  namespace: {{ $root.Values.namespace }}
# Authentication on this platform is SPIFFE mTLS, not the Kubernetes token. A mounted token is
# attack surface with no counterpart, so it stays off unless a workload genuinely authenticates
# to the API server.
automountServiceAccountToken: false
{{- if not $w.cronOnly }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $w.name }}
  namespace: {{ $root.Values.namespace }}
  labels:
    app: {{ $w.name }}
  annotations:
    # Env vars do NOT refresh inside a running pod: once the secret store rotates a value, the
    # process keeps the old one until it restarts. Reloader does that restart. Set for every
    # workload with no flag — a workload referencing nothing is simply never restarted.
    reloader.stakater.com/auto: "true"
spec:
  replicas: {{ $w.replicas | default 1 }}
  selector:
    matchLabels:
      app: {{ $w.name }}
  template:
    metadata:
      labels:
        app: {{ $w.name }}
    spec:
      # The kubelet otherwise injects a {SVCNAME}_PORT=tcp://ip:port variable per service in the
      # namespace, and a service that parses its own *_PORT as an integer crashloops on it.
      # Nothing here reads the link variables; service-to-service uses the derived URLs.
      enableServiceLinks: false
      serviceAccountName: {{ $w.name }}
      {{- if $root.Values.imagePullSecret }}
      imagePullSecrets:
        - name: {{ $root.Values.imagePullSecret }}
      {{- end }}
      {{- if gt (int ($w.replicas | default 1)) 1 }}
      # Without this both replicas can land on one node, and the node failure replicas:2 is meant
      # to survive is still a total outage. \`preferred\`, not \`required\`: with few nodes it still
      # has to be schedulable when one is gone.
      affinity:
        podAntiAffinity:
          preferredDuringSchedulingIgnoredDuringExecution:
            - weight: 100
              podAffinityTerm:
                labelSelector:
                  matchLabels:
                    app: {{ $w.name }}
                topologyKey: kubernetes.io/hostname
      {{- end }}
      securityContext:
        # Numeric, because the kubelet cannot verify a NAMED image user as non-root; and uniform,
        # so the SVID files written by the spiffe-helper sidecar are readable by the app.
        runAsNonRoot: true
        runAsUser: 1000
        seccompProfile:
          type: RuntimeDefault
      {{- $delivery := (index $root.Values.secretDelivery $w.name | default dict) }}
      {{- $files := (index ($root.Values.secretFiles | default dict) $w.name) | default list }}
      volumes:
        - name: spiffe-certs
          emptyDir: {}
        # The only place an app may write to: the root file system is read-only, and Tomcat, for one, does not start without it.
        - name: tmp
          emptyDir: {}
        {{- if $files }}
        - name: secret-files
          secret:
            secretName: {{ $w.name }}-secret-files
        {{- end }}
        {{- if and $w.secrets (eq ($delivery.mode | default "") "file") }}
        - name: secrets
          secret:
            secretName: {{ $w.name }}-secrets
        {{- end }}
        - name: spiffe-helper-config
          configMap:
            name: {{ $w.name }}-spiffe-helper
        - name: spiffe-workload-api
          csi:
            driver: csi.spiffe.io
            readOnly: true
      initContainers:
        # Fetch an SVID BEFORE the app starts, or the first outbound call has no client
        # certificate and the peer refuses it.
        - name: spiffe-helper-init
          image: ghcr.io/spiffe/spiffe-helper:0.11.0
          args: ["-config", "/config/helper-init.conf"]
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe }
            - { name: spiffe-helper-config, mountPath: /config, readOnly: true }
            - { name: spiffe-workload-api, mountPath: /spiffe-workload-api, readOnly: true }
      containers:
        - name: {{ $w.name }}
          image: {{ include "genara.image" (dict "root" $root "workload" $w) | quote }}
          imagePullPolicy: {{ $root.Values.image.pullPolicy }}
          ports:
            - containerPort: {{ $w.port }}
            {{- range (index ($root.Values.extraPorts | default dict) $w.name) | default list }}
            - { name: {{ .name }}, containerPort: {{ .port }} }
            {{- end }}
          env:
            - name: PORT
              value: {{ $w.port | quote }}
            {{- if $w.grouped }}
            # The program of a workload listens on loopback without it, where neither the Service nor a peer reaches it.
            - name: HOST
              value: "0.0.0.0"
            {{- end }}
            {{- range $files }}
            # A file variable: the env var holds the path the file is mounted at.
            - name: {{ .key }}
              value: {{ .path | quote }}
            {{- end }}
            {{- if and $w.secrets (eq ($delivery.mode | default "") "file") }}
            # One file per key under this directory; the generated env loader reads them.
            - name: SECRETS_DIR
              value: /run/secrets
            {{- end }}
            {{- range $key, $value := $root.Values.globalEnv }}
            - name: {{ $key }}
              value: {{ $value | quote }}
            {{- end }}
            {{- range $key, $value := (index ($root.Values.workloadEnv | default dict) $w.name | default dict) }}
            - name: {{ $key }}
              value: {{ $value | quote }}
            {{- end }}
            {{- range $w.calls }}
            # One URL per outgoing edge, derived — the caller never spells out a host or a port.
            - name: {{ printf "%s_URL" . | upper | replace "-" "_" }}
              value: {{ include "genara.url" (dict "root" $root "target" .) | quote }}
            {{- end }}
            {{- if and (eq (len ($w.databases | default list)) 1) (not $w.grouped) }}
            - name: DATABASE_URL
              value: {{ include "genara.databaseUrl" (dict "root" $root "workload" $w "database" (first $w.databases)) | quote }}
            {{- else }}
            {{- range $w.databases }}
            # Several databases, or a group: one URL each, named after it.
            - name: {{ printf "%s_DATABASE_URL" . | upper | replace "-" "_" }}
              value: {{ include "genara.databaseUrl" (dict "root" $root "workload" $w "database" .) | quote }}
            {{- end }}
            {{- end }}
            {{- if $w.buckets }}
            {{- $os := $root.Values.objectStore }}
            # S3 against the platform's Rook gateway, with this workload's own object store user;
            # the bucket policy decides read or read and write (templates/buckets.yaml).
            - name: OBJECT_STORE_ENDPOINT
              value: {{ printf "http://rook-ceph-rgw-%s.%s.svc:%v" $os.name $os.namespace $os.port | quote }}
            - name: OBJECT_STORE_ACCESS_KEY
              valueFrom:
                secretKeyRef: { name: {{ printf "rook-ceph-object-user-%s-%s-%s" $os.name $root.Values.namespace $w.name }}, key: AccessKey }
            - name: OBJECT_STORE_SECRET_KEY
              valueFrom:
                secretKeyRef: { name: {{ printf "rook-ceph-object-user-%s-%s-%s" $os.name $root.Values.namespace $w.name }}, key: SecretKey }
            {{- range $w.buckets }}
            - name: {{ printf "%s_BUCKET" . | upper | replace "-" "_" }}
              value: {{ printf "%s-%s" $root.Values.namespace . | quote }}
            {{- end }}
            {{- end }}
          {{- if and $w.secrets (eq ($delivery.mode | default "") "env") }}
          envFrom:
            - secretRef:
                name: {{ $w.name }}-secrets
          {{- end }}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe, readOnly: true }
            - { name: tmp, mountPath: /tmp }
            {{- if and $w.secrets (eq ($delivery.mode | default "") "file") }}
            - { name: secrets, mountPath: /run/secrets, readOnly: true }
            {{- end }}
            {{- if $files }}
            - { name: secret-files, mountPath: /etc/{{ $w.name }}-secrets, readOnly: true }
            {{- end }}
        - name: spiffe-helper
          image: ghcr.io/spiffe/spiffe-helper:0.11.0
          args: ["-config", "/config/helper.conf"]
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe }
            - { name: spiffe-helper-config, mountPath: /config, readOnly: true }
            - { name: spiffe-workload-api, mountPath: /spiffe-workload-api, readOnly: true }
---
apiVersion: v1
kind: Service
metadata:
  name: {{ $w.name }}
  namespace: {{ $root.Values.namespace }}
spec:
  selector:
    app: {{ $w.name }}
  ports:
    - port: {{ $w.port }}
      targetPort: {{ $w.port }}
      protocol: TCP
    {{- range (index ($root.Values.extraPorts | default dict) $w.name) | default list }}
    - { name: {{ .name }}, port: {{ .port }}, targetPort: {{ .port }}, protocol: TCP }
    {{- end }}
{{- end }}
---
{{- end }}
`;

export const IDENTITY_YAML = `{{- $root := . }}
{{- range .Values.workloads }}
{{- $w := . }}
# ── {{ $w.name }}: SPIFFE identity ────────────────────────────────────────────────────────────
# ClusterSPIFFEID is CLUSTER-scoped, so the name is prefixed with the project slug to keep two
# generated projects from colliding on it.
#
# The spiffeIDTemplate and dnsNameTemplates are controller-manager Go templates. They are wrapped
# in backtick raw strings so HELM does not render them — only trustDomain is substituted here.
#
# The FIRST dnsNameTemplates entry becomes the certificate CN, and with cert-based Postgres auth
# the CN is the database user. That chain runs from one stable spec key; a rename would move a
# database user, which is why the name is derived from the slug and never from a free-text field.
apiVersion: spire.spiffe.io/v1alpha1
kind: ClusterSPIFFEID
metadata:
  name: {{ $root.Values.namespace }}-{{ $w.name }}
spec:
  spiffeIDTemplate: "spiffe://{{ $root.Values.trustDomain }}/ns/{{\`{{ .PodMeta.Namespace }}\`}}/sa/{{\`{{ .PodSpec.ServiceAccountName }}\`}}"
  namespaceSelector:
    matchLabels:
      kubernetes.io/metadata.name: {{ $root.Values.namespace }}
  podSelector:
    matchLabels:
      app: {{ $w.name }}
  autoPopulateDNSNames: false
  dnsNameTemplates:
    - "{{ $w.name }}"
    - "{{ $w.name }}.{{ $root.Values.namespace }}.svc.cluster.local"
    - "{{ $w.name }}.{{ $root.Values.namespace }}.svc"
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $w.name }}-spiffe-helper
  namespace: {{ $root.Values.namespace }}
data:
  # No renew_signal. The helper only signals when a Cmd or PIDFilename is configured, and neither
  # is; worse, SIGHUP's default action is TERMINATE, so "completing" it would kill the service on
  # every rotation. Rotation is handled by the service watching the cert DIRECTORY (the helper
  # writes in place, so a file watch never fires).
  helper.conf: |
    agent_address = "/spiffe-workload-api/agent.sock"
    cert_dir = "/certs/spiffe"
    svid_file_name = "fullchain.pem"
    svid_key_file_name = "privkey.pem"
    svid_bundle_file_name = "bundle.pem"
    daemon_mode = true
  # daemon_mode=false: fetch once and exit, which is what makes it usable as an init container.
  helper-init.conf: |
    agent_address = "/spiffe-workload-api/agent.sock"
    cert_dir = "/certs/spiffe"
    svid_file_name = "fullchain.pem"
    svid_key_file_name = "privkey.pem"
    svid_bundle_file_name = "bundle.pem"
    daemon_mode = false
---
{{- end }}
{{- range .Values.databases }}
{{- if .migrate }}
{{- $db := . }}
# ── {{ $db.name }}: the migrator's identity ─────────────────────────────────────────────────────
# Its own service account and SVID, CN = {{ $db.name }}-migrator = the role that owns the database.
# No service runs under it, so no service can change the schema.
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ $db.name }}-migrator
  namespace: {{ $root.Values.namespace }}
automountServiceAccountToken: false
---
apiVersion: spire.spiffe.io/v1alpha1
kind: ClusterSPIFFEID
metadata:
  name: {{ $root.Values.namespace }}-{{ $db.name }}-migrator
spec:
  spiffeIDTemplate: "spiffe://{{ $root.Values.trustDomain }}/ns/{{\`{{ .PodMeta.Namespace }}\`}}/sa/{{\`{{ .PodSpec.ServiceAccountName }}\`}}"
  namespaceSelector:
    matchLabels:
      kubernetes.io/metadata.name: {{ $root.Values.namespace }}
  podSelector:
    matchLabels:
      app: {{ $db.name }}-migrate
  autoPopulateDNSNames: false
  dnsNameTemplates:
    - "{{ $db.name }}-migrator"
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $db.name }}-migrator-spiffe-helper
  namespace: {{ $root.Values.namespace }}
data:
  helper-init.conf: |
    agent_address = "/spiffe-workload-api/agent.sock"
    cert_dir = "/certs/spiffe"
    svid_file_name = "fullchain.pem"
    svid_key_file_name = "privkey.pem"
    svid_bundle_file_name = "bundle.pem"
    daemon_mode = false
---
{{- end }}
{{- end }}
`;

export const HTTPROUTES_YAML = `{{- $root := . }}
# Routes for the graph roots. The gateway belongs to the platform; the routes to these workloads
# belong here, in the business namespace, so backendRef stays same-namespace and no
# ReferenceGrant (and no cross-namespace trust) is needed.
{{- if not $root.Values.gateway.name }}
# No gateway is named (gateway.name), so there is no route.
{{- else if $root.Values.edge.frontDoor }}
# One origin: the front door (genara/envoy) takes the project host and routes by path.
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: {{ $root.Values.edge.frontDoor }}
  namespace: {{ $root.Values.namespace }}
spec:
  parentRefs:
    - name: {{ $root.Values.gateway.name }}
      {{- with $root.Values.gateway.namespace }}
      namespace: {{ . }}
      {{- end }}
      sectionName: {{ if $root.Values.gateway.tls }}https{{ else }}http{{ end }}
  hostnames:
    - {{ $root.Values.edge.host | default (printf "%s.%s" $root.Values.namespace $root.Values.domain) | quote }}
    {{- range $root.Values.edge.hosts | default list }}
    - {{ . | quote }}
    {{- end }}
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      filters:
        - type: RequestHeaderModifier
          requestHeaderModifier:
            remove:
              - X-Forwarded-Client-Cert
              - X-Service-Identity
      backendRefs:
        - name: {{ $root.Values.edge.frontDoor }}
          port: {{ $root.Values.edge.port }}
---
{{- else }}
{{- range .Values.workloads }}
{{- $w := . }}
{{- if $w.exposed }}
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: {{ $w.name }}
  namespace: {{ $root.Values.namespace }}
spec:
  parentRefs:
    - name: {{ $root.Values.gateway.name }}
      {{- with $root.Values.gateway.namespace }}
      namespace: {{ . }}
      {{- end }}
      sectionName: {{ if $root.Values.gateway.tls }}https{{ else }}http{{ end }}
  hostnames:
    - {{ include "genara.host" (dict "root" $root "workload" $w) | quote }}
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      filters:
        # An HTTP header is just text in a request: any client can set one. These carry CALLER
        # IDENTITY, so they are stripped unconditionally at the edge — otherwise a forged header
        # from the internet would look exactly like a verified one to the app. Cheap insurance,
        # set now so it is not forgotten when a policy enforcement point starts setting them.
        - type: RequestHeaderModifier
          requestHeaderModifier:
            remove:
              - X-Forwarded-Client-Cert
              - X-Service-Identity
              - authorization
      backendRefs:
        - name: {{ $w.name }}
          port: {{ $w.port }}
---
{{- end }}
{{- end }}
{{- end }}
`;

export const POSTGRES_YAML = `{{- $root := . }}
# ── Databases: STATEFUL, and treated differently on purpose ───────────────────────────────────
# Everything else in this chart is disposable: drop a route or a policy and it is re-derived on
# the next generation. A database is not. If a service loses its \`database\` capability in the
# spec, these objects must NOT quietly disappear with it.
#
# The mechanism is Helm's own: \`helm.sh/resource-policy: keep\` "instructs Helm to skip deleting
# this resource when a helm operation (such as helm uninstall, helm upgrade or helm rollback)
# would result in its deletion" (helm.sh/docs/howto/charts_tips_and_tricks).
#
# WHAT IT DOES NOT DO, because a half-understood safety net is worse than none: the resource is
# then ORPHANED — Helm stops managing it altogether, and a later \`helm install --replace\` on the
# same release can trip over it. That is the intended trade: an operator has to make a decision
# about the data, and a decision is exactly what should be required here. STATEFUL.md lists what
# is affected and what the decision is.
{{- if $root.Values.databases }}
# ONE cluster for the project and one DATABASE per spec database or group. Authentication is by client
# certificate, and the CN of that certificate IS the database user: each service and each
# database's migrator logs in as its own role. The migrator owns the database and its tables;
# services get only the grants their connections give them (templates/migration-jobs.yaml).
{{- if eq $root.Values.postgres.certificates "openbao" }}
# Server certificate for the read-write, read-only and any-instance service names, so a client that
# verifies the host it dialled (verify-full) accepts it. EC P-384 because the OpenBao role for this
# issuer only signs EC keys; cnpg.io/reload makes CloudNativePG pick up a renewal by itself.
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: {{ $root.Values.namespace }}-postgres-server
  namespace: {{ $root.Values.namespace }}
spec:
  secretName: {{ $root.Values.namespace }}-postgres-server-tls
  secretTemplate:
    labels:
      cnpg.io/reload: ""
  duration: 2160h
  renewBefore: 720h
  issuerRef:
    name: openbao-cnpg
    kind: ClusterIssuer
  privateKey:
    algorithm: ECDSA
    size: 384
  commonName: {{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local
  dnsNames:
    - {{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local
    - {{ $root.Values.namespace }}-postgres-ro.{{ $root.Values.namespace }}.svc.cluster.local
    - {{ $root.Values.namespace }}-postgres-r.{{ $root.Values.namespace }}.svc.cluster.local
  usages:
    - server auth
    - digital signature
    - key encipherment
---
# CloudNativePG requires the common name streaming_replica on the replication client certificate.
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: {{ $root.Values.namespace }}-postgres-replication
  namespace: {{ $root.Values.namespace }}
spec:
  secretName: {{ $root.Values.namespace }}-postgres-replication-tls
  secretTemplate:
    labels:
      cnpg.io/reload: ""
  duration: 2160h
  renewBefore: 720h
  issuerRef:
    name: openbao-cnpg
    kind: ClusterIssuer
  privateKey:
    algorithm: ECDSA
    size: 384
  commonName: streaming_replica
  usages:
    - client auth
    - digital signature
    - key encipherment
---
{{- end }}
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: {{ $root.Values.namespace }}-postgres
  namespace: {{ $root.Values.namespace }}
  annotations:
    helm.sh/resource-policy: keep
spec:
  instances: {{ $root.Values.postgres.instances }}
  imageName: {{ $root.Values.postgres.imageName }}
  # CNPG pods otherwise carry only cnpg.io/* labels, and the network policies select on \`app\`.
  inheritedMetadata:
    labels:
      app: {{ $root.Values.namespace }}-postgres
  storage:
    size: {{ $root.Values.postgres.storage }}
  {{- if eq $root.Values.postgres.certificates "openbao" }}
  certificates:
    serverCASecret: {{ $root.Values.namespace }}-postgres-server-tls
    serverTLSSecret: {{ $root.Values.namespace }}-postgres-server-tls
    clientCASecret: pki-root-trust
    replicationTLSSecret: {{ $root.Values.namespace }}-postgres-replication-tls
  {{- end }}
  {{- if $root.Values.postgres.backup.enabled }}
  plugins:
    - name: barman-cloud.cloudnative-pg.io
      isWALArchiver: true
      parameters:
        barmanObjectName: {{ $root.Values.namespace }}-postgres
  {{- end }}
  affinity:
    enablePodAntiAffinity: true
    topologyKey: kubernetes.io/hostname
    podAntiAffinityType: preferred
  postgresql:
    # Certificate auth for every network client: CN of the client certificate = database user.
    # clientcert=verify-full is what makes that match binding rather than advisory.
    pg_hba:
      - hostssl all all all cert clientcert=verify-full
    parameters:
      # A session stuck in idle-in-transaction otherwise holds its locks indefinitely; the
      # Postgres default for this is 0, meaning off.
      idle_in_transaction_session_timeout: "5min"
  # Password login for the superuser stays off: the operator manages roles and databases over its
  # own internal client certificate, so there is no password to store anywhere.
  enableSuperuserAccess: false
  bootstrap:
    initdb:
      database: app
      owner: app
  # Declarative and continuously reconciled, rather than one-shot SQL at init.
  managed:
    roles:
      {{- range $root.Values.workloads }}{{- if .databases }}
      - name: {{ .name }}
        ensure: present
        login: true
        disablePassword: true
      {{- end }}{{- end }}
      {{- range $root.Values.databases }}
      - name: {{ .name }}-migrator
        ensure: present
        login: true
        disablePassword: true
      {{- end }}
---
# Without this the managed default-deny leaves the instance manager no route to the API server and the cluster never starts.
# Ingress half of every database edge; the egress half sits on each caller, in the policy a network plugin draws, and on the migrate jobs.
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: {{ $root.Values.namespace }}-postgres
  namespace: {{ $root.Values.namespace }}
spec:
  endpointSelector:
    matchLabels:
      app: {{ $root.Values.namespace }}-postgres
  ingress:
    - fromEndpoints:
        {{- range $root.Values.workloads }}
        {{- if .databases }}
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $root.Values.namespace }}
            app: {{ .name }}
        {{- end }}
        {{- end }}
        {{- range $root.Values.databases }}
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $root.Values.namespace }}
            app: {{ .name }}-migrate
        {{- end }}
      toPorts:
        - ports:
            - { port: "5432", protocol: TCP }
    - fromEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: cnpg-system
            k8s:app.kubernetes.io/name: cloudnative-pg
      toPorts:
        - ports:
            - { port: "5432", protocol: TCP }
            - { port: "8000", protocol: TCP }
    - fromEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $root.Values.namespace }}
            app: {{ $root.Values.namespace }}-postgres
      toPorts:
        - ports:
            - { port: "5432", protocol: TCP }
            - { port: "8000", protocol: TCP }
  egress:
    - toEntities:
        - kube-apiserver
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $root.Values.namespace }}
            app: {{ $root.Values.namespace }}-postgres
      toPorts:
        - ports:
            - { port: "5432", protocol: TCP }
            - { port: "8000", protocol: TCP }
    {{- if $root.Values.postgres.backup.enabled }}
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $root.Values.objectStore.namespace }}
            app: rook-ceph-rgw
      toPorts:
        - ports:
            - { port: {{ $root.Values.objectStore.port | quote }}, protocol: TCP }
    {{- end }}
---
{{- range $root.Values.databases }}
apiVersion: postgresql.cnpg.io/v1
kind: Database
metadata:
  name: {{ .name }}
  namespace: {{ $root.Values.namespace }}
  annotations:
    helm.sh/resource-policy: keep
spec:
  cluster:
    name: {{ $root.Values.namespace }}-postgres
  name: {{ .name }}
  owner: {{ .name }}-migrator
---
{{- end }}
{{- if $root.Values.postgres.backup.enabled }}
{{- $os := $root.Values.objectStore }}
{{- if not $os.name }}{{ fail "postgres.backup.enabled needs the platform's objectStore values (name, namespace, storageClass); they are injected at sync time and are empty" }}{{ end }}
# The bucket is STATE and is never deleted by the sync: the bucket StorageClass reclaims with Delete,
# so a pruned claim would take every backup with it. A backup that dies with the cluster is none.
# bucketName, not generateBucketName: the destinationPath below is a literal and cannot read the
# name the provisioner would generate.
apiVersion: objectbucket.io/v1alpha1
kind: ObjectBucketClaim
metadata:
  name: {{ $root.Values.namespace }}-postgres-backup
  namespace: {{ $root.Values.namespace }}
  annotations:
    helm.sh/resource-policy: keep
    argocd.argoproj.io/sync-options: Delete=false
spec:
  bucketName: {{ $root.Values.namespace }}-postgres-backup
  storageClassName: {{ $os.storageClass }}
---
# Without a base backup the WAL stream alone cannot restore anything. immediate stays false: a first
# backup fired at install time runs before the provisioner has written the credentials secret and
# then fails for good.
apiVersion: postgresql.cnpg.io/v1
kind: ScheduledBackup
metadata:
  name: {{ $root.Values.namespace }}-postgres-daily
  namespace: {{ $root.Values.namespace }}
spec:
  cluster:
    name: {{ $root.Values.namespace }}-postgres
  schedule: {{ $root.Values.postgres.backup.schedule | quote }}
  backupOwnerReference: self
  immediate: false
  method: plugin
  pluginConfiguration:
    name: barman-cloud.cloudnative-pg.io
---
apiVersion: barmancloud.cnpg.io/v1
kind: ObjectStore
metadata:
  name: {{ $root.Values.namespace }}-postgres
  namespace: {{ $root.Values.namespace }}
spec:
  retentionPolicy: {{ $root.Values.postgres.backup.retention | quote }}
  configuration:
    destinationPath: s3://{{ $root.Values.namespace }}-postgres-backup/{{ $root.Values.namespace }}-postgres
    endpointURL: http://rook-ceph-rgw-{{ $os.name }}.{{ $os.namespace }}.svc:{{ $os.port }}
    s3Credentials:
      accessKeyId:
        name: {{ $root.Values.namespace }}-postgres-backup
        key: AWS_ACCESS_KEY_ID
      secretAccessKey:
        name: {{ $root.Values.namespace }}-postgres-backup
        key: AWS_SECRET_ACCESS_KEY
    wal:
      compression: gzip
    data:
      compression: gzip
{{- end }}
{{- end }}
`;

export const MIGRATION_JOBS_YAML = `{{- $root := . }}
# One migration job per database, run by that database's migrator, before the services roll out.
#
# Authentication is the runtime's: the job fetches the migrator's SVID and logs in by certificate,
# CN = role. Prisma's migrate engine accepts the client certificate only as PKCS12 (sslidentity),
# which is why the migrate image converts it before running.
#
# After the migrations the job applies the grants the connections draw: read -> SELECT, readwrite ->
# SELECT/INSERT/UPDATE/DELETE, on existing tables and by default on future ones. A role that no
# longer has a connection loses its grants on the next run. Without genara/prisma (option migrations),
# genara/postgresql, genara/goose or genara/alembic there is no migrate image, so no job runs and the database stays empty.
# Alembic's image runs \`alembic upgrade head\`, then grants.py with GENARA_GRANTS; psycopg reads the PEM files.
# goose's runner is a static binary on distroless: \`migrate deploy\` applies the migrations and then
# the grants from GENARA_GRANTS itself, and pgx reads the PEM certificate without a conversion.
# genara/postgresql's image runs migrate.sh with psql over <NAME>_DATABASE_URL, then the grants with psql in one transaction.
{{- range .Values.databases }}
{{- $db := . }}
{{- if $db.migrate }}
# Egress half of the migrate job's database edge; a hook too, so it exists when the job starts.
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: {{ $db.name }}-migrate
  namespace: {{ $root.Values.namespace }}
  annotations:
    "helm.sh/hook": pre-upgrade,pre-install
    "helm.sh/hook-weight": "-1"
    "helm.sh/hook-delete-policy": before-hook-creation
spec:
  endpointSelector:
    matchLabels:
      app: {{ $db.name }}-migrate
  egress:
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $root.Values.namespace }}
            app: {{ $root.Values.namespace }}-postgres
      toPorts:
        - ports:
            - { port: "5432", protocol: TCP }
---
apiVersion: batch/v1
kind: Job
metadata:
  name: {{ $db.name }}-migrate
  namespace: {{ $root.Values.namespace }}
  annotations:
    "helm.sh/hook": pre-upgrade,pre-install
    "helm.sh/hook-weight": "0"
    # The job is deleted before the next one is created; without this the second upgrade fails on
    # an immutable field of the existing Job.
    "helm.sh/hook-delete-policy": before-hook-creation
spec:
  backoffLimit: 2
  template:
    metadata:
      labels:
        app: {{ $db.name }}-migrate
    spec:
      restartPolicy: Never
      enableServiceLinks: false
      serviceAccountName: {{ $db.name }}-migrator
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        seccompProfile:
          type: RuntimeDefault
      volumes:
        - name: spiffe-certs
          emptyDir: {}
        - name: spiffe-helper-config
          configMap:
            name: {{ $db.name }}-migrator-spiffe-helper
        - name: spiffe-workload-api
          csi:
            driver: csi.spiffe.io
            readOnly: true
        - name: tmp
          emptyDir: {}
      initContainers:
        - name: spiffe-helper-init
          image: ghcr.io/spiffe/spiffe-helper:0.11.0
          args: ["-config", "/config/helper-init.conf"]
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe }
            - { name: spiffe-helper-config, mountPath: /config, readOnly: true }
            - { name: spiffe-workload-api, mountPath: /spiffe-workload-api, readOnly: true }
      containers:
        {{- if eq ($db.runner | default "prisma") "goose" }}
        - name: migrate
          image: {{ include "genara.migrateImage" (dict "root" $root "database" $db) | quote }}
          imagePullPolicy: {{ $root.Values.image.pullPolicy }}
          args: ["deploy"]
          env:
            - name: DATABASE_URL
              value: "postgresql://{{ $db.name }}-migrator@{{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local:5432/{{ $db.name }}?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem"
            - name: GENARA_GRANTS
              value: {{ dict "owner" (printf "%s-migrator" $db.name) "services" $db.services | toJson | quote }}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe, readOnly: true }
        {{- else if eq $db.runner "alembic" }}
        - name: migrate
          image: {{ include "genara.migrateImage" (dict "root" $root "database" $db) | quote }}
          imagePullPolicy: {{ $root.Values.image.pullPolicy }}
          workingDir: /app
          command:
            - sh
            - -ec
            - |
              alembic upgrade head
              python grants.py
          env:
            - name: DATABASE_URL
              value: "postgresql://{{ $db.name }}-migrator@{{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local:5432/{{ $db.name }}?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem"
            - name: GENARA_GRANTS
              value: {{ dict "owner" (printf "%s-migrator" $db.name) "services" $db.services | toJson | quote }}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe, readOnly: true }
            - { name: tmp, mountPath: /tmp }
        {{- else if eq $db.runner "psql" }}
        {{- $key := printf "%s_DATABASE_URL" $db.name | upper | replace "-" "_" }}
        - name: migrate
          image: {{ include "genara.migrateImage" (dict "root" $root "database" $db) | quote }}
          imagePullPolicy: {{ $root.Values.image.pullPolicy }}
          workingDir: /app
          command:
            - sh
            - -ec
            - |
              sh migrate.sh
              psql "\${{ $key }}" -qX -v ON_ERROR_STOP=1 --single-transaction -f - <<'SQL'
              {{- include "genara.grants" $db | nindent 14 }}
              SQL
          env:
            - name: {{ $key }}
              value: "postgresql://{{ $db.name }}-migrator@{{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local:5432/{{ $db.name }}?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem"
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe, readOnly: true }
            - { name: tmp, mountPath: /tmp }
        {{- else }}
        - name: migrate
          image: {{ include "genara.migrateImage" (dict "root" $root "database" $db) | quote }}
          imagePullPolicy: {{ $root.Values.image.pullPolicy }}
          workingDir: /app
          command:
            - sh
            - -ec
            - |
              openssl pkcs12 -export -in /certs/spiffe/fullchain.pem \\
                -inkey /certs/spiffe/privkey.pem -certfile /certs/spiffe/bundle.pem \\
                -out /tmp/svid.p12 -passout pass:x
              node_modules/.bin/prisma migrate deploy
              node_modules/.bin/prisma db execute --stdin <<'SQL'
              {{- include "genara.grants" $db | nindent 14 }}
              SQL
          env:
            - name: DATABASE_URL
              value: "postgresql://{{ $db.name }}-migrator@{{ $root.Values.namespace }}-postgres-rw.{{ $root.Values.namespace }}.svc.cluster.local:5432/{{ $db.name }}?sslmode=verify-full&sslidentity=/tmp/svid.p12&sslpassword=x&sslcert=/certs/spiffe/bundle.pem"
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - { name: spiffe-certs, mountPath: /certs/spiffe, readOnly: true }
            - { name: tmp, mountPath: /tmp }
        {{- end }}
---
{{- end }}
{{- end }}
`;
