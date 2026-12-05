import type { RequestHandler } from './$types';

/** Liveness probe for the container healthcheck. No data, no auth. REQ-000. */
export const GET: RequestHandler = () =>
	new Response('ok', { headers: { 'content-type': 'text/plain' } });
