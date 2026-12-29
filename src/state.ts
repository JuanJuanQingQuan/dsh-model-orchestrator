import type { ModelRoleConfig, ResolvedModelOrchestratorConfig } from './config.js';

export type ModelOrchestratorPhase = 'plan' | 'execute' | 'review';

export interface ModelOrchestratorState {
  phase: ModelOrchestratorPhase;
  enabled: boolean;
  activeExecutor: string | null;
  execInvocations: number;
  reviewInvocations: number;
  reviewCadence: number;
  reviewDue: boolean;
  reviewDueReason: string | null;
  consecutiveFailures: number;
  switchCount: number;
  lastReason: string | null;
  lastHandoffAt: number | null;
  pendingNotice: string | null;
}

export type ExitPlanResult =
  | {
      ok: true;
      executorName: string;
      targetRole: Readonly<ModelRoleConfig>;
      state: ModelOrchestratorState;
    }
  | { ok: false; error: string; state: ModelOrchestratorState };

export type RequestReviewResult =
  | {
      ok: true;
      targetRole: Readonly<ModelRoleConfig>;
      reviewSummary: string | null;
      state: ModelOrchestratorState;
    }
  | { ok: false; error: string; state: ModelOrchestratorState };

export type EnterPlanResult =
  | {
      ok: true;
      targetRole: Readonly<ModelRoleConfig>;
      state: ModelOrchestratorState;
    }
  | { ok: false; error: string; state: ModelOrchestratorState };

export interface AssistantStepResult {
  action: 'none' | 'counted' | 'latch_review_due' | 'plan_handback';
  state: ModelOrchestratorState;
  targetRole: Readonly<ModelRoleConfig> | null;
}

/**
 * Legacy durable session event type retained strictly for read-only replay of older transcripts.
 * Active transitions are kept in memory rather than appended into DSH's strict core session log.
 */
export const PLAN_EXECUTE_EVENT = 'model-orchestrator/state';

/**
 * Build initial per-session orchestration state.
 * Every fresh session starts in `plan` (read-only) so the planner model investigates
 * root causes and locks down contracts before any mutating tool can run.
 */
export function disabledMessage(config: ResolvedModelOrchestratorConfig): string {
  const hint = config.commandName ? `Run /${config.commandName} on` : 'Use the Web UI';
  return `Model orchestration is disabled for this session. ${hint} to enable it first.`;
}

export function createInitialState(config: ResolvedModelOrchestratorConfig): ModelOrchestratorState {
  return {
    phase: 'plan',
    enabled: config.defaultSessionEnabled,
    activeExecutor: null,
    execInvocations: 0,
    reviewInvocations: 0,
    reviewCadence: config.reviewCadence,
    reviewDue: false,
    reviewDueReason: null,
    consecutiveFailures: 0,
    switchCount: 0,
    lastReason: null,
    lastHandoffAt: null,
    pendingNotice: null,
  };
}

/**
 * Resolve per-plan `review_cadence` passed to `delegate_execution`.
 * Only operator config may set `0` to disable periodic checkpoints; model-supplied
 * overrides must be positive integers (`>= 1`) so the model cannot turn off supervision.
 */
export function resolveCadence(
  requested: number | null | undefined,
  config: ResolvedModelOrchestratorConfig,
): number {
  if (requested === undefined || requested === null) {
    return config.reviewCadence;
  }
  if (!Number.isInteger(requested) || requested <= 0) {
    throw new Error('review_cadence override must be a positive integer (>= 1)');
  }
  if (requested > config.maxAllowedReviewCadence) {
    return config.maxAllowedReviewCadence;
  }
  return requested;
}

/**
 * Resolve a requested executor role name from config.executors.
 */
export function resolveExecutorName(
  requested: string | null | undefined,
  config: ResolvedModelOrchestratorConfig,
): string {
  if (requested === undefined || requested === null || requested === '') {
    return config.defaultExecutor;
  }
  if (typeof requested !== 'string' || !Object.hasOwn(config.executors, requested)) {
    throw new Error(
      `Unknown executor "${String(requested)}". Available executors: ${Object.keys(config.executors).join(', ')}`,
    );
  }
  return requested;
}

