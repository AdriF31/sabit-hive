import type { HealthRepository } from './health.repository';
import { AppError } from '#lib/shared/errors.ts';

/** Plain TypeScript. No Svelte imports, so it runs in Node tests. */
export function createHealthService(repo: HealthRepository) {
	return {
		async isUp(): Promise<boolean> {
			try {
				return (await repo.get()).ok;
			} catch (e) {
				if (e instanceof AppError && e.kind === 'network') return false;
				throw e;
			}
		}
	};
}
