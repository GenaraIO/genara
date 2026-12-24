# Benchmark base: node 22 via nvm v0.40.2 (as Harbor's adapters install it) plus bun 1.5.0 and the tools the adapters check for.
FROM node:22.22.0-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends curl git ripgrep xz-utils procps coreutils unzip && rm -rf /var/lib/apt/lists/*
SHELL ["/bin/bash", "-c"]
RUN curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.2/install.sh | env -u NODE_VERSION bash && . ~/.nvm/nvm.sh && nvm install 22.22.0 && nvm alias default 22.22.0
RUN curl -fsSL https://bun.sh/install | bash -s bun-v1.5.0 && ln -s /root/.bun/bin/bun /usr/local/bin/bun
RUN mkdir -p /app
WORKDIR /app
