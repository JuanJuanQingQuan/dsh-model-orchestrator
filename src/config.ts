import os from 'node:os';
import path from 'node:path';

export interface ModelRoleConfig {
  provider: string;
  model: string;
  reasoningEffort?: string;
  description?: string;
}

export interface ModelOrchestratorConfig {
  planner: ModelRoleConfig;
  /** Single executor shorthand (mutually exclusive with `executors`). */
  executor?: ModelRoleConfig;
  /** Named executor roles selectable by `delegate_execution(brief, executor?)`. */
  executors?: Record<string, ModelRoleConfig>;
  /** Default executor key when `executors` is specified. */
  defaultExecutor?: string;
  /** Optional read-only reviewer role (enables `request_review` tool). */
  reviewer?: ModelRoleConfig | null;
  reviewCadence?: number;
  maxAllowedReviewCadence?: number;
  maxReviewSteps?: number;
  failureHandbackThreshold?: number;
  reviewOnUserMessage?: boolean;
  blockWriteInLead?: boolean;
  writeTools?: readonly string[];
  exitToolName?: string;
  enterToolName?: string;
  reviewToolName?: string;
  /** Slash command name registered on `ctx.commands` (default `'orch'`; `false` disables). */
  commandName?: string | false | null;
  /** JSON file persisting `/orch` runtime overrides (default `$DSH_HOME/orchestrator-overrides.json`; `false` disables). */
  overridesPath?: string | false | null;
  initSessionWithPlanner?: boolean;
  injectGuidance?: boolean;
  /** Default session-level enablement (default `true`). Set `false` for opt-in sessions that start OFF until `/orch on` or the Web UI toggle. */
  defaultSessionEnabled?: boolean;
  tracePath?: string | null;
}

export interface ResolvedModelOrchestratorConfig {
  readonly planner: Readonly<ModelRoleConfig>;
  readonly executor: Readonly<ModelRoleConfig>;
  readonly executors: Readonly<Record<string, Readonly<ModelRoleConfig>>>;
  readonly defaultExecutor: string;
  readonly reviewer: Readonly<ModelRoleConfig> | null;
  readonly reviewCadence: number;
  readonly maxAllowedReviewCadence: number;
  readonly maxReviewSteps: number;
  readonly failureHandbackThreshold: number;
  readonly reviewOnUserMessage: boolean;
  readonly blockWriteInLead: boolean;
  readonly writeTools: readonly string[];
  readonly exitToolName: string;
  readonly enterToolName: string;
  readonly reviewToolName: string;
  readonly commandName: string | null;
  readonly overridesPath: string | null | undefined;
  readonly initSessionWithPlanner: boolean;
  readonly injectGuidance: boolean;
  readonly defaultSessionEnabled: boolean;
  readonly tracePath: string | null;
}

export interface RoleOverridePatch {
  planner?: ModelRoleConfig;
  executors?: Record<string, ModelRoleConfig | null>;
  defaultExecutor?: string;
  reviewer?: ModelRoleConfig | null;
  reviewCadence?: number;
  maxReviewSteps?: number;
  failureHandbackThreshold?: number;
  defaultSessionEnabled?: boolean;
}

export interface ModelSelection {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

/**
 * Default mutating tool names blocked by `plan_mode_gate` in read-only phases
 * (`plan` and `review`). Covers both DSH built-in names (lowercase) and
 * common PascalCase names used by sibling harnesses.
 */
export const DEFAULT_WRITE_TOOLS: readonly string[] = Object.freeze([
  'write',
  'edit',
  'apply_patch',
  'str_replace_editor',
  'Write',
  'Edit',
  'MultiEdit',
]);

const ALLOWED_TOP_KEYS = new Set([
  'planner',
  'executor',
  'executors',
  'defaultExecutor',
  'reviewer',
  'reviewCadence',
  'maxAllowedReviewCadence',
  'maxReviewSteps',
  'failureHandbackThreshold',
  'reviewOnUserMessage',
  'blockWriteInLead',
  'writeTools',
  'exitToolName',
  'enterToolName',
  'reviewToolName',
  'commandName',
  'overridesPath',
  'initSessionWithPlanner',
  'injectGuidance',
  'defaultSessionEnabled',
  'tracePath',
]);

const ALLOWED_ROLE_KEYS = new Set(['provider', 'model', 'reasoningEffort', 'description']);

function assertPlainObject(value: unknown, label: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`model-orchestrator config: ${label} must be a plain object`);
  }
}

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`model-orchestrator config: ${label} must be a non-empty string`);
  }
  return value.trim();
}

function assertNonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`model-orchestrator config: ${label} must be a non-negative integer`);
  }
  return value;
}

function assertPositiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`model-orchestrator config: ${label} must be a positive integer`);
  }
  return value;
}

export function resolveRole(raw: unknown, label: string): Readonly<ModelRoleConfig> {
  assertPlainObject(raw, label);
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_ROLE_KEYS.has(key)) {
      throw new Error(`model-orchestrator config: unknown key ${label}.${key}`);
    }
  }
  const role: ModelRoleConfig = {
    provider: assertNonEmptyString(raw.provider, `${label}.provider`),
    model: assertNonEmptyString(raw.model, `${label}.model`),
  };
  if (raw.reasoningEffort !== undefined && raw.reasoningEffort !== null && raw.reasoningEffort !== '') {
    role.reasoningEffort = assertNonEmptyString(raw.reasoningEffort, `${label}.reasoningEffort`);
  }
  if (raw.description !== undefined && raw.description !== null && raw.description !== '') {
    role.description = assertNonEmptyString(raw.description, `${label}.description`);
  }
  return Object.freeze(role);
}

export function expandHome(filePath: string): string {
  if (filePath === '~') return os.homedir();
  if (filePath.startsWith('~/')) return path.join(os.homedir(), filePath.slice(2));
  return filePath;
}

function resolveExecutors(raw: Record<string, unknown>): {
  executors: Readonly<Record<string, Readonly<ModelRoleConfig>>>;
  defaultExecutor: string;
  executor: Readonly<ModelRoleConfig>;
} {
  const hasSingle = raw.executor !== undefined;
  const hasMap = raw.executors !== undefined;

  if (!hasSingle && !hasMap) {
    throw new Error('model-orchestrator config: must provide either `executor` or `executors`');
  }
  if (hasSingle && hasMap) {
    throw new Error('model-orchestrator config: specify either `executor` or `executors`, not both');
  }

  if (hasSingle) {
    const single = resolveRole(raw.executor, 'executor');
    const executors = Object.freeze({ default: single });
    if (raw.defaultExecutor !== undefined && raw.defaultExecutor !== 'default') {
      throw new Error('model-orchestrator config: defaultExecutor must be "default" when using single `executor`');
    }
    return { executors, defaultExecutor: 'default', executor: single };
  }

  assertPlainObject(raw.executors, 'executors');
  const keys = Object.keys(raw.executors);
  if (keys.length === 0) {
    throw new Error('model-orchestrator config: `executors` must define at least one named executor');
  }
  const built: Record<string, Readonly<ModelRoleConfig>> = {};
  for (const key of keys) {
    const cleanKey = assertNonEmptyString(key, `executors key "${key}"`);
    built[cleanKey] = resolveRole(raw.executors[key], `executors.${cleanKey}`);
  }
  const executors = Object.freeze(built);
  const firstKey = Object.keys(executors)[0]!;
  const defaultExecutor = raw.defaultExecutor !== undefined
    ? assertNonEmptyString(raw.defaultExecutor, 'defaultExecutor')
    : Object.hasOwn(executors, 'default')
      ? 'default'
      : firstKey;
  const defaultRole = executors[defaultExecutor];
  if (!Object.hasOwn(executors, defaultExecutor) || !defaultRole) {
    throw new Error(
      `model-orchestrator config: defaultExecutor "${defaultExecutor}" not found in executors (${Object.keys(executors).join(', ')})`,
    );
  }
  return { executors, defaultExecutor, executor: defaultRole };
}

/**
 * Validate and normalize Model Orchestrator config.
 */
