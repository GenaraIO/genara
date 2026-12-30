#!/bin/bash
# Hidden check (run contract v3): runs the agent's start.sh, the pytest acceptance file over HTTP, then its test.sh.
# Installs, builds and migrates nothing itself. Writes /logs/verifier/reward.json and /app/task/FEEDBACK.md.
set -u
# /tests/suite holds "<suite> <expected checks> <probe path>" (suite: acceptance or change); the step's tests/ folder supplies it.
# A chain of changes adds "<checks of this change>", to count those apart from the older ones.
read -r SUITE EXPECTED PROBE NEW < /tests/suite
V=/logs/verifier
mkdir -p $V
rm -rf /tmp/score /tmp/score-db /tmp/u && mkdir -p /tmp/score /tmp/score-db /tmp/u
tar -C /app --exclude=node_modules --exclude=dist --exclude=./data --exclude=./task --exclude='*.tsbuildinfo' -cf - . | tar -C /tmp/score -xf -
cd /tmp/score
export CI=1
# The check uses its own bun copy: an agent that deleted its bun must not break the check.
[ -x /opt/score/bin/bun ] && export PATH=/opt/score/bin:$PATH
START=0; [ -f start.sh ] && START=1
TEST=0; [ -f test.sh ] && TEST=1
# A port the agent never used: a server it left running must not answer the check.
PORT=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
UP=0
if [ $START = 1 ]; then
  # Own process group, so the kill below also ends the server that start.sh started.
  set -m
  PORT=$PORT DATABASE_URL=file:/tmp/score-db/app.db bash ./start.sh > $V/server.log 2>&1 &
  SERVER=$!
  set +m
  for _ in $(seq 1 600); do
    if curl -s -o /dev/null http://127.0.0.1:$PORT$PROBE; then UP=1; break; fi
    kill -0 $SERVER 2>/dev/null || break
    sleep 1
  done
else
  echo "start.sh missing in the project root" > $V/server.log
fi
ACC_EXIT=-1
if [ $UP = 1 ]; then
  BASE_URL=http://127.0.0.1:$PORT timeout 900 python3 -m pytest -q -p no:cacheprovider --junitxml=$V/junit.xml /tests/test_${SUITE}.py > $V/acceptance.log 2>&1; ACC_EXIT=$?
else
  echo "server did not answer on $PROBE" > $V/acceptance.log
fi
[ $START = 1 ] && { kill -- -$SERVER 2>/dev/null; sleep 2; kill -9 -- -$SERVER 2>/dev/null; }
UNIT=127
if [ $TEST = 1 ]; then
  DATABASE_URL=file:/tmp/u/u.db timeout 600 bash ./test.sh > $V/unit.log 2>&1; UNIT=$?
else
  echo "test.sh missing in the project root" > $V/unit.log
fi
python3 /tests/report.py "$EXPECTED" "$START" "$TEST" "$UP" "$UNIT" $NEW
# The next step's agent must not find the hidden checks (2026-12-14).
rm -rf /tests
exit 0
