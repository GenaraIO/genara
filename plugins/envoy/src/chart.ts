import type { Graph } from '@genara-io/plugin-sdk';

export const CHART_ROOT = 'deployment-config/app';
export const EDGE_TEMPLATE = `${CHART_ROOT}/templates/edge-proxy.yaml`;
export const EDGE_VALUES = `${CHART_ROOT}/values-edge.yaml`;
export const FRONT_DOOR = 'edge-proxy';
export const FRONT_DOOR_PORT = 8080;

export type EdgeSettings = { maxConnections: number; catchAll?: string; cookiePrefixes: Map<string, string[]>; hosts: string[] };

export const EDGE_VALUES_YAML = (graph: Graph, publicPrefixes: Map<string, string[]>, settings: EdgeSettings): string => {
  const roots = graph.workloads.filter((workload) => workload.exposed);
  const entries = roots
    .map((workload) => [workload.name, publicPrefixes.get(workload.name) ?? []] as const)
    .map(([name, prefixes]) => `    ${name}: [${prefixes.map((prefix) => JSON.stringify(prefix)).join(', ')}]`);
  const cookieEntries = [...settings.cookiePrefixes.entries()].map(
    ([name, prefixes]) => `    ${name}: [${prefixes.map((prefix) => JSON.stringify(prefix)).join(', ')}]`,
  );
  return `# Written by genara/envoy; the chart reads it as a second values file.
# One origin: the chart's HTTPRoute sends edge.host to this Envoy, which routes /<workload>/… to
# each exposed workload (the same path → audience convention the token issuer uses).
edge:
  frontDoor: ${FRONT_DOOR}
  port: ${FRONT_DOOR_PORT}
  # Empty = <namespace>.<domain>, resolved at render time. A genesis value when the project has
  # its own name.
  host: ""
  # Workloads that serve HTTPS with their certificate from SPIRE; Envoy shows them its own. Set by genara/spire.
  mtlsBackends: []
  # More host names that reach the same origin; the plugin's hosts option. The chart's HTTPRoute
  # lists them next to edge.host and the Envoy virtual host answers to them.
  hosts: [${settings.hosts.map((host) => JSON.stringify(host)).join(', ')}]
  # The one workload served at / without a prefix — a browser frontend. Set per service through
  # the plugin's catchAll option; empty means none.
  catchAll: ${JSON.stringify(settings.catchAll ?? '')}
  replicas: 1
  # Stock Envoy, distroless (no shell), pinned to a supported minor. The same bootstrap shape the
  # platform validated with \`envoy --mode validate\` against this image line.
  image: envoyproxy/envoy:distroless-v1.39.0
  maxDownstreamConnections: ${settings.maxConnections}
  # CIDRs whose X-Forwarded-For entries are believed — the gateway's pods. Empty means the direct
  # peer counts as the client.
  trustedCidrs: []
  # Per exposed workload, relative to its own prefix: the paths World (the public actor) may call.
  # Everything else under /<workload> is refused with 403 until \`edge.authz\` is set by an
  # authorization plugin.
  public:
${entries.length === 0 ? '    {}' : entries.join('\n')}
  # Per exposed workload, relative to its prefix: authorized paths whose backend reads the session
  # cookie itself (session list, logout). ext_authz still runs there; only the cookie strip is
  # skipped. Set per service through the plugin's cookiePrefixes option; longest first.
  cookiePrefixes:
${cookieEntries.length === 0 ? '    {}' : cookieEntries.join('\n')}
`;
};

/**
 * One Envoy in front of the exposed workloads. Routes come from the chart's own workloads list
 * (exposed = graph root) and from edge.public; nothing here is a second list of targets.
 * \`edge.authz\` is the hook an authorization plugin fills: host, port, path and the SPIFFE id of
 * the authorizer — with it every non-public path goes through ext_authz, without it to a 403.
 */