export function resolveConfig(raw: unknown): ResolvedModelOrchestratorConfig {
  assertPlainObject(raw, 'root');
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      throw new Error(`model-orchestrator config: unknown key "${key}"`);
    }
  }

  const planner = resolveRole(raw.planner, 'planner');
  const { executors, defaultExecutor, executor } = resolveExecutors(raw);
  const reviewer = raw.reviewer !== undefined && raw.reviewer !== null
    ? resolveRole(raw.reviewer, 'reviewer')
    : null;

  const reviewCadence = raw.reviewCadence === undefined
    ? 15
    : assertNonNegativeInt(raw.reviewCadence, 'reviewCadence');

  const maxAllowedReviewCadence = raw.maxAllowedReviewCadence === undefined
    ? Math.max(50, reviewCadence)
    : assertPositiveInt(raw.maxAllowedReviewCadence, 'maxAllowedReviewCadence');

  if (reviewCadence > maxAllowedReviewCadence) {
    throw new Error(
      `model-orchestrator config: reviewCadence (${reviewCadence}) cannot exceed maxAllowedReviewCadence (${maxAllowedReviewCadence})`,
    );
  }

  const maxReviewSteps = raw.maxReviewSteps === undefined
    ? 8
    : assertNonNegativeInt(raw.maxReviewSteps, 'maxReviewSteps');

  const failureHandbackThreshold = raw.failureHandbackThreshold === undefined
    ? 2
    : assertNonNegativeInt(raw.failureHandbackThreshold, 'failureHandbackThreshold');

  const reviewOnUserMessage = raw.reviewOnUserMessage === undefined
    ? true
    : Boolean(raw.reviewOnUserMessage);

  // When true (default), mutating file tools are refused in the lead phase so the strong model
  // puts key code snippets in the handoff brief and offloads repetitive edits/builds/tests to the executor.
  const blockWriteInLead = raw.blockWriteInLead === undefined
    ? true
    : Boolean(raw.blockWriteInLead);

  let writeTools: readonly string[] = DEFAULT_WRITE_TOOLS;
  if (raw.writeTools !== undefined) {
    if (!Array.isArray(raw.writeTools)) {
      throw new Error('model-orchestrator config: writeTools must be an array of tool names');
    }
    writeTools = Object.freeze(
      raw.writeTools.map((name, i) => assertNonEmptyString(name, `writeTools[${i}]`)),
    );
  }

  // Named after the actual division of labor (high-intelligence decisions vs routine high-IO execution),
  // avoiding the misleading "plan mode = prose-only doc" framing and colliding with built-in `exit_plan_mode`.
  const exitToolName = raw.exitToolName === undefined
    ? 'delegate_execution'
    : assertNonEmptyString(raw.exitToolName, 'exitToolName');
  const enterToolName = raw.enterToolName === undefined
    ? 'return_to_lead'
    : assertNonEmptyString(raw.enterToolName, 'enterToolName');
  const reviewToolName = raw.reviewToolName === undefined
    ? 'request_review'
    : assertNonEmptyString(raw.reviewToolName, 'reviewToolName');

  // Validate all three tool names as distinct up front so enabling `reviewer` later via `/orch`
  // cannot collide with an already-registered handoff tool.
  const names = [exitToolName, enterToolName, reviewToolName];
  if (new Set(names).size !== names.length) {
    throw new Error('model-orchestrator config: tool names (exitToolName, enterToolName, reviewToolName) must all differ');
  }

  // Slash command name (lowercase, no leading slash); set `false` or `""` to disable command registration.
  let commandName: string | null = 'orch';
  if (raw.commandName === false || raw.commandName === null || raw.commandName === '') {
    commandName = null;
  } else if (raw.commandName !== undefined) {
    const cleaned = assertNonEmptyString(raw.commandName, 'commandName').replace(/^\/+/, '').toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(cleaned)) {
      throw new Error(`model-orchestrator config: invalid commandName "${String(raw.commandName)}"`);
    }
    commandName = cleaned;
  }

  // `undefined` defers to `$DSH_HOME/orchestrator-overrides.json` once Cordis mounts;
  // explicit `false` / `null` / `""` opts out of persistence entirely.
  let overridesPath: string | null | undefined;
  if (raw.overridesPath === false || raw.overridesPath === null || raw.overridesPath === '') {
    overridesPath = null;
  } else if (raw.overridesPath === undefined) {
    overridesPath = undefined;
  } else {
    overridesPath = expandHome(assertNonEmptyString(raw.overridesPath, 'overridesPath'));
  }

  const initSessionWithPlanner = raw.initSessionWithPlanner === undefined
    ? true
    : Boolean(raw.initSessionWithPlanner);

  const injectGuidance = raw.injectGuidance === undefined
    ? true
    : Boolean(raw.injectGuidance);

  if (raw.defaultSessionEnabled !== undefined && typeof raw.defaultSessionEnabled !== 'boolean') {
    throw new Error('model-orchestrator config: defaultSessionEnabled must be a boolean');
  }
  const defaultSessionEnabled = raw.defaultSessionEnabled ?? true;

  let tracePath: string | null = null;
  if (raw.tracePath !== undefined && raw.tracePath !== null && raw.tracePath !== '') {
    tracePath = expandHome(assertNonEmptyString(raw.tracePath, 'tracePath'));
  }

  return Object.freeze({
    planner,
    executor,
    executors,
    defaultExecutor,
    reviewer,
    reviewCadence,
    maxAllowedReviewCadence,
    maxReviewSteps,
    failureHandbackThreshold,
    reviewOnUserMessage,
    blockWriteInLead,
    writeTools,
    exitToolName,
    enterToolName,
    reviewToolName,
    commandName,
    overridesPath,
    initSessionWithPlanner,
    injectGuidance,
    defaultSessionEnabled,
    tracePath,
  });
}

