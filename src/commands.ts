import fs from 'node:fs';
import path from 'node:path';
import type { ContextLike, LoggerLike } from '@deepseek-ai/cordis';
import {
  formatRole,
  type ModelRoleConfig,
  type ResolvedModelOrchestratorConfig,
  type RoleOverridePatch,
} from './config.js';
import type { ModelOrchestratorState } from './state.js';

export interface AgentLike {
  session: { id: string; events?: readonly unknown[]; seq?: number; snapshotEvents?: () => readonly unknown[] };
  model: { select: (selection: unknown) => void };
}

export interface SessionMetricsSnapshot {
  steps: number;
  totalDurationMs: number;
  totalUncachedInputTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
}

export interface CommandControllerSurface {
  readonly ctx: ContextLike;
  readonly config: ResolvedModelOrchestratorConfig;
  readonly overridesFilePath: string | null;
  getState(sessionId: string): ModelOrchestratorState;
  getSessionMetrics?(sessionId: string): SessionMetricsSnapshot | null;
  updateRoles(
    patch: RoleOverridePatch,
    options?: { agent?: AgentLike | null; persist?: boolean },
  ): Promise<ResolvedModelOrchestratorConfig>;
  resetRoles(
    options?: { agent?: AgentLike | null; persist?: boolean },
  ): Promise<ResolvedModelOrchestratorConfig | null>;
  switchSessionPhase(
    agent: AgentLike,
    targetPhase: 'plan' | 'execute',
    executorArg?: string,
  ): Readonly<ModelRoleConfig>;
  setSessionEnabled(agent: AgentLike, enabled: boolean): ModelOrchestratorState;
}

export interface SlashCommandResult {
  kind: 'success' | 'error';
  text: string;
}

/**
 * Parse `<provider>/<model>` (where `<model>` itself may contain `/`, e.g. `org/model-v1`)
 * and optional `[effort]`.
 */
export function parseRoleSpec(routeToken: unknown, effortToken?: unknown): ModelRoleConfig {
  if (typeof routeToken !== 'string' || !routeToken.includes('/')) {
    throw new Error(`Expected <provider>/<model> (got "${String(routeToken ?? '')}")`);
  }
  const slashIdx = routeToken.indexOf('/');
  const provider = routeToken.slice(0, slashIdx).trim();
  const model = routeToken.slice(slashIdx + 1).trim();
  if (!provider || !model) {
    throw new Error(`Both provider and model must be non-empty in "${routeToken}"`);
  }
  const role: ModelRoleConfig = { provider, model };
  if (effortToken !== undefined && effortToken !== '') {
    role.reasoningEffort = String(effortToken).trim();
  }
  return role;
}

export function loadOverridesFile(
  filePath: string | null | undefined,
  logger?: LoggerLike,
): RoleOverridePatch | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as RoleOverridePatch)
      : null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger?.warn?.('dsh-model-orchestrator: failed to read overrides at %s: %s', filePath, msg);
    return null;
  }
}

/**
 * Atomically persist runtime role overrides via write-to-temp + rename
 * so a crash mid-write never leaves a truncated JSON file at startup.
 */
