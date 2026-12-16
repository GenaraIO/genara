import { hasMessage, translate, type MessageKey } from '@/i18n';

// Codes and phrases from the IANA HTTP Status Code Registry, read 2026-08-17.
export type HttpStatusTone =
  | 'info'
  | 'success'
  | 'redirect'
  | 'clientError'
  | 'serverError';

export interface HttpStatusToneStyle {
  label: string;
  colorVar: string;
}

const toneStyle = (tone: HttpStatusTone, colorVar: string): HttpStatusToneStyle => ({
  colorVar,
  get label() {
    return translate('http', `tone.${tone}`);
  },
});

export const HTTP_STATUS_TONES: Record<HttpStatusTone, HttpStatusToneStyle> = {
  info: toneStyle('info', '--color-blue'),
  success: toneStyle('success', '--color-success'),
  redirect: toneStyle('redirect', '--color-cyan'),
  clientError: toneStyle('clientError', '--color-amber'),
  serverError: toneStyle('serverError', '--destructive'),
};

export interface HttpStatus {
  code: number;
  label: string;
  description: string;
  tone: HttpStatusTone;
}

const REGISTERED: readonly HttpStatus[] = [
  { code: 100, label: 'Continue', description: 'Send the rest of the request body', tone: 'info' },
  { code: 101, label: 'Switching Protocols', description: 'Upgrading to another protocol', tone: 'info' },
  { code: 102, label: 'Processing', description: 'Still working — no response yet', tone: 'info' },
  { code: 103, label: 'Early Hints', description: 'Preload hints before the real response', tone: 'info' },
  { code: 104, label: 'Upload Resumption Supported', description: 'The server can resume this upload', tone: 'info' },

  { code: 200, label: 'OK', description: 'The standard success response', tone: 'success' },
  { code: 201, label: 'Created', description: 'A new resource was created', tone: 'success' },
  { code: 202, label: 'Accepted', description: 'Queued — processed asynchronously', tone: 'success' },
  { code: 203, label: 'Non-Authoritative Information', description: 'Success, but from a proxy copy', tone: 'success' },
  { code: 204, label: 'No Content', description: 'Success with an empty body', tone: 'success' },
  { code: 205, label: 'Reset Content', description: 'Success — clear the form', tone: 'success' },
  { code: 206, label: 'Partial Content', description: 'Only the requested byte range', tone: 'success' },
  { code: 207, label: 'Multi-Status', description: 'One status per item in the body', tone: 'success' },
  { code: 208, label: 'Already Reported', description: 'Members already listed earlier', tone: 'success' },
  { code: 226, label: 'IM Used', description: 'The body is a delta, not the whole resource', tone: 'success' },

  { code: 300, label: 'Multiple Choices', description: 'Several representations to pick from', tone: 'redirect' },
  { code: 301, label: 'Moved Permanently', description: 'Use the new URL from now on', tone: 'redirect' },
  { code: 302, label: 'Found', description: 'Temporarily somewhere else', tone: 'redirect' },
  { code: 303, label: 'See Other', description: 'Fetch the result with GET', tone: 'redirect' },
  { code: 304, label: 'Not Modified', description: 'The cached copy is still good', tone: 'redirect' },
  { code: 305, label: 'Use Proxy', description: 'Deprecated — go through a proxy', tone: 'redirect' },
  { code: 307, label: 'Temporary Redirect', description: 'Retry elsewhere, same method', tone: 'redirect' },
  { code: 308, label: 'Permanent Redirect', description: 'Use the new URL, same method', tone: 'redirect' },

  { code: 400, label: 'Bad Request', description: "Malformed request the server won't parse", tone: 'clientError' },
  { code: 401, label: 'Unauthorized', description: 'Missing or invalid credentials', tone: 'clientError' },
  { code: 402, label: 'Payment Required', description: 'Reserved for paid access', tone: 'clientError' },
  { code: 403, label: 'Forbidden', description: 'Authenticated but not allowed', tone: 'clientError' },
  { code: 404, label: 'Not Found', description: 'No resource under this path', tone: 'clientError' },
  { code: 405, label: 'Method Not Allowed', description: 'Wrong verb for this route', tone: 'clientError' },
  { code: 406, label: 'Not Acceptable', description: 'No representation the client accepts', tone: 'clientError' },
  { code: 407, label: 'Proxy Authentication Required', description: 'The proxy wants credentials', tone: 'clientError' },
  { code: 408, label: 'Request Timeout', description: 'The client took too long to send', tone: 'clientError' },
  { code: 409, label: 'Conflict', description: 'Clashes with the current state', tone: 'clientError' },
  { code: 410, label: 'Gone', description: 'Deleted for good', tone: 'clientError' },
  { code: 411, label: 'Length Required', description: 'Content-Length is missing', tone: 'clientError' },
  { code: 412, label: 'Precondition Failed', description: "A conditional header didn't hold", tone: 'clientError' },
  { code: 413, label: 'Content Too Large', description: 'The body exceeds the limit', tone: 'clientError' },
  { code: 414, label: 'URI Too Long', description: 'The URL exceeds the limit', tone: 'clientError' },
  { code: 415, label: 'Unsupported Media Type', description: "The content type isn't accepted", tone: 'clientError' },
  { code: 416, label: 'Range Not Satisfiable', description: "The requested range doesn't exist", tone: 'clientError' },
  { code: 417, label: 'Expectation Failed', description: "The Expect header can't be met", tone: 'clientError' },
  { code: 421, label: 'Misdirected Request', description: "This server can't answer for that host", tone: 'clientError' },
  { code: 422, label: 'Unprocessable Content', description: 'Well-formed but semantically invalid', tone: 'clientError' },
  { code: 423, label: 'Locked', description: 'The resource is locked', tone: 'clientError' },
  { code: 424, label: 'Failed Dependency', description: 'An earlier request in the chain failed', tone: 'clientError' },
  { code: 425, label: 'Too Early', description: 'Replay risk — retry later', tone: 'clientError' },
  { code: 426, label: 'Upgrade Required', description: 'Switch protocol to continue', tone: 'clientError' },
  { code: 428, label: 'Precondition Required', description: 'Send a conditional header', tone: 'clientError' },
  { code: 429, label: 'Too Many Requests', description: 'Rate limit hit — slow down', tone: 'clientError' },
  { code: 431, label: 'Request Header Fields Too Large', description: 'The headers exceed the limit', tone: 'clientError' },
  { code: 451, label: 'Unavailable For Legal Reasons', description: 'Blocked by a legal demand', tone: 'clientError' },

  { code: 500, label: 'Internal Server Error', description: 'Unhandled failure on the server', tone: 'serverError' },
  { code: 501, label: 'Not Implemented', description: "The server doesn't support this method", tone: 'serverError' },
  { code: 502, label: 'Bad Gateway', description: 'An upstream server answered badly', tone: 'serverError' },
  { code: 503, label: 'Service Unavailable', description: 'Down or overloaded — try later', tone: 'serverError' },
  { code: 504, label: 'Gateway Timeout', description: "An upstream server didn't answer in time", tone: 'serverError' },
  { code: 505, label: 'HTTP Version Not Supported', description: "This HTTP version isn't served", tone: 'serverError' },
  { code: 506, label: 'Variant Also Negotiates', description: 'Content negotiation is misconfigured', tone: 'serverError' },
  { code: 507, label: 'Insufficient Storage', description: 'No room left to store the result', tone: 'serverError' },
  { code: 508, label: 'Loop Detected', description: 'The request loops on itself', tone: 'serverError' },
  { code: 510, label: 'Not Extended', description: 'Further extensions are required', tone: 'serverError' },
  { code: 511, label: 'Network Authentication Required', description: 'Log in to the network first', tone: 'serverError' },
];

