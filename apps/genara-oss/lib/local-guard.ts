import {
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  originValidationResponse,
} from '@modelcontextprotocol/server';

// Extra host names for a program reached through a tunnel or proxy, e.g. GENARA_ALLOWED_HOSTS=genara.internal,[fd00::1].
export function readExtraHosts(raw = process.env.GENARA_ALLOWED_HOSTS ?? ''): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '');
}

/** DNS-rebinding guard: Host and Origin must name this machine, so no web page can reach the routes through the browser. */
export function checkLocalRequest(request: Request): Response | undefined {
  const extra = readExtraHosts();
  return (
    hostHeaderValidationResponse(request, [...localhostAllowedHostnames(), ...extra]) ??
    originValidationResponse(request, [...localhostAllowedOrigins(), ...extra])
  );
}
