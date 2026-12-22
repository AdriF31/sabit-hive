# 00 Recon (swarm-architect, stage recon)

1. Read the item, its brief, the discovery file it links.
2. Code and data the item touches: `node scripts/recon-survey.mjs [dir]` for an overview (env variable names only). Read the modules, schema and migrations involved. Cite `path:line`.
3. Outside services: read their documentation (web_fetch). For each, create or update `docs/integrations/<service>.md` from `docs/integrations/_template.md`. Never call a production endpoint. A sandbox call is allowed only through a make target or script the item names.
4. Write `docs/recon/BL-###-recon.md` from `docs/recon/_template.md`: what exists, how it behaves, quirks and limits, risks, and what the requirement must take into account. Each claim has evidence. Unknowns are `TBD-critical|important|optional` with a question.
5. Run `make integration-check`. Hand to `swarm-ba` at stage `spec`, `status: ready`, with the recon file in the Artifacts.