// The reason phrase stays the registry's English; the explanation follows the reader's language.
export const HTTP_STATUS_CODES: readonly HttpStatus[] = REGISTERED.map(
  ({ code, label, description, tone }) => ({
    code,
    label,
    tone,
    get description() {
      const key = `status.${code}`;
      return hasMessage('http', key) ? translate('http', key as MessageKey<'http'>) : description;
    },
  }),
);

const BY_CODE = new Map(
  HTTP_STATUS_CODES.map((status) => [status.code, status]),
);

export const httpStatus = (code: number): HttpStatus | undefined =>
  BY_CODE.get(code);

const TONE_BY_CLASS: Record<number, HttpStatusTone> = {
  1: 'info',
  2: 'success',
  3: 'redirect',
  4: 'clientError',
  5: 'serverError',
};

// Also answers for unregistered codes (100-599 is what the schema accepts), so a badge never goes blank.
export const httpStatusTone = (code: number): HttpStatusTone | undefined =>
  TONE_BY_CLASS[Math.floor(code / 100)];

export const httpStatusColorVar = (code: number): string | undefined => {
  const tone = httpStatusTone(code);
  return tone && HTTP_STATUS_TONES[tone].colorVar;
};

// Success and error codes first: 1xx and 3xx are rarely declared on an endpoint by hand.
const CLASS_RANK: Record<number, number> = { 2: 0, 4: 1, 5: 2, 3: 3, 1: 4 };

const byRelevance = (a: HttpStatus, b: HttpStatus) =>
  CLASS_RANK[Math.floor(a.code / 100)] - CLASS_RANK[Math.floor(b.code / 100)] ||
  a.code - b.code;

export const searchHttpStatus = (
  query: string,
  taken: ReadonlySet<number> = new Set(),
): HttpStatus[] => {
  const needle = query.trim().toLowerCase();
  const open = HTTP_STATUS_CODES.filter((status) => !taken.has(status.code));
  const matches = needle
    ? open.filter(
        (status) =>
          String(status.code).includes(needle) ||
          status.label.toLowerCase().includes(needle) ||
          status.description.toLowerCase().includes(needle),
      )
    : open;
  return [...matches].sort(byRelevance);
};