export function saveOverridesFile(
  filePath: string | null | undefined,
  overrides: RoleOverridePatch,
): void {
  if (!filePath) return;
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(overrides, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

export function removeOverridesFile(filePath: string | null | undefined): boolean {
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

export function formatStatusReport(
  controller: CommandControllerSurface,
  sessionId?: string | null,
  cmdName?: string | null,
): string {
  const cfg = controller.config;
  const st = sessionId ? controller.getState(sessionId) : null;
  const lines = ['[Model Orchestrator Status]'];

  if (st) {
    if (!st.enabled) {
      lines.push(`Session orchestration: OFF (run /${cmdName ?? 'orch'} on to enable)`);
    } else {
      const phaseExtra = st.phase === 'execute'
        ? ` (executor="${st.activeExecutor ?? cfg.defaultExecutor}", steps=${st.execInvocations}/${st.reviewCadence || 'off'}, failures=${st.consecutiveFailures})`
        : st.phase === 'review'
          ? ` (steps=${st.reviewInvocations}/${cfg.maxReviewSteps || 'off'})`
          : '';
      lines.push(
        `Session phase: ${st.phase.toUpperCase()}${phaseExtra}${st.reviewDue ? ` [reviewDue: ${st.reviewDueReason}]` : ''} | switches: ${st.switchCount}`,
      );
      const metrics = sessionId ? controller.getSessionMetrics?.(sessionId) : null;
      if (metrics && metrics.steps > 0) {
        const totalIn = metrics.totalUncachedInputTokens + metrics.totalCacheReadTokens;
        const hitStr = totalIn > 0 ? `${((metrics.totalCacheReadTokens / totalIn) * 100).toFixed(1)}%` : 'n/a';
        lines.push(
          `Metrics : steps=${metrics.steps}, llmTime=${(metrics.totalDurationMs / 1000).toFixed(1)}s, cacheHit=${hitStr}, out=${metrics.totalOutputTokens}`,
        );
      }
    }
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
      `Usage   : /${cmdName} status | on | off | models | planner <p>/<m> [effort] | executor [name] <p>/<m> [effort] | default <name> | reviewer <p>/<m> [effort]|off | cadence <n> | phase <lead|execute> | reset`,
    );
  }
  return lines.join('\n');
}

function getLlmService(ctx: ContextLike): ContextLike['llm'] | undefined {
  if (typeof ctx.get === 'function') {
    try {
      const svc = ctx.get('llm') as ContextLike['llm'] | undefined;
      if (svc) return svc;
    } catch {
      // fall through to direct property access for non-Cordis test stubs
    }
  }
  try {
    return ctx.llm;
  } catch {
    return undefined;
  }
}

export interface CatalogModelInfo {
  id: string;
  name: string | null;
  supportedEfforts: string[] | null;
}

export interface CatalogProviderInfo {
  id: string;
  models: CatalogModelInfo[];
}

export interface ModelsCatalogSnapshot {
  providers: CatalogProviderInfo[];
}

export async function listAvailableModelsCatalog(ctx: ContextLike): Promise<ModelsCatalogSnapshot> {
  const llm = getLlmService(ctx);
  if (!llm || typeof llm.listProviders !== 'function') {
    return { providers: [] };
  }
  const providers = llm.listProviders();
  if (!Array.isArray(providers) || providers.length === 0) {
    return { providers: [] };
  }
  const result: CatalogProviderInfo[] = [];
  for (const p of providers) {
    const pid = typeof p === 'string' ? p : (p.id ?? p.provider ?? String(p));
    let rawModels: CatalogModelEntry[] = [];
    try {
      rawModels = (await llm.listModels?.(pid)) ?? [];
    } catch {
      rawModels = [];
    }
    const models: CatalogModelInfo[] = rawModels.map((m) => {
      if (typeof m === 'string') {
        return { id: m, name: null, supportedEfforts: null };
      }
      const id = m.id ?? m.model ?? String(m);
      return {
        id,
        name: m.name && m.name !== id ? m.name : null,
        supportedEfforts: extractSupportedEfforts(m),
      };
    });
    result.push({ id: pid, models });
  }
  return { providers: result };
}

async function listAvailableModelsText(ctx: ContextLike): Promise<string> {
  const llm = getLlmService(ctx);
  if (!llm || typeof llm.listProviders !== 'function') {
    return 'LLM service is not mounted; cannot enumerate models.';
  }
  const catalog = await listAvailableModelsCatalog(ctx);
  if (catalog.providers.length === 0) {
    return 'No registered LLM providers found.';
  }
  const lines = ['[Available Provider/Model Routes]'];
  for (const p of catalog.providers) {
    if (!p.models.length) {
      lines.push(`- ${p.id}: (no catalog models advertised)`);
      continue;
    }
    lines.push(`- ${p.id}:`);
    for (const m of p.models) {
      const label = m.name ? ` (${m.name})` : '';
      lines.push(`    ${p.id}/${m.id}${label}`);
    }
  }
  return lines.join('\n');
}

type CatalogModelEntry =
  | {
      id?: string;
      model?: string;
      name?: string;
      reasoningEfforts?: Record<string, unknown> | readonly string[];
      reasoning?: { efforts?: readonly string[] } | boolean;
    }
  | string;

function extractSupportedEfforts(entry: CatalogModelEntry | undefined): string[] | null {
  if (!entry || typeof entry === 'string') return null;
  if (Array.isArray(entry.reasoningEfforts)) {
    const list = entry.reasoningEfforts.filter((v): v is string => typeof v === 'string' && v.length > 0);
    return list.length > 0 ? list : null;
  }
  if (entry.reasoningEfforts && typeof entry.reasoningEfforts === 'object') {
    const keys = Object.keys(entry.reasoningEfforts).filter((k) => k.length > 0);
    return keys.length > 0 ? keys : null;
  }
  if (entry.reasoning && typeof entry.reasoning === 'object' && Array.isArray(entry.reasoning.efforts)) {
    const list = entry.reasoning.efforts.filter((v): v is string => typeof v === 'string' && v.length > 0);
    return list.length > 0 ? list : null;
  }
  return null;
}

/**
 * Validate a role binding (provider, model, and optional reasoningEffort) against `ctx.llm` when mounted.
 * Skips catalog rejection for providers that advertise no catalog models so custom
 * passthrough routes remain configurable without failing prematurely.
 */
export async function validateRoleAgainstCatalog(ctx: ContextLike, role: ModelRoleConfig): Promise<void> {
  const llm = getLlmService(ctx);
  if (!llm || typeof llm.listProviders !== 'function') return;
  const providers = llm.listProviders();
  if (!Array.isArray(providers) || providers.length === 0) return;
  const knownProvider = providers.some((p) => (typeof p === 'string' ? p : (p.id ?? p)) === role.provider);
  if (!knownProvider) {
    const ids = providers.map((p) => (typeof p === 'string' ? p : (p.id ?? String(p)))).join(', ');
    throw new Error(`Provider "${role.provider}" is not registered (available: ${ids})`);
  }
  let models: CatalogModelEntry[] = [];
  try {
    models = (await llm.listModels?.(role.provider)) ?? [];
  } catch {
    models = [];
  }
  // Only enforce catalog membership when the provider actually advertises a non-empty catalog.
  if (Array.isArray(models) && models.length > 0) {
    if (typeof llm.isModelInCatalog === 'function') {
      const inCatalog = await llm.isModelInCatalog(role.provider, role.model);
      if (!inCatalog) {
        const sample = models
          .slice(0, 8)
          .map((m) => (typeof m === 'string' ? m : (m.id ?? String(m))))
          .join(', ');
        throw new Error(
          `Model "${role.model}" is not in provider "${role.provider}" catalog (${sample}${models.length > 8 ? ', ...' : ''})`,
        );
      }
    }
    if (role.reasoningEffort) {
      const matched = models.find((m) => (typeof m === 'string' ? m : (m.id ?? m.model)) === role.model);
      const supportedEfforts = extractSupportedEfforts(matched);
      if (supportedEfforts && !supportedEfforts.includes(role.reasoningEffort)) {
        throw new Error(
          `reasoningEffort "${role.reasoningEffort}" is not supported by ${role.provider}/${role.model} (supported: ${supportedEfforts.join(', ')})`,
        );
      }
    }
  }
}

async function validateModelIfPossible(ctx: ContextLike, role: ModelRoleConfig): Promise<void> {
  return validateRoleAgainstCatalog(ctx, role);
}

/**
 * Execute a `/orch ...` slash command line against ModelOrchestratorController.
 */
export async function handleSlashCommand(
  controller: CommandControllerSurface,
  invocation: { agent?: AgentLike | null; rawInput?: string },
): Promise<SlashCommandResult> {
  const cmdName = controller.config.commandName || 'orch';
  const tokens = String(invocation.rawInput ?? '').trim().split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? 'status').toLowerCase();
  const agent = invocation.agent ?? null;

  try {
    if (sub === 'status' || sub === 'help') {
      return {
        kind: 'success',
        text: formatStatusReport(controller, agent?.session?.id, cmdName),
      };
    }

    if (sub === 'on' || sub === 'enable') {
      if (!agent) throw new Error('No active session agent to enable orchestration.');
      const alreadyOn = controller.getState(agent.session.id).enabled;
      const state = controller.setSessionEnabled(agent, true);
      if (alreadyOn) {
        const phase = state.phase === 'plan' ? 'LEAD' : state.phase.toUpperCase();
        return { kind: 'success', text: `Orchestration already enabled. Current phase: ${phase}.` };
      }
      return {
        kind: 'success',
        text: `Enabled orchestration for this session (LEAD -> ${formatRole(controller.config.planner)}).`,
      };
    }

    if (sub === 'off' || sub === 'disable') {
      if (!agent) throw new Error('No active session agent to disable orchestration.');
      controller.setSessionEnabled(agent, false);
      return {
        kind: 'success',
        text: 'Disabled orchestration for this session. Tools and model selection are no longer gated.',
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
      let tierName: string;
      let routeTok: string | undefined;
      let effortTok: string | undefined;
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
        text: `Updated executor "${tierName}" -> ${formatRole(controller.config.executors[tierName]!)}`,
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
        text: `Updated reviewer -> ${formatRole(controller.config.reviewer!)}`,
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
      if (!controller.config) {
        return {
          kind: 'success',
          text: 'Reset roles to standby mode (unconfigured).',
        };
      }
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
      text: err instanceof Error ? err.message : String(err),
    };
  }
}