/**
 * Transition `plan` (or `review`) -> `execute` on `delegate_execution`.
 * Intentionally rejects calls while already in `execute` so the executor model
 * cannot reset `execInvocations` or bypass its own `review_cadence` ceiling.
 */
export function exitPlanMode(
  state: ModelOrchestratorState,
  input: { plan?: unknown; executor?: string | null; reviewCadence?: number | null },
  config: ResolvedModelOrchestratorConfig,
  now = Date.now(),
): ExitPlanResult {
  if (!state.enabled) {
    return { ok: false, error: disabledMessage(config), state };
  }
  if (state.phase === 'execute') {
    return {
      ok: false,
      error: `Already in execute phase. Call ${config.enterToolName} to return control to the lead model.`,
      state,
    };
  }
  if (typeof input.plan !== 'string' || input.plan.trim() === '') {
    return { ok: false, error: 'brief must be a non-empty string', state };
  }
  const executorName = resolveExecutorName(input.executor, config);
  const targetRole = config.executors[executorName]!;
  const effectiveCadence = resolveCadence(input.reviewCadence, config);
  return {
    ok: true,
    executorName,
    targetRole,
    state: {
      ...state,
      phase: 'execute',
      activeExecutor: executorName,
      execInvocations: 0,
      reviewInvocations: 0,
      reviewCadence: effectiveCadence,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: state.switchCount + 1,
      lastReason: config.exitToolName,
      lastHandoffAt: now,
      pendingNotice: null,
    },
  };
}

/**
 * Plan or Execute -> Review transition triggered by `request_review(scope, summary?)`.
 * Review phase is strictly read-only.
 */
export function requestReview(
  state: ModelOrchestratorState,
  input: { scope?: unknown; summary?: unknown },
  config: ResolvedModelOrchestratorConfig,
  now = Date.now(),
): RequestReviewResult {
  if (!state.enabled) {
    return { ok: false, error: disabledMessage(config), state };
  }
  if (!config.reviewer) {
    return { ok: false, error: 'reviewer role is not configured', state };
  }
  if (state.phase === 'review') {
    return {
      ok: false,
      error: `Already in review phase. Call ${config.enterToolName} to return to plan mode.`,
      state,
    };
  }
  if (typeof input.scope !== 'string' || input.scope.trim() === '') {
    return { ok: false, error: 'scope must be a non-empty string', state };
  }
  return {
    ok: true,
    targetRole: config.reviewer,
    reviewSummary: typeof input.summary === 'string' && input.summary.trim() ? input.summary.trim() : null,
    state: {
      ...state,
      phase: 'review',
      activeExecutor: null,
      execInvocations: 0,
      reviewInvocations: 0,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: state.switchCount + 1,
      lastReason: 'request_review',
      lastHandoffAt: now,
      pendingNotice: null,
    },
  };
}

/**
 * Execute or Review -> Plan transition triggered by `return_to_lead(report)`.
 */
export function enterPlanMode(
  state: ModelOrchestratorState,
  input: { reason?: unknown },
  config: ResolvedModelOrchestratorConfig,
  now = Date.now(),
): EnterPlanResult {
  if (!state.enabled) {
    return { ok: false, error: disabledMessage(config), state };
  }
  if (state.phase === 'plan') {
    return {
      ok: false,
      error: `Already on the lead model. Call ${config.exitToolName} once key decisions and code snippets are ready to delegate.`,
      state,
    };
  }
  if (typeof input.reason !== 'string' || input.reason.trim() === '') {
    return { ok: false, error: 'report must be a non-empty status report string', state };
  }
  return {
    ok: true,
    targetRole: config.planner,
    state: {
      ...state,
      phase: 'plan',
      activeExecutor: null,
      execInvocations: 0,
      reviewInvocations: 0,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: state.switchCount + 1,
      lastReason: config.enterToolName,
      lastHandoffAt: now,
      pendingNotice: null,
    },
  };
}

