import fs from 'node:fs';
import path from 'node:path';
import { formatRole } from './config.js';

/**
 * Parse `<provider>/<model>` (where `<model>` itself may contain `/`, e.g. `org/model-v1`)
 * and optional `[effort]`.
 */
export function parseRoleSpec(routeToken, effortToken) {
  if (typeof routeToken !== 'string' || !routeToken.includes('/')) {
    throw new Error(`Expected <provider>/<model> (got "${routeToken ?? ''}")`);
  }
  const slashIdx = routeToken.indexOf('/');
  const provider = routeToken.slice(0, slashIdx).trim();
  const model = routeToken.slice(slashIdx + 1).trim();
  if (!provider || !model) {
    throw new Error(`Both provider and model must be non-empty in "${routeToken}"`);
  }
  const role = { provider, model };
  if (effortToken !== undefined && effortToken !== '') {
    role.reasoningEffort = String(effortToken).trim();
  }
  return role;
}

export function loadOverridesFile(filePath, logger) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  } catch (err) {
    logger?.warn?.('dsh-model-orchestrator: failed to read overrides at %s: %s', filePath, err?.message ?? err);
    return null;
  }
}

/**
 * Atomically persist runtime role overrides via write-to-temp + rename
 * so a crash mid-write never leaves a truncated JSON file at startup.
 */
