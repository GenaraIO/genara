import { connection } from "next/server";
import { serializePublicEnv } from "@/config/runtimeEnv";
import { requestNonce } from "@/config/requestNonce";

// Server component on purpose: must render before the bundle so window.__ENV__ exists at eval.
export async function RuntimeEnvScript() {
  // Opts out of static prerendering: otherwise the values are frozen into the HTML at build time.
  await connection();
  return (
    <script
      nonce={await requestNonce()}
      dangerouslySetInnerHTML={{ __html: `window.__ENV__=${serializePublicEnv()}` }}
    />
  );
}