/**
 * Stage-1 checkpoint enforcement: latch `reviewDue=true` without switching models yet.
 * Keeping the active model for one final turn lets `plan_mode_gate` block every tool
 * except `return_to_lead`, compelling a structured status report before the planner
 * resumes. If that turn produces plain text instead, `onAssistantStepCompleted` triggers
 * Stage-2 `PlanHandback` to forcibly switch control back to `planner`.
 */
export function latchReviewDue(
  state: ModelOrchestratorState,
  reason: string,
  noticeText: string,
): { latched: boolean; state: ModelOrchestratorState } {
  if (!state.enabled || state.phase === 'plan' || state.reviewDue) {
    return { latched: false, state };
  }
  return {
    latched: true,
    state: {
      ...state,
      reviewDue: true,
      reviewDueReason: reason,
      pendingNotice: noticeText,
    },
  };
}

/**
 * Advance invocation counters after each `assistant/message` completes.
 * Skips counting when the same message already invoked a handoff tool so voluntary
 * transitions are not raced by a step-cap latch. If `reviewDue` was already latched
 * and the active model emitted plain text instead of calling `return_to_lead`,
 * triggers `PlanHandback` to forcibly switch control back to `planner`.
 */
export function onAssistantStepCompleted(
  state: ModelOrchestratorState,
  calls: { calledEnterPlan: boolean; calledExitPlan: boolean; calledRequestReview: boolean },
  config: ResolvedModelOrchestratorConfig,
  now = Date.now(),
): AssistantStepResult {
  if (
    !state.enabled ||
    state.phase === 'plan' ||
    calls.calledEnterPlan ||
    calls.calledExitPlan ||
    calls.calledRequestReview
  ) {
    return { action: 'none', state, targetRole: null };
  }

  // PlanHandback: executor/reviewer ignored reviewDue gate and emitted plain text.
  if (state.reviewDue) {
    const reasonLabel = state.reviewDueReason ?? 'review_due';
    const prevPhase = state.phase;
    return {
      action: 'plan_handback',
      targetRole: config.planner,
      state: {
        ...state,
        phase: 'plan',
        activeExecutor: null,
        execInvocations: 0,
        reviewInvocations: 0,
        reviewDue: false,
        reviewDueReason: null,
        consecutiveFailures: 0,
        switchCount: state.switchCount + 1,
        lastReason: `plan_handback:${prevPhase}:${reasonLabel}`,
        lastHandoffAt: now,
        pendingNotice:
          `[plan review] PlanHandback forced switch back to planner from ${prevPhase} (${reasonLabel}): ` +
          `the model replied without calling ${config.enterToolName}. Review actual state/diffs before proceeding.`,
      },
    };
  }

  if (state.phase === 'execute') {
    const nextCount = state.execInvocations + 1;
    const progressed: ModelOrchestratorState = { ...state, execInvocations: nextCount };
    if (progressed.reviewCadence > 0 && nextCount >= progressed.reviewCadence) {
      const notice =
        `[plan review due] ${nextCount} invocations of the execution model have run ` +
        `(review_cadence=${progressed.reviewCadence}). All tools except \`${config.enterToolName}\` are now refused. ` +
        `Call \`${config.enterToolName}\` immediately with a concise status report covering completed steps, ` +
        'verification results, failures/risks, remaining work, and decisions needed.';
      const { state: latched } = latchReviewDue(progressed, 'cadence_cap', notice);
      return { action: 'latch_review_due', state: latched, targetRole: null };
    }
    return { action: 'counted', state: progressed, targetRole: null };
  }

  // review phase step counting
  const nextCount = state.reviewInvocations + 1;
  const progressed: ModelOrchestratorState = { ...state, reviewInvocations: nextCount };
  if (config.maxReviewSteps > 0 && nextCount >= config.maxReviewSteps) {
    const notice =
      `[plan review due] ${nextCount} invocations of the reviewer model have run ` +
      `(maxReviewSteps=${config.maxReviewSteps}). All tools except \`${config.enterToolName}\` are now refused. ` +
      `Call \`${config.enterToolName}\` immediately with evidence-backed findings gathered so far.`;
    const { state: latched } = latchReviewDue(progressed, 'review_step_cap', notice);
    return { action: 'latch_review_due', state: latched, targetRole: null };
  }
  return { action: 'counted', state: progressed, targetRole: null };
}

