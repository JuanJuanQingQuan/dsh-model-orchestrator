/**
 * Durable session event type appended on phase transitions and checkpoint latches.
 * Kept compact so resuming a long session replays quickly without bloating logs.
 */
export const PLAN_EXECUTE_EVENT = 'model-orchestrator/state';

/**
 * Build initial per-session orchestration state.
 * Every fresh session starts in `plan` (read-only) so the planner model investigates
 * root causes and locks down contracts before any mutating tool can run.
 */
export function createInitialState(config) {
  return {
    phase: 'plan',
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
export function resolveCadence(requested, config) {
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
export function resolveExecutorName(requested, config) {
  if (requested === undefined || requested === null || requested === '') {
    return config.defaultExecutor;
  }
  if (typeof requested !== 'string' || !Object.hasOwn(config.executors, requested)) {
    throw new Error(
      `Unknown executor "${requested}". Available executors: ${Object.keys(config.executors).join(', ')}`,
    );
  }
  return requested;
}

/**
 * Transition `plan` (or `review`) -> `execute` on `delegate_execution`.
 * Intentionally rejects calls while already in `execute` so the executor model
 * cannot reset `execInvocations` or bypass its own `review_cadence` ceiling.
 */
export function exitPlanMode(state, { plan, executor, reviewCadence }, config, now = Date.now()) {
  if (state.phase === 'execute') {
    return {
      ok: false,
      error: `Already in execute phase. Call ${config.enterToolName} to return control to the lead model.`,
      state,
    };
  }
  if (typeof plan !== 'string' || plan.trim() === '') {
    return { ok: false, error: 'brief must be a non-empty string', state };
  }
  const executorName = resolveExecutorName(executor, config);
  const targetRole = config.executors[executorName];
  const effectiveCadence = resolveCadence(reviewCadence, config);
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
export function requestReview(state, { scope, summary }, config, now = Date.now()) {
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
  if (typeof scope !== 'string' || scope.trim() === '') {
    return { ok: false, error: 'scope must be a non-empty string', state };
  }
  return {
    ok: true,
    targetRole: config.reviewer,
    reviewSummary: typeof summary === 'string' && summary.trim() ? summary.trim() : null,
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
 * Execute or Review -> Plan transition triggered by `return_to_lead(reason)`.
 */
export function enterPlanMode(state, { reason }, config, now = Date.now()) {
  if (state.phase === 'plan') {
    return {
      ok: false,
      error: `Already on the lead model. Call ${config.exitToolName} once key decisions and code snippets are ready to delegate.`,
      state,
    };
  }
  if (typeof reason !== 'string' || reason.trim() === '') {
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
export function latchReviewDue(state, reason, noticeText) {
  if (state.phase === 'plan' || state.reviewDue) {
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
export function onAssistantStepCompleted(state, { calledEnterPlan, calledExitPlan, calledRequestReview }, config, now = Date.now()) {
  if (state.phase === 'plan' || calledEnterPlan || calledExitPlan || calledRequestReview) {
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
    const progressed = { ...state, execInvocations: nextCount };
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
  const progressed = { ...state, reviewInvocations: nextCount };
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
export function onToolOutcome(state, { toolName, isError, isGateDenial }, config) {
  if (
    state.phase !== 'execute' ||
    isGateDenial ||
    toolName === config.enterToolName ||
    toolName === config.exitToolName ||
    toolName === config.reviewToolName
  ) {
    return { latched: false, state };
  }

  if (!isError) {
    if (state.consecutiveFailures === 0) return { latched: false, state };
    return { latched: false, state: { ...state, consecutiveFailures: 0 } };
  }

  const failures = state.consecutiveFailures + 1;
  const updated = { ...state, consecutiveFailures: failures };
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
export function evaluateToolGate(state, toolName, config, writeToolSet) {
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

export function consumePendingNotice(state) {
  if (!state.pendingNotice) return { notice: null, state };
  return { notice: state.pendingNotice, state: { ...state, pendingNotice: null } };
}

export function toEventPayload(state) {
  return {
    phase: state.phase,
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

export function replayStateFromEvents(events, config) {
  let state = createInitialState(config);
  if (!Array.isArray(events)) return state;
  for (const event of events) {
    if (!event || event.type !== PLAN_EXECUTE_EVENT) continue;
    const p = event.payload ?? event.data ?? event;
    if (!p || (p.phase !== 'plan' && p.phase !== 'execute' && p.phase !== 'review')) continue;
    const activeExecutor =
      typeof p.activeExecutor === 'string' && Object.hasOwn(config.executors, p.activeExecutor)
        ? p.activeExecutor
        : null;
    state = {
      ...state,
      phase: p.phase,
      activeExecutor,
      execInvocations: Number.isInteger(p.execInvocations) && p.execInvocations >= 0 ? p.execInvocations : 0,
      reviewInvocations: Number.isInteger(p.reviewInvocations) && p.reviewInvocations >= 0 ? p.reviewInvocations : 0,
      reviewCadence:
        Number.isInteger(p.reviewCadence) && p.reviewCadence >= 0
          ? Math.min(p.reviewCadence, config.maxAllowedReviewCadence)
          : config.reviewCadence,
      reviewDue: Boolean(p.reviewDue),
      reviewDueReason: typeof p.reviewDueReason === 'string' ? p.reviewDueReason : null,
      consecutiveFailures:
        Number.isInteger(p.consecutiveFailures) && p.consecutiveFailures >= 0 ? p.consecutiveFailures : 0,
      switchCount: Number.isInteger(p.switchCount) && p.switchCount >= 0 ? p.switchCount : state.switchCount,
      lastReason: typeof p.lastReason === 'string' ? p.lastReason : null,
    };
  }
  return state;
}
