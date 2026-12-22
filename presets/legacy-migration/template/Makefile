# Interface between the agents and both systems. The architect fills in the stubs once the target stack is decided.
# Builder-owned targets live in target/Makefile.target.
.DEFAULT_GOAL := help
-include target/Makefile.target

define STUB
	@echo "TBD: $(1) is not defined yet. The architect defines it in the Makefile (see docs/migration/target/commands.md)."; exit 1
endef

help: ## List targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-18s %s\n",$$1,$$2}'

survey: ## Orientation scan of legacy/
	node tools/parity/survey.mjs

# ---- legacy and target: architect defines these ----
legacy-up: ## Start the legacy system on the port in parity/manifest.json
	$(call STUB,legacy-up)
legacy-down: ## Stop the legacy system
	$(call STUB,legacy-down)
legacy-reset: ## Reset the legacy system to its fixtures
	$(call STUB,legacy-reset)
target-up: ## Start the target
	$(call STUB,target-up)
target-down: ## Stop the target
	$(call STUB,target-down)
target-test: ## Run the target's own tests
	$(call STUB,target-test)
target-build: ## Build the target
	$(call STUB,target-build)
target-assets: ## Copy legacy CSS, images and fonts into the target byte for byte
	$(call STUB,target-assets)
data-parity: ## Compare legacy and target data on fixtures
	$(call STUB,data-parity)

# ---- parity: fixed ----
parity-capture-legacy: ## Record the legacy screens
	node tools/parity/capture.mjs --side legacy
parity-ui: ## Capture the target and compare every screen
	node tools/parity/capture.mjs --side target
	node tools/parity/compare.mjs
parity-api: ## Replay API cases against legacy and target
	node tools/parity/api.mjs --mode live
parity-api-golden: ## Replay API cases against the recorded answers
	node tools/parity/api.mjs --mode golden
parity-coverage: ## Traceability gate
	node tools/parity/coverage.mjs
parity: parity-ui parity-api parity-coverage ## Everything above, in order

.PHONY: help survey legacy-up legacy-down legacy-reset target-up target-down target-test target-build target-assets data-parity parity-capture-legacy parity-ui parity-api parity-api-golden parity-coverage parity