/**
 * Track final tool outcomes during `execute` to trigger failure-based handbacks.
 * Gate denials and handoff tools are ignored so a blocked probe or invalid handoff
 * argument never inflates `consecutiveFailures` prematurely.
 */
export function onToolOutcome(
  state: ModelOrchestratorState,
  outcome: { toolName: string; isError: boolean; isGateDenial: boolean },
  config: ResolvedModelOrchestratorConfig,
): { latched: boolean; state: ModelOrchestratorState } {
  if (
    !state.enabled ||
    state.phase !== 'execute' ||
    outcome.isGateDenial ||
    outcome.toolName === config.enterToolName ||
    outcome.toolName === config.exitToolName ||
    outcome.toolName === config.reviewToolName
  ) {
    return { latched: false, state };
  }

  if (!outcome.isError) {
    if (state.consecutiveFailures === 0) return { latched: false, state };
    return { latched: false, state: { ...state, consecutiveFailures: 0 } };
  }

  const failures = state.consecutiveFailures + 1;
  const updated: ModelOrchestratorState = { ...state, consecutiveFailures: failures };
  if (config.failureHandbackThreshold > 0 && failures >= config.failureHandbackThreshold) {
    const notice =
      `[plan review due] ${failures} consecutive tool failures occurred in execute phase ` +
      `(threshold=${config.failureHandbackThreshold}). All tools except \`${config.enterToolName}\` are now refused. ` +
      `Call \`${config.enterToolName}\` immediately with failure evidence and root-cause clues.`;
    return latchReviewDue(updated, 'consecutive_failures', notice);
  }
  return { latched: false, state: updated };
}

/**
 * Check `plan_mode_gate` for a proposed tool call.
 * Returns a model-facing denial string or undefined if allowed.
 */
export function evaluateToolGate(
  state: ModelOrchestratorState,
  toolName: string,
  config: ResolvedModelOrchestratorConfig,
  writeToolSet: ReadonlySet<string>,
): string | undefined {
  if (!state.enabled) return undefined;

  // reviewDue latched in execute or review: refuse every tool except return_to_lead.
  if (state.phase !== 'plan' && state.reviewDue) {
    if (toolName !== config.enterToolName) {
      return (
        `[plan review due] plan_mode_gate: \`${toolName}\` is refused because a review checkpoint is latched ` +
        `(reason: ${state.reviewDueReason ?? 'review_due'}). ` +
        `Call \`${config.enterToolName}\` with your structured report now.`
      );
    }
    return undefined;
  }

  if (state.phase === 'plan') {
    if (config.blockWriteInLead !== false && writeToolSet.has(toolName)) {
      return (
        `execution_gate: \`${toolName}\` is blocked in LEAD phase to avoid spending strong-model tokens on routine edits. ` +
        `Include the core code snippets/pseudocode and verification steps in \`${config.exitToolName}\` to delegate application and tests to the executor.`
      );
    }
    return undefined;
  }

  if (state.phase === 'review') {
    if (writeToolSet.has(toolName)) {
      return (
        `plan_mode_gate: \`${toolName}\` is refused in REVIEW mode (read-only). ` +
        `Report evidence-backed findings via \`${config.enterToolName}\` without modifying workspace files.`
      );
    }
    return undefined;
  }

  return undefined;
}

