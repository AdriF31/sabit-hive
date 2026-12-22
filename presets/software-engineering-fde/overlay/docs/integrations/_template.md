# Integration: <service>

Read `.agents/docs/integrations.md`. Every section is required; unknown is `TBD-critical` and blocks the build.

## Contract
- Documentation: <URL>, read YYYY-MM-DD
- Base URL env var: `SERVICE_BASE_URL`; sandbox: <URL or none>
- Auth: <method>, secret env vars: `SERVICE_API_KEY`
- Endpoints used: <method path: purpose>
- Error shapes: <...>

## Limits
- Rate limit / quota: <documented limit>; our bucket: <<= 80%>
- Timeouts: connect <ms>, total <ms>
- Retries: <max attempts>, on network errors, 429, 5xx; backoff <base> with jitter; honours Retry-After

## Idempotency
Key format: `<operation>:<id>`. Provider support: <yes, header X / no: how duplicates are prevented>.

## Circuit breaker
Open after <N> consecutive failures, cool-down <seconds>, one trial call.

## Audit
Table or log, fields: time, operation, idempotency key, status, provider reference, actor.

## Fake for tests
How tests select it (env var), and how it returns 429, 5xx and timeouts on demand.
