# Forward-deployed engineering targets. Included by the Makefile (`-include fde.mk`).

live-verify: ## Start the backend, run docs/verification/$(ITEM).json against it, record real responses, stop it (ITEM=BL-###)
	@test -n "$(ITEM)" || { echo "usage: make live-verify ITEM=BL-###"; exit 2; }
	node scripts/live-verify.mjs $(ITEM)

recon-survey: ## Orientation scan of the code (DIR=path, default .). Env variable names only, never values
	node scripts/recon-survey.mjs $(or $(DIR),.)

integration-check: ## Fail on an integration card with a missing section or a TBD-critical
	node scripts/integration-check.mjs

.PHONY: live-verify recon-survey integration-check