export function consumePendingNotice(
  state: ModelOrchestratorState,
): { notice: string | null; state: ModelOrchestratorState } {
  if (!state.pendingNotice) return { notice: null, state };
  return { notice: state.pendingNotice, state: { ...state, pendingNotice: null } };
}

export function toEventPayload(state: ModelOrchestratorState): Omit<ModelOrchestratorState, 'lastHandoffAt' | 'pendingNotice'> {
  return {
    phase: state.phase,
    enabled: state.enabled,
    activeExecutor: state.activeExecutor,
    execInvocations: state.execInvocations,
    reviewInvocations: state.reviewInvocations,
    reviewCadence: state.reviewCadence,
    reviewDue: state.reviewDue,
    reviewDueReason: state.reviewDueReason,
    consecutiveFailures: state.consecutiveFailures,
    switchCount: state.switchCount,
    lastReason: state.lastReason,
  };
}

function parseToolArguments(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function inspectReplayAssistantHandoffs(
  event: Record<string, unknown>,
  config: ResolvedModelOrchestratorConfig,
): { calledEnterPlan: boolean; calledExitPlan: boolean; calledRequestReview: boolean } {
  const data = (event.data ?? null) as Record<string, unknown> | null;
  const msg = (data?.message ?? event.message ?? null) as Record<string, unknown> | null;
  const content = msg?.content ?? event.content;
  if (!Array.isArray(content)) {
    return { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false };
  }
  let calledEnterPlan = false;
  let calledExitPlan = false;
  let calledRequestReview = false;
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block as Record<string, unknown>;
    if (b.type !== 'tool-call') continue;
    if (b.name === config.enterToolName) calledEnterPlan = true;
    if (b.name === config.exitToolName) calledExitPlan = true;
    if (config.reviewer && b.name === config.reviewToolName) calledRequestReview = true;
  }
  return { calledEnterPlan, calledExitPlan, calledRequestReview };
}

/**
 * Determine whether a session already has orchestration-relevant transcript history
 * (either legacy `model-orchestrator/state` events or native DSH 0.3.x turn events).
 */
export function hasSessionHistory(
  events: unknown,
  config: ResolvedModelOrchestratorConfig,
): boolean {
  if (!Array.isArray(events)) return false;
  for (const rawEvent of events) {
    if (!rawEvent || typeof rawEvent !== 'object') continue;
    const event = rawEvent as Record<string, unknown>;
    if (event.type === PLAN_EXECUTE_EVENT || event.type === 'assistant/message') {
      return true;
    }
    if (event.type === 'tool/call') {
      const data = (event.data ?? event) as Record<string, unknown>;
      const name = data.name;
      if (
        name === config.exitToolName ||
        name === config.enterToolName ||
        (config.reviewer && name === config.reviewToolName)
      ) {
        return true;
      }
    }
  }
  return false;
}

// DSH logs a call before dispatch. A rejected call is not a handoff. Match
// backwards so reused call IDs in earlier turns cannot erase a successful call.
export function failedToolCalls(events: readonly unknown[]): Set<unknown> {
  const failed = new Set<unknown>();
  const pending = new Set<string>();
  for (let i = events.length - 1; i >= 0; --i) {
    const event = events[i] as Record<string, any> | null;
    if (!event) continue;
    const data = event.data ?? event;
    if (event.type === 'tool/result') {
      const msg = data.message;
      const id = msg?.toolCallId ?? msg?.source?.callId ?? data.callId ?? data.toolCallId;
      if (id && (msg?.isError || data.isError || data.error)) pending.add(id);
    } else if (event.type === 'tool/call' && pending.delete(data.callId ?? data.toolCallId ?? data.id)) {
      failed.add(event);
    }
  }
  return failed;
}

/**
 * Reconstruct session phase and counters from transcript events on resume.
 * Supports both legacy `model-orchestrator/state` snapshots and native DSH 0.3.x
 * `tool/call` + `assistant/message` events without writing custom events into the log.
 */
