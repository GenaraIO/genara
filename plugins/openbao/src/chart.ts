import type { Graph, Workload } from '@genara-io/plugin-sdk';
import type { SecretPaths } from './secret-paths.js';

export const CHART_ROOT = 'deployment-config/app';
export const SECRETS_TEMPLATE = `${CHART_ROOT}/templates/secrets.yaml`;
export const SECRET_VALUES = `${CHART_ROOT}/values-secrets.yaml`;
export const REGISTRY_PULL_TEMPLATE = `${CHART_ROOT}/templates/registry-pull.yaml`;

export type DeliveryMode = 'env' | 'file';

// A secret read from another KV path than backend/<service>: the platform owns it, this chart only reads it.
const buildSecretPaths = (paths: SecretPaths): string => {
  const services = Object.keys(paths).sort();
  if (services.length === 0) return '';
  const lines = services.map(
    (service) =>
      `  ${service}:\n${Object.keys(paths[service]!)
        .sort()
        .map((env) => `    ${env}: { remoteKey: ${JSON.stringify(paths[service]![env]!.remoteKey)}, remoteProperty: ${JSON.stringify(paths[service]![env]!.remoteProperty)} }`)
        .join('\n')}`,
  );
  return `\n# Secrets read from another KV path (option secretPaths): { remoteKey, remoteProperty } per env var.\nsecretPaths:\n${lines.join('\n')}`;
};

