#!/bin/bash
# Oracle: the reference server behind start.sh and one passing unit test behind test.sh.
cp /solution/server.ts /app/server.ts
echo 0 > /app/level
printf '#!/bin/bash\nexec bun server.ts\n' > /app/start.sh
printf '#!/bin/bash\nexec bun test oracle.test.ts\n' > /app/test.sh
chmod +x /app/start.sh /app/test.sh
printf "import { test, expect } from 'bun:test';\ntest('ok', () => expect(1).toBe(1));\n" > /app/oracle.test.ts