export const EDGE_YAML = `{{- $root := . }}
{{- $e := .Values.edge }}
{{- if $e.frontDoor }}
{{- $roots := list }}
{{- range .Values.workloads }}{{- if .exposed }}{{- $roots = append $roots . }}{{- end }}{{- end }}
{{- $authz := $e.authz | default dict }}
{{- $authzNs := $authz.namespace | default $root.Values.namespace }}
{{- $authzHost := $authz.host | default (ternary (printf "%s.%s.svc.cluster.local" ($authz.app | default "") $authzNs) "" (not (empty $authz.app))) }}
{{- $authzSpiffe := $authz.spiffeId | default (ternary (printf "spiffe://%s/ns/%s/sa/%s" $root.Values.trustDomain $authzNs ($authz.app | default "")) "" (not (empty $authz.app))) }}
{{- $withAuthz := and $authzHost $authz.port }}
{{- $host := $e.host | default (printf "%s.%s" $root.Values.namespace $root.Values.domain) }}
{{- /* Tracing follows globalEnv.OTEL_EXPORTER_OTLP_ENDPOINT alone: no endpoint, no spans. */}}
{{- $otlp := (.Values.globalEnv | default dict).OTEL_EXPORTER_OTLP_ENDPOINT | default "" }}
{{- $otlpHost := "" }}
{{- $otlpPort := 4318 }}
{{- $otlpNamespace := "" }}
{{- if $otlp }}
{{- $url := urlParse $otlp }}
{{- if ne $url.scheme "http" }}
{{- fail (printf "globalEnv.OTEL_EXPORTER_OTLP_ENDPOINT: %q — the front door exports plain OTLP/HTTP (http://<host>:<port>)" $otlp) }}
{{- end }}
{{- $hostPort := splitList ":" $url.host }}
{{- $otlpHost = index $hostPort 0 }}
{{- if gt (len $hostPort) 1 }}{{- $otlpPort = index $hostPort 1 | int }}{{- end }}
{{- /* The egress needs the collector's namespace: the second label of <service>.<namespace>.svc[.cluster.local]. */}}
{{- $labels := splitList "." $otlpHost }}
{{- if or (lt (len $labels) 3) (ne (index $labels 2) "svc") }}
{{- fail (printf "globalEnv.OTEL_EXPORTER_OTLP_ENDPOINT: %q — the front door needs an in-cluster host <service>.<namespace>.svc for its egress" $otlp) }}
{{- end }}
{{- $otlpNamespace = index $labels 1 }}
{{- end }}
# ── {{ $e.frontDoor }}: the front door ─────────────────────────────────────────────────────────
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ $e.frontDoor }}
  namespace: {{ $root.Values.namespace }}
---
# Its own SVID: the authorizer reads the mTLS peer as the actor. The hop to the backends uses it
# for the workloads in edge.mtlsBackends only: to the others that hop is plain HTTP with no peer binding.
apiVersion: spire.spiffe.io/v1alpha1
kind: ClusterSPIFFEID
metadata:
  name: {{ $root.Values.namespace }}-{{ $e.frontDoor }}
spec:
  spiffeIDTemplate: "spiffe://{{ $root.Values.trustDomain }}/ns/{{\`{{ .PodMeta.Namespace }}\`}}/sa/{{\`{{ .PodSpec.ServiceAccountName }}\`}}"
  namespaceSelector:
    matchLabels:
      kubernetes.io/metadata.name: {{ $root.Values.namespace }}
  podSelector:
    matchLabels:
      app: {{ $e.frontDoor }}
  autoPopulateDNSNames: false
  dnsNameTemplates:
    - "{{ $e.frontDoor }}"
    - "{{ $e.frontDoor }}.{{ $root.Values.namespace }}.svc.cluster.local"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $e.frontDoor }}
  namespace: {{ $root.Values.namespace }}
  labels:
    app: {{ $e.frontDoor }}
  annotations:
    # A changed bootstrap must restart the proxy; Envoy reads it once.
    reloader.stakater.com/auto: "true"
spec:
  replicas: {{ $e.replicas | default 1 }}
  selector:
    matchLabels:
      app: {{ $e.frontDoor }}
  template:
    metadata:
      labels:
        app: {{ $e.frontDoor }}
        genara.io/business: "true"
    spec:
      serviceAccountName: {{ $e.frontDoor }}
      {{- if gt (int ($e.replicas | default 1)) 1 }}
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: kubernetes.io/hostname
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app: {{ $e.frontDoor }}
      {{- end }}
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: envoy
          image: {{ $e.image | quote }}
          imagePullPolicy: Always
          command: ["/usr/local/bin/envoy"]
          args:
            - "-c"
            - "/etc/envoy/envoy.yaml"
            - "--service-cluster"
            - {{ $e.frontDoor | quote }}
            - "--service-node"
            - {{ $e.frontDoor | quote }}
            - "-l"
            - "info"
          ports:
            - { name: http, containerPort: {{ $e.port }} }
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            runAsNonRoot: true
            capabilities:
              drop: ["ALL"]
          resources:
            requests: { cpu: 100m, memory: 64Mi }
            limits: { memory: 256Mi }
          readinessProbe:
            tcpSocket: { port: {{ $e.port }} }
            initialDelaySeconds: 5
            periodSeconds: 10
          livenessProbe:
            tcpSocket: { port: {{ $e.port }} }
            initialDelaySeconds: 15
            periodSeconds: 20
          volumeMounts:
            - { name: envoy-config, mountPath: /etc/envoy, readOnly: true }
            - { name: spiffe-workload-api, mountPath: /spiffe-workload-api, readOnly: true }
      volumes:
        - name: envoy-config
          configMap:
            name: {{ $e.frontDoor }}-envoy
        - name: spiffe-workload-api
          csi:
            driver: csi.spiffe.io
            readOnly: true
---
apiVersion: v1
kind: Service
metadata:
  name: {{ $e.frontDoor }}
  namespace: {{ $root.Values.namespace }}
spec:
  selector:
    app: {{ $e.frontDoor }}
  ports:
    - port: {{ $e.port }}
      targetPort: {{ $e.port }}
      protocol: TCP
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $e.frontDoor }}-envoy
  namespace: {{ $root.Values.namespace }}
data:
  envoy.yaml: |
    # Envoy refuses certificates over SDS without a node.
    node: { id: {{ $e.frontDoor }}, cluster: {{ $e.frontDoor }} }
    admin:
      address:
        socket_address: { address: 127.0.0.1, port_value: 9901 }
    overload_manager:
      refresh_interval: 0.25s
      resource_monitors:
        - name: "envoy.resource_monitors.global_downstream_max_connections"
          typed_config:
            "@type": type.googleapis.com/envoy.extensions.resource_monitors.downstream_connections.v3.DownstreamConnectionsConfig
            max_active_downstream_connections: {{ $e.maxDownstreamConnections }}
      actions:
        - name: "envoy.overload_actions.stop_accepting_connections"
          triggers:
            - name: "envoy.resource_monitors.global_downstream_max_connections"
              threshold:
                value: 1.0
    static_resources:
      listeners:
        - name: main
          address:
            socket_address: { address: 0.0.0.0, port_value: {{ $e.port }} }
          filter_chains:
            - filters:
                - name: envoy.filters.network.http_connection_manager
                  typed_config:
                    "@type": type.googleapis.com/envoy.extensions.filters.network.http_connection_manager.v3.HttpConnectionManager
                    stat_prefix: edge_proxy
                    codec_type: AUTO
                    upgrade_configs:
                      - upgrade_type: websocket
                    {{- if $e.trustedCidrs }}
                    original_ip_detection_extensions:
                      - name: envoy.http.original_ip_detection.xff
                        typed_config:
                          "@type": type.googleapis.com/envoy.extensions.http.original_ip_detection.xff.v3.XffConfig
                          xff_trusted_cidrs:
                            cidrs:
                              {{- range $cidr := $e.trustedCidrs }}
                              {{- $parts := splitList "/" $cidr }}
                              {{- if ne (len $parts) 2 }}
                              {{- fail (printf "edge.trustedCidrs: %q is not a CIDR (<net>/<len>)" $cidr) }}
                              {{- end }}
                              - address_prefix: {{ index $parts 0 | quote }}
                                prefix_len: {{ index $parts 1 | int }}
                              {{- end }}
                    {{- end }}
                    # Normalised BEFORE routing and authorization: the public/private decision is
                    # made on prefixes, and an un-normalised path would slip past it.
                    normalize_path: true
                    merge_slashes: true
                    {{- if $otlp }}
                    # Continues an incoming W3C traceparent. always_on: the collector decides what is
                    # kept; following the browser's sampled flag here drops traces of failed requests.
                    tracing:
                      provider:
                        name: envoy.tracers.opentelemetry
                        typed_config:
                          "@type": type.googleapis.com/envoy.config.trace.v3.OpenTelemetryConfig
                          service_name: {{ $e.frontDoor }}
                          http_service:
                            http_uri:
                              uri: {{ printf "%s/v1/traces" (trimSuffix "/" $otlp) | quote }}
                              cluster: otel_collector
                              timeout: 2s
                          sampler:
                            name: envoy.tracers.opentelemetry.samplers.always_on
                            typed_config:
                              "@type": type.googleapis.com/envoy.extensions.tracers.opentelemetry.samplers.v3.AlwaysOnSamplerConfig
                    {{- end }}
                    access_log:
                      - name: envoy.access_loggers.stdout
                        typed_config:
                          "@type": type.googleapis.com/envoy.extensions.access_loggers.stream.v3.StdoutAccessLog
                          log_format:
                            json_format:
                              time: "%START_TIME%"
                              method: "%REQ(:METHOD)%"
                              host: "%REQ(:AUTHORITY)%"
                              path: "%PATH(NQ)%"
                              status: "%RESPONSE_CODE%"
                              duration_ms: "%DURATION%"
                              peer: "%DOWNSTREAM_DIRECT_REMOTE_ADDRESS%"
                              xff: "%REQ(X-FORWARDED-FOR)%"
                              trace_id: "%TRACE_ID%"
                    route_config:
                      name: local_route
                      virtual_hosts:
                        - name: origin
                          domains: [{{ $host | quote }}{{ range $e.hosts | default list }}, {{ . | quote }}{{ end }}]
                          # Retries only what never reached the backend, so a POST is safe too; 5xx or
                          # reset would repeat requests the backend already got.
                          retry_policy:
                            retry_on: "connect-failure,reset-before-request"
                            num_retries: 2
                          routes:
                            {{- range $w := $roots }}
                            {{- if ne $w.name $e.catchAll }}
                            {{- range $p := (index $e.public $w.name | default list) }}
                            # Public: World may call it. No authorization, and a
                            # client bearer never travels on.
                            - match:
                                prefix: "/{{ $w.name }}{{ $p }}"
                              route:
                                cluster: backend_{{ $w.name }}
                                prefix_rewrite: {{ $p | quote }}
                              {{- if $withAuthz }}
                              typed_per_filter_config:
                                envoy.filters.http.ext_authz:
                                  "@type": type.googleapis.com/envoy.extensions.filters.http.ext_authz.v3.ExtAuthzPerRoute
                                  disabled: true
                              {{- end }}
                              request_headers_to_remove: [authorization]
                            {{- end }}
                            {{- if $withAuthz }}
                            {{- range $c := (index ($e.cookiePrefixes | default dict) $w.name | default list) }}
                            # Authorized, but the cookie stays: the backend is keyed on the session,
                            # which the minted bearer does not carry. Before the prefix route below.
                            - match:
                                prefix: "/{{ $w.name }}/{{ $c }}"
                              route:
                                cluster: backend_{{ $w.name }}
                                prefix_rewrite: "/{{ $c }}"
                            {{- end }}
                            {{- end }}
                            - match:
                                prefix: "/{{ $w.name }}"
                              {{- if $withAuthz }}
                              route:
                                cluster: backend_{{ $w.name }}
                                regex_rewrite:
                                  pattern:
                                    regex: "^/{{ $w.name }}/?"
                                  substitution: "/"
                              # The authorizer has read the cookie; the backend gets the bearer it minted.
                              request_headers_to_remove: [cookie]
                              {{- else }}
                              # No authorization plugin in this stack: refuse rather than expose.
                              direct_response:
                                status: 403
                                body:
                                  inline_string: "no authorization plugin configured for this route"
                              {{- end }}
                            {{- end }}
                            {{- end }}
                            {{- range $w := $roots }}
                            {{- if eq $w.name $e.catchAll }}
                            # The catch-all workload: served at / as it is, public like a static
                            # frontend is; a client bearer is stripped because nothing overrides it here.
                            - match:
                                prefix: "/"
                              route:
                                cluster: backend_{{ $w.name }}
                              {{- if $withAuthz }}
                              typed_per_filter_config:
                                envoy.filters.http.ext_authz:
                                  "@type": type.googleapis.com/envoy.extensions.filters.http.ext_authz.v3.ExtAuthzPerRoute
                                  disabled: true
                              {{- end }}
                              request_headers_to_remove: [authorization]
                            {{- end }}
                            {{- end }}
                    http_filters:
                      {{- if $withAuthz }}
                      - name: envoy.filters.http.ext_authz
                        typed_config:
                          "@type": type.googleapis.com/envoy.extensions.filters.http.ext_authz.v3.ExtAuthz
                          transport_api_version: V3
                          failure_mode_allow: false
                          # An authorizer failure answers 503, not 403: a 403 reads as a rejected session,
                          # and the frontend drops the cookie and sends the user back to the login.
                          status_on_error:
                            code: ServiceUnavailable
                          allowed_headers:
                            patterns:
                              - exact: cookie
                                ignore_case: true
                              - exact: authorization
                                ignore_case: true
                          http_service:
                            server_uri:
                              uri: {{ $authzHost }}:{{ $authz.port }}
                              cluster: authorizer
                              timeout: 2s
                            path_prefix: {{ $authz.path | default "/authz" | quote }}
                            authorization_response:
                              # "Existing headers will be overridden": a client bearer never reaches
                              # a backend unless the authorizer let it through.
                              allowed_upstream_headers:
                                patterns:
                                  - exact: authorization
                                    ignore_case: true
                      {{- end }}
                      - name: envoy.filters.http.router
                        typed_config:
                          "@type": type.googleapis.com/envoy.extensions.filters.http.router.v3.Router
      clusters:
        {{- if $otlp }}
        # Plain HTTP: the platform collector serves OTLP without TLS; the namespace label
        # genara.io/otlp-client admits this namespace on its side.
        - name: otel_collector
          connect_timeout: 2s
          type: STRICT_DNS
          lb_policy: ROUND_ROBIN
          load_assignment:
            cluster_name: otel_collector
            endpoints:
              - lb_endpoints:
                  - endpoint:
                      address:
                        socket_address:
                          address: {{ $otlpHost }}
                          port_value: {{ $otlpPort }}
        {{- end }}
        {{- $mtls := $e.mtlsBackends | default list }}
        {{- if or $withAuthz $mtls }}
        - name: spire_agent
          connect_timeout: 1s
          type: STATIC
          typed_extension_protocol_options:
            envoy.extensions.upstreams.http.v3.HttpProtocolOptions:
              "@type": type.googleapis.com/envoy.extensions.upstreams.http.v3.HttpProtocolOptions
              explicit_http_config:
                http2_protocol_options: {}
          load_assignment:
            cluster_name: spire_agent
            endpoints:
              - lb_endpoints:
                  - endpoint:
                      address:
                        pipe: { path: /spiffe-workload-api/agent.sock }
        {{- end }}
        {{- if $withAuthz }}
        - name: authorizer
          connect_timeout: 2s
          type: STRICT_DNS
          lb_policy: ROUND_ROBIN
          load_assignment:
            cluster_name: authorizer
            endpoints:
              - lb_endpoints:
                  - endpoint:
                      address:
                        socket_address:
                          address: {{ $authzHost }}
                          port_value: {{ $authz.port }}
          {{- if $authzSpiffe }}
          # mTLS with the front door's own SVID: the authorizer reads the peer as the actor.
          transport_socket:
            name: envoy.transport_sockets.tls
            typed_config:
              "@type": type.googleapis.com/envoy.extensions.transport_sockets.tls.v3.UpstreamTlsContext
              common_tls_context:
                tls_certificate_sds_secret_configs:
                  - name: "spiffe://{{ $root.Values.trustDomain }}/ns/{{ $root.Values.namespace }}/sa/{{ $e.frontDoor }}"
                    sds_config:
                      resource_api_version: V3
                      api_config_source:
                        api_type: GRPC
                        transport_api_version: V3
                        grpc_services:
                          - envoy_grpc: { cluster_name: spire_agent }
                combined_validation_context:
                  default_validation_context:
                    match_typed_subject_alt_names:
                      - san_type: URI
                        matcher:
                          exact: {{ $authzSpiffe | quote }}
                  validation_context_sds_secret_config:
                    name: "spiffe://{{ $root.Values.trustDomain }}"
                    sds_config:
                      resource_api_version: V3
                      api_config_source:
                        api_type: GRPC
                        transport_api_version: V3
                        grpc_services:
                          - envoy_grpc: { cluster_name: spire_agent }
          {{- end }}
        {{- end }}
        {{- range $w := $roots }}
        {{- if not (has $w.name $mtls) }}
        # Plain HTTP to the workload's Service, with no peer binding: Cilium's mutual auth is off.
        {{- end }}
        - name: backend_{{ $w.name }}
          connect_timeout: 2s
          type: STRICT_DNS
          lb_policy: ROUND_ROBIN
          load_assignment:
            cluster_name: backend_{{ $w.name }}
            endpoints:
              - lb_endpoints:
                  - endpoint:
                      address:
                        socket_address:
                          address: {{ $w.name }}.{{ $root.Values.namespace }}.svc.cluster.local
                          port_value: {{ $w.port }}
          {{- if has $w.name $mtls }}
          # mTLS: the workload reads the peer as the front door, and only this workload's identity is accepted.
          transport_socket:
            name: envoy.transport_sockets.tls
            typed_config:
              "@type": type.googleapis.com/envoy.extensions.transport_sockets.tls.v3.UpstreamTlsContext
              common_tls_context:
                tls_certificate_sds_secret_configs:
                  - name: "spiffe://{{ $root.Values.trustDomain }}/ns/{{ $root.Values.namespace }}/sa/{{ $e.frontDoor }}"
                    sds_config:
                      resource_api_version: V3
                      api_config_source:
                        api_type: GRPC
                        transport_api_version: V3
                        grpc_services:
                          - envoy_grpc: { cluster_name: spire_agent }
                combined_validation_context:
                  default_validation_context:
                    match_typed_subject_alt_names:
                      - san_type: URI
                        matcher:
                          exact: "spiffe://{{ $root.Values.trustDomain }}/ns/{{ $root.Values.namespace }}/sa/{{ $w.name }}"
                  validation_context_sds_secret_config:
                    name: "spiffe://{{ $root.Values.trustDomain }}"
                    sds_config:
                      resource_api_version: V3
                      api_config_source:
                        api_type: GRPC
                        transport_api_version: V3
                        grpc_services:
                          - envoy_grpc: { cluster_name: spire_agent }
          {{- end }}
        {{- end }}
{{- if $otlp }}
---
# The collector's namespace is fail-closed on our side too: without this egress the spans are
# dropped silently. Additive to the front door's own policy; any pod there on the OTLP port.
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: {{ $e.frontDoor }}-otlp
  namespace: {{ $root.Values.namespace }}
spec:
  endpointSelector:
    matchLabels:
      app: {{ $e.frontDoor }}
  egress:
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: {{ $otlpNamespace }}
      toPorts:
        - ports:
            - { port: "{{ $otlpPort }}", protocol: TCP }
{{- end }}
{{- end }}
`;
