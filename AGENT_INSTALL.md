# Agent-Guided Installation & Adaptation

Read this playbook when a user asks you to install and adapt `dsh-model-orchestrator` for their DeepSeek Harness (`dsh`) environment. Execute steps conservatively: inspect first, back up before editing, never delete existing providers or unrelated plugins, and verify with real CLI output.

## 1. Detect DSH Environment & Available Models

Check read-only before changing anything:

- Node.js version (`node -v`, must be `>= 22.0.0`).
- DSH binary and version (`dsh --version`).
- Existing DSH home and profiles (`~/.dsh/cordis.patch.yml` and `~/.dsh/profiles/*/cordis.patch.yml`).
- Available `<provider>/<model>` routes configured in DSH (`dsh --profile <profile> --dump-config` or inspect configured model entries without printing API keys/secrets!). **Never print secrets, API keys, or tokens.**
- Whether a built-in `plan-mode` plugin is currently enabled (optional to disable to avoid two competing planning flows; its tool is `exit_plan_mode`, so there is no tool-name collision with `delegate_execution`).

## 2. Propose Role Mapping & Confirm

Shared-trajectory switching pays off when there is a meaningful capability/price gap between the Lead model and the Executor model(s) (small gaps can erase savings after prefix cache discounts).

Propose a concise configuration using **only** provider/model IDs you actually verified:

- `planner` (Lead): strong reasoning model (high effort) for exploration, trade-offs, contracts, core code snippets, and course-correction.
- `executor` or named `executors` (e.g., `fast` / `standard`): faster, cheaper model(s) for directed reads, batch edits, builds/tests, and log checks.
- `reviewer` (optional): independent read-only review model (`request_review`).
- Ask the user to confirm:
  1. Target profile (e.g., `web` or global `~/.dsh/cordis.patch.yml`);
  2. Exact `planner` / `executors` / optional `reviewer` bindings;
  3. Whether to disable built-in `plan-mode` and whether to enable `tracePath` (`~/.dsh/orchestrator-trace.jsonl`).

## 3. Build & Register Plugin

```bash
npm install --legacy-peer-deps
npm run build
npm test
dsh plugin --profile <profile> add /absolute/path/to/dsh-model-orchestrator
```

## 4. Adapt `cordis.patch.yml` Safely

1. Back up the target patch file first (`cp <patch> <patch>.bak-before-orchestrator`).
2. Merge an entry based on [examples/model-orchestrator.patch.yml](examples/model-orchestrator.patch.yml) with the user's confirmed `planner`, `executors` (or `executor`), optional `reviewer`, `reviewCadence` (default `15`), `failureHandbackThreshold` (default `2`), and `blockWriteInLead: true`.
3. Keep all existing providers, plugins, and user settings intact.
4. Note for Gemini-family endpoints that enforce `thought_signature` on continuous tool calls: verify whether the user's gateway/adapter preserves or validates `thought_signature` across model switches before choosing Gemini for both Lead and Executor.

## 5. Verify & Report

- Run `dsh --profile <profile> --dump-config` and verify `model-orchestrator` loads with the exact expected `provider` / `model` IDs and no YAML/plugin errors.
- Report files modified, backup path, confirmed role bindings, verification output, and the runtime `/orch` commands:
  - `/orch status` — inspect current phase and bound models
  - `/orch models` — list available `<provider>/<model>` routes
  - `/orch planner|executor|default|reviewer|cadence|phase|reset` — hot-swap without restarting
- Remind the user to restart any already-running DSH Web/TUI process to pick up the new plugin and patch.
