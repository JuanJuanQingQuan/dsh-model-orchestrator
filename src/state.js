export const PLAN_EXECUTE_EVENT = 'plan-execute/state';

/**
 * Build initial per-session orchestration state.
 * Always starts in `plan` phase (read-only) with planner model.
 */
export function createInitialState(config) {
  return {
    phase: 'plan',
    execInvocations: 0,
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
 * Resolve requested per-plan review_cadence (0 disables periodic review).
 */
export function resolveCadence(requested, config) {
  if (requested === undefined || requested === null) {
    return config.reviewCadence;
  }
  if (!Number.isInteger(requested) || requested < 0) {
    throw new Error('review_cadence must be a non-negative integer');
  }
  if (requested > config.maxAllowedReviewCadence) {
    return config.maxAllowedReviewCadence;
  }
  return requested;
}

/**
 * Plan -> Execute transition triggered by `exit_plan_mode(plan, review_cadence?)`.
 * Rejected while already in execute phase to prevent self-resetting cadence/gates.
 */
export function exitPlanMode(state, { plan, reviewCadence }, config, now = Date.now()) {
  if (state.phase === 'execute') {
    return {
      ok: false,
      error: `Already in execute phase. Call ${config.enterToolName} to return to plan mode.`,
      state,
    };
  }
  if (typeof plan !== 'string' || plan.trim() === '') {
    return { ok: false, error: 'plan must be a non-empty string', state };
  }
  const effectiveCadence = resolveCadence(reviewCadence, config);
  return {
    ok: true,
    targetRole: config.executor,
    state: {
      ...state,
      phase: 'execute',
      execInvocations: 0,
      reviewCadence: effectiveCadence,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: state.switchCount + 1,
      lastReason: 'exit_plan_mode',
      lastHandoffAt: now,
      pendingNotice: null,
    },
  };
}

/**
 * Execute -> Plan transition triggered by `enter_plan_mode(reason)`.
 */
export function enterPlanMode(state, { reason }, config, now = Date.now()) {
  if (state.phase === 'plan') {
    return {
      ok: false,
      error: `Already in plan phase. Call ${config.exitToolName} once the plan is ready.`,
      state,
    };
  }
  if (typeof reason !== 'string' || reason.trim() === '') {
    return { ok: false, error: 'reason must be a non-empty status report string', state };
  }
  return {
    ok: true,
    targetRole: config.planner,
    state: {
      ...state,
      phase: 'plan',
      execInvocations: 0,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: state.switchCount + 1,
      lastReason: 'enter_plan_mode',
      lastHandoffAt: now,
      pendingNotice: null,
    },
  };
}

/**
 * Latch reviewDue=true during execute phase (due to cadence cap, repeated failures, or user message).
 * Does NOT immediately switch models — plan_mode_gate refuses all tools except enter_plan_mode
 * so the executor produces a structured status report first; if it ignores the gate and emits
 * plain text, PlanHandback force-switches back to the planner.
 */
export function latchReviewDue(state, reason, noticeText) {
  if (state.phase !== 'execute' || state.reviewDue) {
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
 * Record one completed assistant invocation in execute phase.
 * If reviewDue was ALREADY latched and the executor ignored it (no enter_plan_mode call),
 * triggers PlanHandback: forces immediate switch back to planner.
 */
export function onAssistantStepCompleted(state, { calledEnterPlan, calledExitPlan }, config, now = Date.now()) {
  if (state.phase !== 'execute' || calledEnterPlan || calledExitPlan) {
    return { action: 'none', state, targetRole: null };
  }

  // PlanHandback: executor ignored reviewDue gate and responded without calling enter_plan_mode.
  if (state.reviewDue) {
    const reasonLabel = state.reviewDueReason ?? 'review_due';
    return {
      action: 'plan_handback',
      targetRole: config.planner,
      state: {
        ...state,
        phase: 'plan',
        execInvocations: 0,
        reviewDue: false,
        reviewDueReason: null,
        consecutiveFailures: 0,
        switchCount: state.switchCount + 1,
        lastReason: `plan_handback:${reasonLabel}`,
        lastHandoffAt: now,
        pendingNotice:
          `[plan review] PlanHandback forced switch back to planner (${reasonLabel}): ` +
          `the execution model replied without calling ${config.enterToolName}. ` +
          'Review actual workspace state/diffs before proceeding.',
      },
    };
  }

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

/**
 * Track tool execution outcome in execute phase.
 * Consecutive failures reaching failureHandbackThreshold latch reviewDue.
 * Ignores handoff tools and gate-denial errors so a blocked call doesn't distort counts.
 */
export function onToolOutcome(state, { toolName, isError, isGateDenial }, config) {
  if (
    state.phase !== 'execute' ||
    isGateDenial ||
    toolName === config.enterToolName ||
    toolName === config.exitToolName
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
  if (state.phase === 'plan') {
    if (writeToolSet.has(toolName)) {
      return (
        `plan_mode_gate: \`${toolName}\` is refused in PLAN mode (read-only). ` +
        `Finish root-cause analysis and call \`${config.exitToolName}\` with a concrete plan before editing files.`
      );
    }
    return undefined;
  }

  // execute phase with reviewDue latched: refuse every tool except enter_plan_mode.
  if (state.phase === 'execute' && state.reviewDue) {
    if (toolName !== config.enterToolName) {
      return (
        `[plan review due] plan_mode_gate: \`${toolName}\` is refused because a review checkpoint is latched ` +
        `(reason: ${state.reviewDueReason ?? 'review_due'}). ` +
        `Call \`${config.enterToolName}\` with your structured status report now.`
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
    execInvocations: state.execInvocations,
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
    if (!p || (p.phase !== 'plan' && p.phase !== 'execute')) continue;
    state = {
      ...state,
      phase: p.phase,
      execInvocations: Number.isInteger(p.execInvocations) && p.execInvocations >= 0 ? p.execInvocations : 0,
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
