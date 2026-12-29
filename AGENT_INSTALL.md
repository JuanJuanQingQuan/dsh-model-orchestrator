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

## 3. Build & Register Plugin

```bash
npm install --legacy-peer-deps
npm run build
npm test
dsh plugin --profile <profile> add file:/absolute/path/to/dsh-model-orchestrator
```

If pnpm reports `ERR_PNPM_ADDING_TO_ROOT`, confirm the target profile is the intended workspace root, then retry with `add -w file:/absolute/path/to/dsh-model-orchestrator`. Verify the profile lists the package under `dsh.profile.bundles`.

## 4. Adapt `cordis.patch.yml` Safely

1. Back up the target patch file first (`cp <patch> <patch>.bak-before-orchestrator`).
2. The installed bundle already inserts `model-orchestrator`. Replace any previous manual insert for this plugin with an override by ID. Each overlay replaces the entire `config`, so retain the complete configuration. Use [examples/model-orchestrator.patch.yml](examples/model-orchestrator.patch.yml) with the user's confirmed `planner`, `executors` (or `executor`), optional `reviewer`, explicit per-role `reasoningEffort`, `reviewCadence` (default `15`), `failureHandbackThreshold` (default `2`), and `blockWriteInLead: true`.
3. Keep all existing providers, plugins, and user settings intact.
4. Note for Gemini-family endpoints that enforce `thought_signature` on continuous tool calls: verify whether the user's gateway/adapter preserves or validates `thought_signature` across model switches before choosing Gemini for both Lead and Executor.

### Manual entry for profiles without the bundle

If the target profile loads the built server entry directly and has no bundle registration, keep a single manual insert. Use the built file's absolute path and ensure the host DSH peer packages resolve from that directory. The example below starts in standby. Put the full role configuration under `config` to activate it. Do not combine this with the bundle installation.

```yaml
- insert:
    - id: model-orchestrator
      name: /absolute/path/to/dsh-model-orchestrator/dist/index.js
      config: {}
```

## 5. Verify & Report

- Run `dsh --profile <profile> --dump-config` and verify that the composed YAML contains exactly one `model-orchestrator` entry with the expected roles.
- **Important**: `--dump-config` does **not** import plugin modules at runtime. Launch the profile where you installed the plugin. Check the sidebar in Web, or run a one-step smoke check for a headless installation. Verify the following.
  1. stderr has **no** `failed to import` / `ERR_MODULE_NOT_FOUND` warning;
  2. When tracing and orchestration are enabled, check `session_init` for the expected planner and reasoning effort. With `defaultSessionEnabled: false`, check that a new session stays OFF until explicitly enabled.
- Report files modified, backup path, confirmed role bindings, verification output, and the runtime `/orch` commands:
  - `/orch status` — inspect the current session switch, phase and bound models
  - `/orch on` and `/orch off` — remember the choice for this session. Set `defaultSessionEnabled: false` under the plugin config for opt-in sessions.
  - `/orch models` — list available `<provider>/<model>` routes
  - `/orch planner|executor|default|reviewer|cadence|phase|reset` — hot-swap without restarting
- Remind the user to restart any already-running DSH Web/TUI process to pick up the new plugin and patch.
