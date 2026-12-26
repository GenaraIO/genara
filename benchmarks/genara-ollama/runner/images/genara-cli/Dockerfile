# genara-bench:15 plus the Genara CLI under /opt/genara (2026-12-21: CLI instead of the MCP server).
# Not on the agent's PATH: only the Genara arm mounts sandbox/genara as /usr/local/bin/genara. Fill ctx/ with pack.sh.
FROM node:24.21.0-bookworm-slim AS node24
FROM genara-bench:15
ARG GENARA_OSS_COMMIT
COPY --from=node24 /usr/local/bin/node /opt/genara/node/bin/node
COPY ctx/package.json /opt/genara/package.json
COPY ctx/pkgs /opt/genara/pkgs
COPY ctx/plugins /opt/genara/plugins
# The Genara arm sets task.toml skills_dir to this folder; Harbor copies it into the agent's skills.
COPY ctx/skills /opt/genara/skills
# npm of the image's node 22 installs; the CLI runs on node 24 (engines >=24), which only the wrapper puts first.
RUN cd /opt/genara && npm install --no-audit --no-fund --omit=dev && mkdir bin && ln -s /opt/genara/node_modules/.bin/genara* bin/
# Plugins come from /opt/genara/plugins only: the registry stays off, the local plugin row sits in the image's database.
# The probe pulls once in a database of its own, so the agent's database holds no project.
RUN export PATH=/opt/genara/node/bin:/opt/genara/bin:$PATH GENARA_REGISTRY_URL= && \
    register='{"method":"POST","segments":["local","plugins"],"body":{"path":"/opt/genara/plugins"}}' && \
    echo "$register" | genara studio api | grep -q '"status":201' && \
    mkdir -p /tmp/probe && cd /tmp/probe && export GENARA_DATA_DIR=/tmp/probe/data GENARA_HOME=/tmp/probe/home && \
    echo "$register" | genara studio api | grep -q '"status":201' && genara init probe --json > /dev/null && \
    genara install genara/nestjs --yes --json > /dev/null && \
    genara model services create --name books --base-url /books --json > /dev/null && \
    genara pull --json > /dev/null && test -f services/books/src/books/books.service.ts && cd / && rm -rf /tmp/probe
LABEL genara.bench.genara-oss=$GENARA_OSS_COMMIT
