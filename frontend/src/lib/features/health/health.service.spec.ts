import { describe, expect, it } from 'vitest';
import { AppError } from '#lib/shared/errors.ts';
import { createHealthService } from './health.service';

describe('health service (REQ-000)', () => {
	it('reports up when the repository says ok', async () => {
		const svc = createHealthService({ get: () => Promise.resolve({ ok: true }) });
		expect(await svc.isUp()).toBe(true);
	});

	it('reports down on a network error', async () => {
		const svc = createHealthService({
			get: () => Promise.reject(new AppError('network', 'offline'))
		});
		expect(await svc.isUp()).toBe(false);
	});

	it('rethrows other errors', async () => {
		const svc = createHealthService({
			get: () => Promise.reject(new AppError('server', 'boom', 500))
		});
		await expect(svc.isUp()).rejects.toThrow('boom');
	});
});
