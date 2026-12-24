import os from 'node:os';
import path from 'node:path';

export const DEFAULT_WRITE_TOOLS = Object.freeze([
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
  'reviewCadence',
  'maxAllowedReviewCadence',
  'failureHandbackThreshold',
  'reviewOnUserMessage',
  'writeTools',
  'exitToolName',
  'enterToolName',
  'initSessionWithPlanner',
  'injectGuidance',
  'tracePath',
]);

const ALLOWED_ROLE_KEYS = new Set(['provider', 'model', 'reasoningEffort']);

function assertPlainObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`plan-execute config: ${label} must be a plain object`);
  }
}

function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`plan-execute config: ${label} must be a non-empty string`);
  }
  return value.trim();
}

function assertNonNegativeInt(value, label) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`plan-execute config: ${label} must be a non-negative integer`);
  }
  return value;
}

function assertPositiveInt(value, label) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`plan-execute config: ${label} must be a positive integer`);
  }
  return value;
}

function resolveRole(raw, label) {
  assertPlainObject(raw, label);
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_ROLE_KEYS.has(key)) {
      throw new Error(`plan-execute config: unknown key ${label}.${key}`);
    }
  }
  const role = {
    provider: assertNonEmptyString(raw.provider, `${label}.provider`),
    model: assertNonEmptyString(raw.model, `${label}.model`),
  };
  if (raw.reasoningEffort !== undefined) {
    role.reasoningEffort = assertNonEmptyString(raw.reasoningEffort, `${label}.reasoningEffort`);
  }
  return Object.freeze(role);
}

function expandHome(filePath) {
  if (filePath === '~') return os.homedir();
  if (filePath.startsWith('~/')) return path.join(os.homedir(), filePath.slice(2));
  return filePath;
}

/**
 * Validate and normalize Plan-Execute config.
 * Fails fast on missing/invalid/unknown fields.
 */
export function resolveConfig(raw) {
  assertPlainObject(raw, 'root');
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      throw new Error(`plan-execute config: unknown key "${key}"`);
    }
  }

  const planner = resolveRole(raw.planner, 'planner');
  const executor = resolveRole(raw.executor, 'executor');

  // Default 15 steps; 0 disables periodic cadence handback (failure/user-interrupt still work).
  const reviewCadence = raw.reviewCadence === undefined
    ? 15
    : assertNonNegativeInt(raw.reviewCadence, 'reviewCadence');

  const maxAllowedReviewCadence = raw.maxAllowedReviewCadence === undefined
    ? Math.max(50, reviewCadence)
    : assertPositiveInt(raw.maxAllowedReviewCadence, 'maxAllowedReviewCadence');

  if (reviewCadence > maxAllowedReviewCadence) {
    throw new Error(
      `plan-execute config: reviewCadence (${reviewCadence}) cannot exceed maxAllowedReviewCadence (${maxAllowedReviewCadence})`,
    );
  }

  // 0 disables consecutive-failure auto-latch; default 2.
  const failureHandbackThreshold = raw.failureHandbackThreshold === undefined
    ? 2
    : assertNonNegativeInt(raw.failureHandbackThreshold, 'failureHandbackThreshold');

  const reviewOnUserMessage = raw.reviewOnUserMessage === undefined
    ? true
    : Boolean(raw.reviewOnUserMessage);

  let writeTools = DEFAULT_WRITE_TOOLS;
  if (raw.writeTools !== undefined) {
    if (!Array.isArray(raw.writeTools)) {
      throw new Error('plan-execute config: writeTools must be an array of tool names');
    }
    writeTools = Object.freeze(
      raw.writeTools.map((name, i) => assertNonEmptyString(name, `writeTools[${i}]`)),
    );
  }

  const exitToolName = raw.exitToolName === undefined
    ? 'exit_plan_mode'
    : assertNonEmptyString(raw.exitToolName, 'exitToolName');
  const enterToolName = raw.enterToolName === undefined
    ? 'enter_plan_mode'
    : assertNonEmptyString(raw.enterToolName, 'enterToolName');

  if (exitToolName === enterToolName) {
    throw new Error('plan-execute config: exitToolName and enterToolName must differ');
  }

  const initSessionWithPlanner = raw.initSessionWithPlanner === undefined
    ? true
    : Boolean(raw.initSessionWithPlanner);

  const injectGuidance = raw.injectGuidance === undefined
    ? true
    : Boolean(raw.injectGuidance);

  let tracePath = null;
  if (raw.tracePath !== undefined && raw.tracePath !== null && raw.tracePath !== '') {
    tracePath = expandHome(assertNonEmptyString(raw.tracePath, 'tracePath'));
  }

  return Object.freeze({
    planner,
    executor,
    reviewCadence,
    maxAllowedReviewCadence,
    failureHandbackThreshold,
    reviewOnUserMessage,
    writeTools,
    exitToolName,
    enterToolName,
    initSessionWithPlanner,
    injectGuidance,
    tracePath,
  });
}

export function roleToSelection(role) {
  return role.reasoningEffort !== undefined
    ? { provider: role.provider, model: role.model, reasoningEffort: role.reasoningEffort }
    : { provider: role.provider, model: role.model };
}

export function formatRole(role) {
  const eff = role.reasoningEffort ? ` (${role.reasoningEffort})` : '';
  return `${role.provider}/${role.model}${eff}`;
}