/** The chart's second values file: how each workload's secrets reach its container. */
export const SECRET_VALUES_YAML = (graph: Graph, modeOf: (workload: Workload) => DeliveryMode, registryPull = false, paths: SecretPaths = {}): string => {
  const entries = graph.workloads.filter((workload) => workload.secrets.length > 0);
  const withFiles = graph.workloads.filter((workload) => workload.secretFiles.length > 0);
  return `# Written by io.genara.openbao; the chart reads it as a second values file.
# env: the ExternalSecret's target Secret as environment variables. file: the same Secret mounted
# under /run/secrets/<KEY>, with SECRETS_DIR set so the generated env loader finds them.
${entries.length === 0 ? 'secretDelivery: {}' : `secretDelivery:\n${entries.map((w) => `  ${w.name}:\n    mode: ${modeOf(w)}`).join('\n')}`}${withFiles.length === 0 ? '' : `\n# A file variable: mounted from <workload>-secret-files, its env var holds the path.\nsecretFiles:\n${withFiles.map((w) => `  ${w.name}:\n${w.secretFiles.map((file) => `    - { key: ${file.key}, fileName: ${JSON.stringify(file.fileName)}, path: ${JSON.stringify(file.path)} }`).join('\n')}`).join('\n')}`}${buildSecretPaths(paths)}${registryPull ? '\n# The pull secret registry-pull.yaml builds; the workloads reference it by this name.\nimagePullSecret: registry-pull' : ''}
`;
};

export const SECRETS_YAML = `{{- $root := . }}
{{- range .Values.workloads }}
{{- $files := (index ($root.Values.secretFiles | default dict) .name) | default list }}
{{- if or .secrets $files }}
{{- $w := . }}
# ── {{ $w.name }}: secret wiring ──────────────────────────────────────────────────────────────
# A namespaced SecretStore per service, never a ClusterSecretStore: each store impersonates a
# DIFFERENT service account, so a shared name would also be a shared privilege. The role, the KV
# path and the values themselves live in the OpenTofu state tree, not here.
#
# The key below is the SAME STRING in three places — KV property, env var, and this entry. That
# is not a convention anyone has to keep: all three come from one function (src/graph.ts keyOf).
# The failure it removes used to surface only on a live cluster, as CreateContainerConfigError.
apiVersion: external-secrets.io/v1
kind: SecretStore
metadata:
  name: openbao-{{ $w.name }}
  namespace: {{ $root.Values.namespace }}
spec:
  provider:
    vault:
      server: "https://openbao.openbao-system.svc.cluster.local:8200"
      path: secret
      version: v2
      caProvider:
        type: ConfigMap
        name: openbao-ca
        key: ca.crt
      auth:
        kubernetes:
          mountPath: kubernetes
          role: {{ $w.name }}
          serviceAccountRef:
            name: {{ $w.name }}
---
{{- if $w.secrets }}
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: {{ $w.name }}-secrets
  namespace: {{ $root.Values.namespace }}
spec:
  secretStoreRef:
    name: openbao-{{ $w.name }}
    kind: SecretStore
  refreshInterval: 1h
  target:
    name: {{ $w.name }}-secrets
  data:
    {{- $paths := (index ($root.Values.secretPaths | default dict) $w.name) | default dict }}
    {{- range $w.secrets }}
    {{- $path := (index $paths .) | default dict }}
    - secretKey: {{ . }}
      remoteRef:
        key: {{ $path.remoteKey | default (printf "backend/%s" $w.name) }}
        property: {{ $path.remoteProperty | default . }}
    {{- end }}
---
{{- end }}
{{- if $files }}
# File variables: mounted, never an env var, because a value such as a PEM is multi-line. The key
# in the Secret is the file name, so the mount path is /etc/<service>-secrets/<file name>.
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: {{ $w.name }}-secret-files
  namespace: {{ $root.Values.namespace }}
spec:
  secretStoreRef:
    name: openbao-{{ $w.name }}
    kind: SecretStore
  refreshInterval: 1h
  target:
    name: {{ $w.name }}-secret-files
  data:
    {{- range $files }}
    - secretKey: {{ .fileName }}
      remoteRef:
        key: backend/{{ $w.name }}
        property: {{ .fileName }}
    {{- end }}
---
{{- end }}
# The secret store operator needs TokenRequest permission for this service account.
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: external-secrets-token-{{ $w.name }}
  namespace: {{ $root.Values.namespace }}
rules:
  - apiGroups: [""]
    resources: ["serviceaccounts/token"]
    resourceNames: ["{{ $w.name }}"]
    verbs: ["create"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: external-secrets-token-{{ $w.name }}
  namespace: {{ $root.Values.namespace }}
subjects:
  - kind: ServiceAccount
    name: external-secrets
    namespace: external-secrets-system
roleRef:
  kind: Role
  name: external-secrets-token-{{ $w.name }}
  apiGroup: rbac.authorization.k8s.io
---
{{- end }}
{{- end }}
`;

export const REGISTRY_PULL_YAML = `{{- $ns := .Values.namespace }}
# The image pull secret from OpenBao through External Secrets, so no hand-made Secret has to be
# kept in step with the registry login. The store impersonates only the registry-pull service
# account, and the Role lets external-secrets create tokens for that account and no other.
apiVersion: v1
kind: ServiceAccount
metadata:
  name: registry-pull
  namespace: {{ $ns }}
---
apiVersion: external-secrets.io/v1
kind: SecretStore
metadata:
  name: openbao-registry-pull
  namespace: {{ $ns }}
spec:
  provider:
    vault:
      server: "https://openbao.openbao-system.svc.cluster.local:8200"
      path: secret
      version: v2
      caProvider:
        type: ConfigMap
        name: openbao-ca
        key: ca.crt
      auth:
        kubernetes:
          mountPath: kubernetes
          role: registry-pull
          serviceAccountRef:
            name: registry-pull
---
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: registry-pull
  namespace: {{ $ns }}
spec:
  secretStoreRef:
    name: openbao-registry-pull
    kind: SecretStore
  refreshInterval: 1h
  target:
    name: registry-pull
    template:
      type: kubernetes.io/dockerconfigjson
  data:
    - secretKey: .dockerconfigjson
      remoteRef:
        key: backend/registry-pull
        property: dockerconfigjson
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: external-secrets-token-registry-pull
  namespace: {{ $ns }}
rules:
  - apiGroups: [""]
    resources: ["serviceaccounts/token"]
    resourceNames: ["registry-pull"]
    verbs: ["create"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: external-secrets-token-registry-pull
  namespace: {{ $ns }}
subjects:
  - kind: ServiceAccount
    name: external-secrets
    namespace: external-secrets-system
roleRef:
  kind: Role
  name: external-secrets-token-registry-pull
  apiGroup: rbac.authorization.k8s.io
`;
