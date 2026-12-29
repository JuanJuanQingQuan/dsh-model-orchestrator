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

Propose a concise configuration using **only** provider/model IDs and `reasoningEffort` values you actually verified against the target endpoints/catalog (avoid declaring unsupported tiers such as `minimal` on endpoints that reject them with HTTP 400):

- `planner` (Lead): strong model with explicit `reasoningEffort` (`low` or `medium` when paired with a dedicated deep `reviewer`, or `high` when no reviewer is configured) for fast direction setting, contracts, core code snippets, and integration without unbounded thinking stalls.
- `executor` or named `executors` (e.g., `default` / `light`): faster, cheaper model(s) with explicit `reasoningEffort` for directed reads, batch edits, builds/tests, and log checks.
- `reviewer` (optional): independent read-only review model (`request_review`) with `high` reasoningEffort for deep contract, logic, concurrency, and security audits.
- Ask the user to confirm:
  1. Target profile (e.g., `web` or global `~/.dsh/cordis.patch.yml`);
  2. Exact `planner` / `executors` / optional `reviewer` bindings and `reasoningEffort` tiers;
  3. Whether to disable built-in `plan-mode` and whether to enable `tracePath` (`~/.dsh/orchestrator-trace.jsonl`).

## 3. Install Standard DSH Bundle

```bash
# Install directly from GitHub (recommended; exposes the bundle in Web -> Plugins)
dsh plugin --profile <profile> add -w github:JuanJuanQingQuan/dsh-model-orchestrator

# Or install from a local checkout
dsh plugin --profile <profile> add -w file:/absolute/path/to/dsh-model-orchestrator
```

> Pass `-w` on workspace-backed DSH profiles to avoid `ERR_PNPM_ADDING_TO_ROOT`. The bundle's own `cordis.patch.yml` inserts `id: model-orchestrator`, so step 4 only needs to override `config` by `id: model-orchestrator`.

If `dsh plugin add` fails with `ERR_PNPM_ADDING_TO_ROOT` on workspace-backed DSH profiles, load the built entry directly in `cordis.patch.yml` (`name: /absolute/path/to/dsh-model-orchestrator/dist/index.js`) and symlink the host DSH `@deepseek-ai` peer scope so ESM imports resolve against the running DSH installation:

```bash
ln -sfn "$(dirname "$(realpath "$(which dsh)")")/../node_modules/@deepseek-ai" \
  /absolute/path/to/dsh-model-orchestrator/node_modules/@deepseek-ai
```

## 4. Adapt `cordis.patch.yml` Safely

1. Back up the target patch file first (`cp <patch> <patch>.bak-before-orchestrator`).
2. Merge an entry based on [examples/model-orchestrator.patch.yml](examples/model-orchestrator.patch.yml) with the user's confirmed `planner`, `executors` (or `executor`), optional `reviewer`, explicit per-role `reasoningEffort`, `reviewCadence` (default `15`), `failureHandbackThreshold` (default `2`), and `blockWriteInLead: true`.
3. Keep all existing providers, plugins, and user settings intact.
4. Note for Gemini-family endpoints that enforce `thought_signature` on continuous tool calls: verify whether the user's gateway/adapter preserves or validates `thought_signature` across model switches before choosing Gemini for both Lead and Executor.

## 5. Verify & Report

- Run `dsh --profile <profile> --dump-config` to verify YAML merging and `model-orchestrator` config entries.
- **Important**: `--dump-config` does **not** import plugin modules at runtime. Run a 1-step headless smoke check (`dsh --profile headless --json "Reply OK only."`) and verify:
  1. stderr has **no** `failed to import` / `ERR_MODULE_NOT_FOUND` warning;
  2. `tracePath` records a `session_init` entry showing the expected `planner` model and `reasoningEffort`.
- Report files modified, backup path, confirmed role bindings, verification output, and the runtime `/orch` commands:
  - `/orch status` — inspect current phase and bound models
  - `/orch models` — list available `<provider>/<model>` routes
  - `/orch planner|executor|default|reviewer|cadence|phase|reset` — hot-swap without restarting
- Remind the user to restart any already-running DSH Web/TUI process to pick up the new plugin and patch.
