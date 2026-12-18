import { getPublicEnv } from "@/config/runtimeEnv";

// Own module so `process.exit` is never bundled into the Edge runtime.
export function assertRuntimeEnv() {
  try {
    getPublicEnv();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
