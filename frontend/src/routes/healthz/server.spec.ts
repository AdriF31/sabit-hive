import { describe, expect, it } from 'vitest';
import { GET } from './+server';

describe('GET /healthz (REQ-000)', () => {
	it('answers 200 ok', async () => {
		const res = await GET({} as Parameters<typeof GET>[0]);
		expect(res.status).toBe(200);
		expect(await res.text()).toBe('ok');
	});
});
