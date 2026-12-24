# One image for every harness (2026-12-14). Versions live only here; bench.py reads them from the labels.
# Run with skip_install=true (Pi); Harbor skips the Claude Code install when the version matches. Hermes left on 2026-12-22.
FROM genara-bench-base:2
ARG CLAUDE_CODE=2.1.345
ARG PI=0.85.1
ARG PI_MCP_ADAPTER=2.34.0
RUN apt-get update && apt-get install -y --no-install-recommends python3-pytest && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://downloads.claude.ai/claude-code-releases/bootstrap.sh | bash -s -- $CLAUDE_CODE && echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
ENV PATH=/root/.local/bin:$PATH
RUN . ~/.nvm/nvm.sh && npm install -g --ignore-scripts @earendil-works/pi-coding-agent@$PI && npm install --prefix /tmp/harbor-pi-mcp-adapter --ignore-scripts pi-mcp-adapter@$PI_MCP_ADAPTER
# The check uses its own bun copy, so an agent that deletes its bun cannot break scoring.
# Ollama 0.40 sometimes answers with thinking only or a tool-call parser error, and Pi stops; this extension asks it to go on, at most 3 times (2026-12-23).
# Harbor's Pi runs with PI_CODING_AGENT_DIR=/tmp/harbor-pi-agent and loads extensions/ from there.
COPY continue-empty-turn.ts /tmp/harbor-pi-agent/extensions/continue-empty-turn.ts
RUN mkdir -p /opt/score/bin && cp /root/.bun/bin/bun /opt/score/bin/bun
RUN claude --version | grep -qF "$CLAUDE_CODE" && . ~/.nvm/nvm.sh && pi --version | grep -qF "$PI" && /opt/score/bin/bun --version && python3 -m pytest --version
LABEL genara.bench.claude-code=$CLAUDE_CODE genara.bench.pi=$PI genara.bench.pi-mcp-adapter=$PI_MCP_ADAPTER genara.bench.pi-nudge=3+parse-error
