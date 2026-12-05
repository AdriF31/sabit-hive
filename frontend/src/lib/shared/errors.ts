export type AppErrorKind =
	'network' | 'validation' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'server';

/** The only error type the UI layer handles. Repositories convert transport errors into it. */
export class AppError extends Error {
	readonly kind: AppErrorKind;
	readonly status?: number;

	constructor(kind: AppErrorKind, message: string, status?: number) {
		super(message);
		this.name = 'AppError';
		this.kind = kind;
		this.status = status;
	}
}

export function kindFromStatus(status: number): AppErrorKind {
	if (status === 401) return 'unauthorized';
	if (status === 403) return 'forbidden';
	if (status === 404) return 'not_found';
	if (status === 409) return 'conflict';
	if (status === 400 || status === 422) return 'validation';
	return 'server';
}