export function saveOverridesFile(filePath, overrides) {
  if (!filePath) return;
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(overrides, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

export function removeOverridesFile(filePath) {
  if (!filePath) return false;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch {
    // ignore cleanup error
  }
  return false;
}

export function formatStatusReport(controller, sessionId, cmdName) {
  const cfg = controller.config;
  const st = sessionId ? controller.getState(sessionId) : null;
  const lines = ['[Model Orchestrator Status]'];

  if (st) {
    const phaseExtra = st.phase === 'execute'
      ? ` (executor="${st.activeExecutor ?? cfg.defaultExecutor}", steps=${st.execInvocations}/${st.reviewCadence || 'off'}, failures=${st.consecutiveFailures})`
      : st.phase === 'review'
        ? ` (steps=${st.reviewInvocations}/${cfg.maxReviewSteps || 'off'})`
        : '';
    lines.push(
      `Session phase: ${st.phase.toUpperCase()}${phaseExtra}${st.reviewDue ? ` [reviewDue: ${st.reviewDueReason}]` : ''} | switches: ${st.switchCount}`,
    );
  }

  lines.push(`Planner : ${formatRole(cfg.planner)}`);
  lines.push('Executors:');
  for (const [name, role] of Object.entries(cfg.executors)) {
    const def = name === cfg.defaultExecutor ? ' [default]' : '';
    const desc = role.description ? ` — ${role.description}` : '';
    lines.push(`  - ${name}: ${formatRole(role)}${def}${desc}`);
  }
  lines.push(`Reviewer: ${cfg.reviewer ? formatRole(cfg.reviewer) : '(disabled)'}`);
  lines.push(
    `Gates   : reviewCadence=${cfg.reviewCadence} (max ${cfg.maxAllowedReviewCadence}), maxReviewSteps=${cfg.maxReviewSteps}, failureThreshold=${cfg.failureHandbackThreshold}`,
  );
  if (controller.overridesFilePath) {
    lines.push(`Overrides file: ${controller.overridesFilePath}`);
  }
  if (cmdName) {
    lines.push(
      `Usage   : /${cmdName} status | models | planner <p>/<m> [effort] | executor [name] <p>/<m> [effort] | default <name> | reviewer <p>/<m> [effort]|off | cadence <n> | phase <lead|execute> | reset`,
    );
  }
  return lines.join('\n');
}

async function listAvailableModelsText(ctx) {
  const llm = ctx.llm ?? ctx.get?.('llm');
  if (!llm || typeof llm.listProviders !== 'function') {
    return 'LLM service is not mounted; cannot enumerate models.';
  }
  const providers = llm.listProviders();
  if (!Array.isArray(providers) || providers.length === 0) {
    return 'No registered LLM providers found.';
  }
  const lines = ['[Available Provider/Model Routes]'];
  for (const p of providers) {
    const pid = p.id ?? p.provider ?? String(p);
    let models = [];
    try {
      models = await llm.listModels(pid);
    } catch {
      models = [];
    }
    if (!models.length) {
      lines.push(`- ${pid}: (no catalog models advertised)`);
      continue;
    }
    lines.push(`- ${pid}:`);
    for (const m of models) {
      const mid = m.id ?? m.model ?? String(m);
      const label = m.name && m.name !== mid ? ` (${m.name})` : '';
      lines.push(`    ${pid}/${mid}${label}`);
    }
  }
  return lines.join('\n');
}

/**
 * Validate a role update against `ctx.llm` when mounted.
 * Skips catalog rejection for providers that advertise no catalog models so custom
 * passthrough routes remain configurable without failing prematurely.
 */
async function validateModelIfPossible(ctx, role) {
  const llm = ctx.llm ?? ctx.get?.('llm');
  if (!llm || typeof llm.listProviders !== 'function') return;
  const providers = llm.listProviders();
  if (!Array.isArray(providers) || providers.length === 0) return;
  const knownProvider = providers.some((p) => (p.id ?? p) === role.provider);
  if (!knownProvider) {
    const ids = providers.map((p) => p.id ?? p).join(', ');
    throw new Error(`Provider "${role.provider}" is not registered (available: ${ids})`);
  }
  if (typeof llm.isModelInCatalog === 'function') {
    let models = [];
    try {
      models = await llm.listModels(role.provider);
    } catch {
      models = [];
    }
    // Only enforce catalog membership when the provider actually advertises a non-empty catalog.
    if (Array.isArray(models) && models.length > 0) {
      const inCatalog = await llm.isModelInCatalog(role.provider, role.model);
      if (!inCatalog) {
        const sample = models.slice(0, 8).map((m) => m.id ?? m).join(', ');
        throw new Error(
          `Model "${role.model}" is not in provider "${role.provider}" catalog (${sample}${models.length > 8 ? ', ...' : ''})`,
        );
      }
    }
  }
}

/**
 * Execute a `/orch ...` slash command line against ModelOrchestratorController.
 * @returns {Promise<{kind: 'success' | 'error', text: string}>}
 */
export async function handleSlashCommand(controller, { agent, rawInput }) {
  const cmdName = controller.config.commandName || 'orch';
  const tokens = String(rawInput ?? '').trim().split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? 'status').toLowerCase();

  try {
    if (sub === 'status' || sub === 'help') {
      return {
        kind: 'success',
        text: formatStatusReport(controller, agent?.session?.id, cmdName),
      };
    }

    if (sub === 'models') {
      return {
        kind: 'success',
        text: await listAvailableModelsText(controller.ctx),
      };
    }

    if (sub === 'planner') {
      if (!tokens[1]) {
        throw new Error(`Usage: /${cmdName} planner <provider>/<model> [reasoningEffort]`);
      }
      const role = parseRoleSpec(tokens[1], tokens[2]);
      await validateModelIfPossible(controller.ctx, role);
      await controller.updateRoles({ planner: role }, { agent });
      return {
        kind: 'success',
        text: `Updated planner -> ${formatRole(controller.config.planner)}`,
      };
    }

    if (sub === 'executor') {
      if (!tokens[1]) {
        throw new Error(`Usage: /${cmdName} executor [name] <provider>/<model> [reasoningEffort]`);
      }
      let tierName;
      let routeTok;
      let effortTok;
      if (tokens[1].includes('/')) {
        tierName = controller.config.defaultExecutor;
        routeTok = tokens[1];
        effortTok = tokens[2];
      } else {
        tierName = tokens[1];
        routeTok = tokens[2];
        effortTok = tokens[3];
        if (!routeTok) {
          throw new Error(`Usage: /${cmdName} executor ${tierName} <provider>/<model> [reasoningEffort]`);
        }
      }
      const role = parseRoleSpec(routeTok, effortTok);
      await validateModelIfPossible(controller.ctx, role);
      const existingDesc = controller.config.executors[tierName]?.description;
      if (existingDesc) role.description = existingDesc;
      await controller.updateRoles({ executors: { [tierName]: role } }, { agent });
      return {
        kind: 'success',
        text: `Updated executor "${tierName}" -> ${formatRole(controller.config.executors[tierName])}`,
      };
    }

    if (sub === 'default') {
      const name = tokens[1];
      if (!name) {
        throw new Error(`Usage: /${cmdName} default <executor-name>`);
      }
      await controller.updateRoles({ defaultExecutor: name }, { agent });
      return {
        kind: 'success',
        text: `Default executor set to "${name}" (${formatRole(controller.config.executor)})`,
      };
    }

    if (sub === 'reviewer') {
      if (!tokens[1]) {
        throw new Error(`Usage: /${cmdName} reviewer <provider>/<model> [reasoningEffort] | off`);
      }
      if (tokens[1].toLowerCase() === 'off' || tokens[1].toLowerCase() === 'none') {
        await controller.updateRoles({ reviewer: null }, { agent });
        return { kind: 'success', text: 'Reviewer role disabled.' };
      }
      const role = parseRoleSpec(tokens[1], tokens[2]);
      await validateModelIfPossible(controller.ctx, role);
      await controller.updateRoles({ reviewer: role }, { agent });
      return {
        kind: 'success',
        text: `Updated reviewer -> ${formatRole(controller.config.reviewer)}`,
      };
    }

    if (sub === 'cadence') {
      const n = Number(tokens[1]);
      if (!Number.isInteger(n) || n < 0) {
        throw new Error(`Usage: /${cmdName} cadence <non-negative integer>`);
      }
      await controller.updateRoles({ reviewCadence: n }, { agent });
      return {
        kind: 'success',
        text: `Updated reviewCadence -> ${controller.config.reviewCadence}`,
      };
    }

    if (sub === 'phase') {
      if (!agent) throw new Error('No active session agent to switch phase.');
      const target = (tokens[1] ?? '').toLowerCase();
      if (target !== 'lead' && target !== 'plan' && target !== 'execute') {
        throw new Error(`Usage: /${cmdName} phase <lead|execute> [executor]`);
      }
      const normalized = target === 'lead' ? 'plan' : target;
      const nextRole = controller.switchSessionPhase(agent, normalized, tokens[2]);
      return {
        kind: 'success',
        text: `Switched session phase to ${target.toUpperCase()} (${formatRole(nextRole)})`,
      };
    }

    if (sub === 'reset') {
      await controller.resetRoles({ agent });
      return {
        kind: 'success',
        text: `Reset roles to initial config.\n${formatStatusReport(controller, agent?.session?.id)}`,
      };
    }

    return {
      kind: 'error',
      text: `Unknown subcommand "${sub}". Run /${cmdName} help for usage.`,
    };
  } catch (err) {
    return {
      kind: 'error',
      text: err?.message ?? String(err),
    };
  }
}
