import type { MockRequest, MockResponse } from '@/mock/server/handle';

export type ApiRequest = MockRequest;
export type ApiResponse = MockResponse;

export const ok = (body?: unknown): ApiResponse => ({ status: body === undefined ? 204 : 200, body });
export const created = (body: unknown): ApiResponse => ({ status: 201, body });
export const notFound = (code: string): ApiResponse => ({ status: 404, body: { code } });
export const refused = (field: string, code: string): ApiResponse => ({ status: 400, body: { statusCode: 400, code: 'ERR_VALIDATION', details: [{ field, code }] } });
export const conflict = (field: string, code: string, params?: Record<string, unknown>): ApiResponse => ({ status: 409, body: { details: [{ field, code, ...(params ? { params } : {}) }] } });

// A route no module answers yet: said plainly, never faked with sample data.
export const notAvailable = (): ApiResponse => ({ status: 501, body: { code: 'ERR_NOT_AVAILABLE' } });

export const readString = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
