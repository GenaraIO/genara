import { headers } from "next/headers";

// Raw inline scripts are not stamped by Next; they take the nonce src/proxy.ts put on the request.
export async function requestNonce(): Promise<string | undefined> {
  return (await headers()).get("x-nonce") ?? undefined;
}