/**
 * Merge runtime role/cadence overrides onto the resolved base YAML config and re-validate.
 * Re-validating through `resolveConfig` guarantees `/orch` commands obey the same invariants
 * (non-empty strings, cadence bounds, distinct tool names) as static startup config.
 * Passing `null` for `reviewer` or an executor key explicitly deletes it.
 */
export function applyConfigOverrides(
  baseConfig: ResolvedModelOrchestratorConfig,
  overrides: RoleOverridePatch | null | undefined,
): ResolvedModelOrchestratorConfig {
  if (!overrides || typeof overrides !== 'object') return baseConfig;
  const nextExecutors: Record<string, ModelRoleConfig | null> = {
    ...baseConfig.executors,
    ...(overrides.executors ?? {}),
  };
  // Remove explicitly deleted executor tiers (`null`)
  for (const [k, v] of Object.entries(nextExecutors)) {
    if (v === null) delete nextExecutors[k];
  }
  const nextDefault = overrides.defaultExecutor ?? (
    Object.hasOwn(nextExecutors, baseConfig.defaultExecutor)
      ? baseConfig.defaultExecutor
      : Object.keys(nextExecutors)[0]
  );

  const rawMerged: Record<string, unknown> = {
    planner: overrides.planner ?? baseConfig.planner,
    executors: nextExecutors,
    defaultExecutor: nextDefault,
    reviewCadence: overrides.reviewCadence ?? baseConfig.reviewCadence,
    maxAllowedReviewCadence: baseConfig.maxAllowedReviewCadence,
    maxReviewSteps: overrides.maxReviewSteps ?? baseConfig.maxReviewSteps,
    failureHandbackThreshold: overrides.failureHandbackThreshold ?? baseConfig.failureHandbackThreshold,
    reviewOnUserMessage: baseConfig.reviewOnUserMessage,
    blockWriteInLead: baseConfig.blockWriteInLead,
    writeTools: [...baseConfig.writeTools],
    exitToolName: baseConfig.exitToolName,
    enterToolName: baseConfig.enterToolName,
    reviewToolName: baseConfig.reviewToolName,
    commandName: baseConfig.commandName ?? false,
    overridesPath: baseConfig.overridesPath === undefined ? undefined : (baseConfig.overridesPath ?? false),
    initSessionWithPlanner: baseConfig.initSessionWithPlanner,
    injectGuidance: baseConfig.injectGuidance,
    defaultSessionEnabled: overrides.defaultSessionEnabled ?? baseConfig.defaultSessionEnabled,
    ...(baseConfig.tracePath ? { tracePath: baseConfig.tracePath } : {}),
  };

  if (overrides.reviewer === null) {
    // explicitly disabled
  } else if (overrides.reviewer !== undefined) {
    rawMerged.reviewer = overrides.reviewer;
  } else if (baseConfig.reviewer) {
    rawMerged.reviewer = baseConfig.reviewer;
  }

  return resolveConfig(rawMerged);
}

export function roleToSelection(role: Readonly<ModelRoleConfig>): ModelSelection {
  return role.reasoningEffort !== undefined
    ? { provider: role.provider, model: role.model, reasoningEffort: role.reasoningEffort }
    : { provider: role.provider, model: role.model };
}

export function formatRole(role: Readonly<ModelRoleConfig>): string {
  const eff = role.reasoningEffort ? ` (${role.reasoningEffort})` : '';
  return `${role.provider}/${role.model}${eff}`;
}
