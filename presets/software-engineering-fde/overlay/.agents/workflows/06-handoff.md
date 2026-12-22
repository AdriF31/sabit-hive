# 06 Handoff (swarm-tech-writer, stage userdocs)

After the user docs, write `docs/handoff/BL-###-handoff.md` from `docs/handoff/_template.md`:
1. **Demo script, 3 minutes or less**: numbered steps a person can follow, with exact clicks and the `curl` commands from `docs/backlog/reports/BL-###-live.md`. Every step was seen working in the live report, the e2e run or the screenshots. Cite which.
2. **Deliverables**: links to the REQ, mockups, API operations, ADRs, recon, integration cards, live report, verify report and user docs.
3. **Stubs and gaps**: every fake, stub, mock, hard-coded value, `TBD` and `assumption: true` decision the item depends on, read from the code and docs, not from memory.
4. **Hardening still needed**: what production needs that this item does not have yet (auth hardening, monitoring, backups, load, data migration), each with the owner role.
Never claim something works that no report shows.
