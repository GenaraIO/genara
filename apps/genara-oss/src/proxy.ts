import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// One nonce per page view: Next reads it from the request CSP and stamps its own inline scripts.
export function contentSecurityPolicy(
  nonce: string,
  allowEval = process.env.NODE_ENV === "development",
) {
  const scriptSrc = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${allowEval ? " 'unsafe-eval'" : ""}`;
  return `${scriptSrc}; frame-ancestors 'none'`;
}

function pass(request: NextRequest, allowEval?: boolean) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, allowEval);
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

function isMockPath(pathname: string): boolean {
  return ["/mock", "/mock-api"].some((root) => pathname === root || pathname.startsWith(`${root}/`));
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // The plugin studio PoC runs plugin code via Function(); eval only here (Betreiber 2026-10-24, web-frontend#85).
  if (pathname.startsWith("/poc/")) return pass(request, true);
  // The mock API exists for `bun run dev:mock`; a production build has none (GENA-91).
  if (isMockPath(pathname) && process.env.NODE_ENV === "production") {
    return new NextResponse(null, { status: 404 });
  }
  return pass(request);
}

export const config = {
  matcher: ["/((?!_next|favicon.ico|robots.txt|assets|public).*)"],
};
