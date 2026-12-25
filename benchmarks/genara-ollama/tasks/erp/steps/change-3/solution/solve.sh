#!/bin/bash
# Oracle: the reference server of the change step already holds these rules behind LEVEL.
sed -i 's/^const LEVEL = .*/const LEVEL = 4;/' /app/server.ts
