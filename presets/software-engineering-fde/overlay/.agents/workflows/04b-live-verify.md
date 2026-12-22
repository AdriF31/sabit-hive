# 04b Live verification (swarm-qa, stage verify)

1. From the item's REQ acceptance criteria, write `docs/verification/BL-###.json` (format: `docs/verification/_example.json`). One case per criterion an HTTP call can show: the happy path, each validation error, unauthorized and forbidden where the REQ names roles, not found. Chain created ids with `save`. Use env var names for credentials (`$LIVE_TOKEN`), never values.
2. Run `make live-verify ITEM=BL-###`. It builds and starts the backend on a free port, runs the cases, writes `docs/backlog/reports/BL-###-live.md` and `.json`, stops the server, and exits non-zero on any failed expectation or when no case ran.
3. Read the report. A failed case is a FAIL of the item unless the case itself is wrong: then fix the case, never the expectation to match a wrong answer.
4. In the verify report, list every acceptance criterion with its evidence: live case id, test, e2e run or screenshot. Criteria an HTTP call cannot show are "not live-verified" with the other evidence.
5. For an integration: tests that drive the fake into 429, 5xx and timeouts, and a duplicate write with one side effect (`.agents/docs/integrations.md` rules 3 to 6).
