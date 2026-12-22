# Integration rules

Applies to every call to a service this project does not own: payment, mail, messaging, maps, an ERP or CRM, another team's API, a webhook sender or receiver. Design in `docs/integrations/<service>.md` (architect), build in `backend/internal/<module>/` behind an interface (backend), prove in tests and live verification (QA).

1. **Contract first.** The card names the base URL env var, auth method, endpoints used, request and response shapes, error shapes, quota and rate limit, pagination, idempotency support, sandbox URL, and the documentation URL with the date it was read. Unknown is `TBD-critical` and blocks the build.
2. **Timeouts on every call.** Connect and total timeout set explicitly. Never the client default.
3. **Bounded retries.** Retry only idempotent requests and only on network errors, 429 and 5xx. Exponential backoff with jitter, at most the number of attempts on the card, honour `Retry-After`. Never retry a 4xx other than 429.
4. **Rate limit below the quota.** A token bucket per service at no more than 80% of the provider's documented limit.
5. **Idempotency for writes.** Every write sends an idempotency key derived from the business operation (for example `order:{id}:charge`), stored with the result, so a replay returns the first result and never repeats the side effect. If the provider has no idempotency support, the card says how duplicates are prevented on our side.
6. **Circuit breaker.** After N consecutive failures (on the card), stop calling for a cool-down period and fail fast with a clear error. One trial call closes it.
7. **Audit every write.** One row per outbound write: time, operation, idempotency key, status, provider reference, actor. No secrets and no full personal data in the row.
8. **Secrets** in env vars listed in `.env.example` by name only. Never in code, logs, fixtures or reports.
9. **A fake for tests.** Tests and live verification run against a fake or the sandbox, selected by env var. The fake can return 429, 5xx and timeouts on demand, so the retry, breaker and idempotency paths are tested.
10. **Inbound webhooks** verify the signature, reject replays older than the provider's window, and are idempotent on the event id.

QA proves rules 3 to 6 with tests that drive the fake into 429, 5xx and timeouts, and a duplicate write that produces one side effect.
