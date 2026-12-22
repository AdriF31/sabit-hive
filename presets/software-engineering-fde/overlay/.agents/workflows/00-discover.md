# 00 Discover (swarm-po, at goal planning)

1. Read the goal, `docs/discovery/` (an earlier goal may answer this one), `docs/decisions/`, `CONTEXT.md`, and the repository README.
2. Copy `docs/discovery/_template.md` to `docs/discovery/DISC-###.md` (next free number). Fill the five core facts. Mark each `known` (cite the source) or `unknown`.
3. Known facts >= 3: plan the goal into items as `AGENTS.md` and the planning task say. Items that touch existing code, data or an outside service start at stage `recon`, owner `swarm-architect`; the others at `spec`, owner `swarm-ba`. Each item links the discovery file. Write the product-direction decision as before, guesses marked `assumption: true`.
4. Known facts < 3 and this goal has not asked yet: create one item `BL-###-discovery-<slug>.md`, stage `discover`, owner `swarm-po`, `status: escalated`, `escalation: "E9: Discovery questions. 1) ... (recommended: ...) 2) ..."`. At most 5 questions. Ask what changes the design, not what you can decide. Set the goal `status: planned` and list that item.
5. On the user's reply (the item comes back to you at stage `discover`): copy the answers into the discovery file as known facts, plan the real items as in step 3, set the discovery item `stage: done`, `status: done`, and list the new items in the goal file.
