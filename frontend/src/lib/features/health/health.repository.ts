import type { Api } from '#lib/api/client.ts';
import { AppError, kindFromStatus } from '#lib/shared/errors.ts';
import type { HealthStatus } from './types';

export interface HealthRepository {
	get(): Promise<HealthStatus>;
}

/** operationId: getHealth (REQ-000) */
export function createHealthRepository(api: Api): HealthRepository {
	return {
		async get() {
			let result;
			try {
				result = await api.GET('/v1/health');
			} catch {
				throw new AppError('network', 'Cannot reach the server');
			}
			if (result.error || !result.data) {
				const status = result.response.status;
				throw new AppError(kindFromStatus(status), 'Health check failed', status);
			}
			return { ok: result.data.status === 'ok' };
		}
	};
}