export function replayStateFromEvents(
  events: unknown,
  config: ResolvedModelOrchestratorConfig,
): ModelOrchestratorState {
  let state = createInitialState(config);
  if (!Array.isArray(events)) return state;
  const failed = failedToolCalls(events);
  for (const rawEvent of events) {
    if (!rawEvent || typeof rawEvent !== 'object') continue;
    const event = rawEvent as Record<string, unknown>;
    if (event.type === PLAN_EXECUTE_EVENT) {
      const p = (event.payload ?? event.data ?? event) as Record<string, unknown>;
      if (!p || (p.phase !== 'plan' && p.phase !== 'execute' && p.phase !== 'review')) continue;
      const activeExecutor =
        typeof p.activeExecutor === 'string' && Object.hasOwn(config.executors, p.activeExecutor)
          ? p.activeExecutor
          : null;
      state = {
        ...state,
        phase: p.phase,
        ...(typeof p.enabled === 'boolean' ? { enabled: p.enabled } : {}),
        activeExecutor,
        execInvocations:
          typeof p.execInvocations === 'number' && Number.isInteger(p.execInvocations) && p.execInvocations >= 0
            ? p.execInvocations
            : 0,
        reviewInvocations:
          typeof p.reviewInvocations === 'number' && Number.isInteger(p.reviewInvocations) && p.reviewInvocations >= 0
            ? p.reviewInvocations
            : 0,
        reviewCadence:
          typeof p.reviewCadence === 'number' && Number.isInteger(p.reviewCadence) && p.reviewCadence >= 0
            ? Math.min(p.reviewCadence, config.maxAllowedReviewCadence)
            : config.reviewCadence,
        reviewDue: Boolean(p.reviewDue),
        reviewDueReason: typeof p.reviewDueReason === 'string' ? p.reviewDueReason : null,
        consecutiveFailures:
          typeof p.consecutiveFailures === 'number' &&
          Number.isInteger(p.consecutiveFailures) &&
          p.consecutiveFailures >= 0
            ? p.consecutiveFailures
            : 0,
        switchCount:
          typeof p.switchCount === 'number' && Number.isInteger(p.switchCount) && p.switchCount >= 0
            ? p.switchCount
            : state.switchCount,
        lastReason: typeof p.lastReason === 'string' ? p.lastReason : null,
      };
      continue;
    }

    if (event.type === 'assistant/message') {
      const calls = inspectReplayAssistantHandoffs(event, config);
      const stepOutcome = onAssistantStepCompleted(state, calls, config);
      state = { ...stepOutcome.state, pendingNotice: null };
      continue;
    }

    if (event.type === 'tool/call') {
      if (!state.enabled || failed.has(event)) continue;
      const data = (event.data ?? event) as Record<string, unknown>;
      const name = data.name;
      const args = parseToolArguments(data.arguments);
      if (name === config.exitToolName) {
        const execArg = typeof args?.executor === 'string' && Object.hasOwn(config.executors, args.executor)
          ? args.executor
          : undefined;
        const rawCadence = args?.review_cadence;
        const cadenceArg = typeof rawCadence === 'number' && Number.isInteger(rawCadence) && rawCadence > 0
          ? rawCadence
          : undefined;
        const brief = typeof args?.brief === 'string' && args.brief.trim() ? args.brief : '(replayed)';
        const res = exitPlanMode(state, { plan: brief, executor: execArg, reviewCadence: cadenceArg }, config);
        if (res.ok) state = res.state;
      } else if (config.reviewer && name === config.reviewToolName) {
        const scope = typeof args?.scope === 'string' && args.scope.trim() ? args.scope : '(replayed)';
        const summary = typeof args?.summary === 'string' ? args.summary : undefined;
        const res = requestReview(state, { scope, summary }, config);
        if (res.ok) state = res.state;
      } else if (name === config.enterToolName) {
        const report = typeof args?.report === 'string' && args.report.trim() ? args.report : '(replayed)';
        const res = enterPlanMode(state, { reason: report }, config);
        if (res.ok) state = res.state;
      }
    }
  }
  return state;
}
