import createClient from 'openapi-fetch';
import type { paths } from './schema.d.ts';

export type Fetch = typeof fetch;

/**
 * Build an API client. Pass SvelteKit's `fetch` from `load` so SSR forwards cookies and relative URLs.
 * Only repositories import this module.
 */
export function createApi(baseUrl: string, fetchImpl: Fetch = fetch) {
	return createClient<paths>({ baseUrl, fetch: fetchImpl });
}

export type Api = ReturnType<typeof createApi>;
