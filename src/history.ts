import fs from 'node:fs';
import { formatRole, type ResolvedModelOrchestratorConfig } from './config.js';
import {
  PLAN_EXECUTE_EVENT,
  createInitialState,
  failedToolCalls,
  enterPlanMode,
  exitPlanMode,
  onAssistantStepCompleted,
  requestReview,
  type ModelOrchestratorPhase,
  type ModelOrchestratorState,
} from './state.js';
import { extractUsage } from './trace.js';

export interface PhaseTotals {
  steps: number;
  durationMs: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

export interface HandoffRecord {
  index: number;
  seq: number | null;
  time: number | null;
  turn: number | null;
  step: number | null;
  fromPhase: ModelOrchestratorPhase;
  toPhase: ModelOrchestratorPhase;
  toolName: string;
  executor: string | null;
  targetModel: string;
  summaryPayload: string | null;
  forced: boolean;
  reason: string | null;
}

export interface ToolCallDetail {
  name: string;
  argsPreview: string | null;
}

export interface StepRecord {
  index: number;
  seq: number | null;
  time: number | null;
  turn: number | null;
  step: number | null;
  phase: ModelOrchestratorPhase;
  activeExecutor: string | null;
  provider: string | null;
  model: string | null;
  durationMs: number | null;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheHitRatio: number | null;
  gateDeniedTools: string[];
  handoffTool: string | null;
  toolCalls: string[];
  toolCallDetails: ToolCallDetail[];
  textPreview: string | null;
  fullText: string | null;
}

export interface SessionOrchestrationSnapshot {
  currentState: ModelOrchestratorState & {
    activeModel: string;
    activeRoleLabel: string;
  };
  totalSteps: number;
  totalDurationMs: number;
  totalUncachedInputTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  overallCacheHitRatio: number | null;
  phaseTotals: Record<ModelOrchestratorPhase, PhaseTotals>;
  handoffs: HandoffRecord[];
  steps: StepRecord[];
}

export interface TraceModelAggregate {
  route: string;
  steps: number;
  durationMs: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  cacheHitRatio: number | null;
}

export interface TraceRecentEvent {
  ts: string | null;
  sessionId: string | null;
  event: string;
  phase: string | null;
  activeExecutor: string | null;
  target: string | null;
  reason: string | null;
  toolName: string | null;
}

export interface TraceSessionSummary {
  sessionId: string;
  firstTs: string | null;
  lastTs: string | null;
  steps: number;
  switches: number;
  gateDenials: number;
  planHandbacks: number;
  durationMs: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  cacheHitRatio: number | null;
  models: string[];
  latestEvent: string | null;
  latestPhase: string | null;
  events: TraceRecentEvent[];
}

export interface GlobalTraceSummary {
  status: 'ok' | 'unconfigured' | 'missing' | 'error';
  tracePath: string | null;
  truncated: boolean;
  corruptLines: number;
  sessionCount: number;
  totalSteps: number;
  totalSwitches: number;
  gateDenials: number;
  planHandbacks: number;
  totalDurationMs: number;
  totalUncachedInputTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  overallCacheHitRatio: number | null;
  byModel: TraceModelAggregate[];
  bySession: TraceSessionSummary[];
  recentEvents: TraceRecentEvent[];
  errorMessage?: string;
}

function emptyPhaseTotals(): PhaseTotals {
  return { steps: 0, durationMs: 0, uncachedInputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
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

function extractCallId(record: Record<string, unknown>): string | null {
  if (typeof record.callId === 'string' && record.callId) return record.callId;
  if (typeof record.id === 'string' && record.id) return record.id;
  if (typeof record.toolCallId === 'string' && record.toolCallId) return record.toolCallId;
  return null;
}

function compactTextPreview(raw: string, maxChars = 140): string | null {
  const normalized = raw.replace(/```[\s\S]*?```/g, ' [code] ').replace(/\s+/g, ' ').trim();
  if (!normalized) return null;
  return normalized.length > maxChars ? normalized.slice(0, maxChars - 1) + '…' : normalized;
}

function formatToolArgsPreview(raw: unknown, maxChars = 600): string | null {
  if (raw === undefined || raw === null) return null;
  let str: string;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      str = JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      str = trimmed;
    }
  } else if (typeof raw === 'object') {
    try {
      str = JSON.stringify(raw, null, 2);
    } catch {
      str = String(raw);
    }
  } else {
    str = String(raw);
  }
  return str.length > maxChars ? str.slice(0, maxChars - 1) + '…' : str;
}

function inspectAssistantHandoffs(
  event: Record<string, unknown>,
  config: ResolvedModelOrchestratorConfig,
  toolCallNames: Map<string, string>,
): {
  calledEnterPlan: boolean;
  calledExitPlan: boolean;
  calledRequestReview: boolean;
  handoffTool: string | null;
  toolCalls: string[];
  toolCallDetails: ToolCallDetail[];
  textPreview: string | null;
  fullText: string | null;
} {
  const data = (event.data ?? null) as Record<string, unknown> | null;
  const msg = (data?.message ?? event.message ?? null) as Record<string, unknown> | null;
  const content = msg?.content ?? event.content;
  if (!Array.isArray(content)) {
    return {
      calledEnterPlan: false,
      calledExitPlan: false,
      calledRequestReview: false,
      handoffTool: null,
      toolCalls: [],
      toolCallDetails: [],
      textPreview: null,
      fullText: null,
    };
  }
  let calledEnterPlan = false;
  let calledExitPlan = false;
  let calledRequestReview = false;
  let handoffTool: string | null = null;
  const toolCounts = new Map<string, number>();
  const toolCallDetails: ToolCallDetail[] = [];
  const textParts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block as Record<string, unknown>;
    if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
      textParts.push(b.text);
      continue;
    }
    if (b.type !== 'tool-call') continue;
    if (typeof b.name === 'string' && b.name) {
      const callId = extractCallId(b);
      if (callId) toolCallNames.set(callId, b.name);
      toolCounts.set(b.name, (toolCounts.get(b.name) ?? 0) + 1);
      if (toolCallDetails.length < 16) {
        toolCallDetails.push({
          name: b.name,
          argsPreview: formatToolArgsPreview(b.arguments ?? b.input ?? b.args),
        });
      }
    }
    if (b.name === config.enterToolName) {
      calledEnterPlan = true;
      handoffTool = config.enterToolName;
    }
    if (b.name === config.exitToolName) {
      calledExitPlan = true;
      handoffTool = config.exitToolName;
    }
    if (config.reviewer && b.name === config.reviewToolName) {
      calledRequestReview = true;
      handoffTool = config.reviewToolName;
    }
  }
  const toolCalls: string[] = [];
  for (const [name, count] of toolCounts.entries()) {
    toolCalls.push(count > 1 ? `${name}×${count}` : name);
  }
  const joinedText = textParts.join('\n\n').trim();
  const textPreview = joinedText ? compactTextPreview(joinedText, 180) : null;
  const fullText = joinedText
    ? (joinedText.length > 8000 ? joinedText.slice(0, 7999) + '…' : joinedText)
    : null;
  return { calledEnterPlan, calledExitPlan, calledRequestReview, handoffTool, toolCalls, toolCallDetails, textPreview, fullText };
}

function activeRoleForState(state: ModelOrchestratorState, config: ResolvedModelOrchestratorConfig): {
  activeModel: string;
  activeRoleLabel: string;
} {
  if (!state.enabled) {
    return { activeModel: '', activeRoleLabel: 'OFF' };
  }
  if (state.phase === 'execute') {
    const execName = state.activeExecutor ?? config.defaultExecutor;
    const role = config.executors[execName] ?? config.executor;
    return { activeModel: formatRole(role), activeRoleLabel: `EXECUTE:${execName}` };
  }
  if (state.phase === 'review' && config.reviewer) {
    return { activeModel: formatRole(config.reviewer), activeRoleLabel: 'REVIEW' };
  }
  return { activeModel: formatRole(config.planner), activeRoleLabel: 'LEAD' };
}

function ratio(cacheRead: number, uncachedIn: number): number | null {
  const total = uncachedIn + cacheRead;
  return total > 0 ? Number((cacheRead / total).toFixed(4)) : null;
}

export function foldSessionOrchestration(
  events: unknown,
  config: ResolvedModelOrchestratorConfig,
  liveState?: ModelOrchestratorState | null,
): SessionOrchestrationSnapshot {
  let state = createInitialState(config);
  const phaseTotals: Record<ModelOrchestratorPhase, PhaseTotals> = {
    plan: emptyPhaseTotals(),
    execute: emptyPhaseTotals(),
    review: emptyPhaseTotals(),
  };
  const handoffs: HandoffRecord[] = [];
  const steps: StepRecord[] = [];
  const toolCallNames = new Map<string, string>();
  let lastStepStartMs: number | null = null;
  let totalDurationMs = 0;
  let totalUncachedInputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalOutputTokens = 0;

  if (Array.isArray(events)) {
    const failed = failedToolCalls(events);
    for (const rawEvent of events) {
      if (!rawEvent || typeof rawEvent !== 'object') continue;
      const event = rawEvent as Record<string, unknown>;
      const seq = typeof event.seq === 'number' ? event.seq : null;
      const time = typeof event.time === 'number' ? event.time : null;
      const data = (event.data ?? event) as Record<string, unknown>;
      const turn = typeof data.turn === 'number' ? data.turn : null;
      const step = typeof data.step === 'number' ? data.step : null;

      if (event.type === 'step/start') {
        lastStepStartMs = state.enabled ? time : null;
        continue;
      }

      if (event.type === PLAN_EXECUTE_EVENT) {
        lastStepStartMs = null;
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
            typeof p.consecutiveFailures === 'number' && Number.isInteger(p.consecutiveFailures) && p.consecutiveFailures >= 0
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

      if (!state.enabled) continue;

      if (event.type === 'assistant/message') {
        const msg = (data.message ?? event.message ?? null) as Record<string, unknown> | null;
        const source = (msg?.source ?? null) as Record<string, unknown> | null;
        const provider = typeof source?.provider === 'string' ? source.provider : null;
        const model = typeof source?.model === 'string' ? source.model : null;
        const usage = extractUsage(data);
        const uncachedIn = usage?.inputTokens ?? 0;
        const cacheRead = usage?.cacheReadTokens ?? 0;
        const outputTok = usage?.outputTokens ?? 0;
        const reasoningTok = usage?.reasoningTokens ?? 0;
        const durationMs =
          lastStepStartMs !== null && time !== null && time >= lastStepStartMs
            ? time - lastStepStartMs
            : null;
        lastStepStartMs = null;

        const phaseBefore = state.phase;
        const execBefore = state.activeExecutor;
        const calls = inspectAssistantHandoffs(event, config, toolCallNames);

        const bucket = phaseTotals[phaseBefore];
        bucket.steps += 1;
        bucket.durationMs += durationMs ?? 0;
        bucket.uncachedInputTokens += uncachedIn;
        bucket.cacheReadTokens += cacheRead;
        bucket.outputTokens += outputTok;

        totalDurationMs += durationMs ?? 0;
        totalUncachedInputTokens += uncachedIn;
        totalCacheReadTokens += cacheRead;
        totalOutputTokens += outputTok;

        steps.push({
          index: steps.length,
          seq,
          time,
          turn,
          step,
          phase: phaseBefore,
          activeExecutor: execBefore,
          provider,
          model,
          durationMs,
          uncachedInputTokens: uncachedIn,
          cacheReadTokens: cacheRead,
          outputTokens: outputTok,
          reasoningTokens: reasoningTok,
          cacheHitRatio: ratio(cacheRead, uncachedIn),
          gateDeniedTools: [],
          handoffTool: calls.handoffTool,
          toolCalls: calls.toolCalls,
          toolCallDetails: calls.toolCallDetails,
          textPreview: calls.textPreview,
          fullText: calls.fullText,
        });

        const stepOutcome = onAssistantStepCompleted(state, calls, config, time ?? Date.now());
        if (stepOutcome.action === 'plan_handback' && stepOutcome.targetRole) {
          handoffs.push({
            index: handoffs.length,
            seq,
            time,
            turn,
            step,
            fromPhase: phaseBefore,
            toPhase: 'plan',
            toolName: 'plan_handback',
            executor: null,
            targetModel: formatRole(stepOutcome.targetRole),
            summaryPayload: stepOutcome.state.pendingNotice,
            forced: true,
            reason: stepOutcome.state.lastReason,
          });
        }
        state = { ...stepOutcome.state, pendingNotice: null };
        continue;
      }

      if (event.type === 'tool/result') {
        const err = (data.error ?? null) as Record<string, unknown> | null;
        const code = typeof err?.code === 'string' ? err.code : '';
        if (
          code === 'PLAN_MODE_READ_ONLY' ||
          code === 'REVIEW_MODE_READ_ONLY' ||
          code === 'PLAN_REVIEW_DUE'
        ) {
          const msg = (data.message ?? null) as Record<string, unknown> | null;
          const msgSource = (msg?.source ?? null) as Record<string, unknown> | null;
          const lookupCallId =
            typeof msg?.toolCallId === 'string'
              ? msg.toolCallId
              : typeof msgSource?.callId === 'string'
                ? msgSource.callId
                : typeof data.callId === 'string'
                  ? data.callId
                  : typeof data.toolCallId === 'string'
                    ? data.toolCallId
                    : null;
          const mappedName = lookupCallId ? toolCallNames.get(lookupCallId) : undefined;
          const toolName =
            mappedName ??
            (typeof msg?.toolName === 'string'
              ? msg.toolName
              : typeof data.toolName === 'string'
                ? data.toolName
                : 'unknown');
          const lastStep = steps[steps.length - 1];
          if (lastStep) lastStep.gateDeniedTools.push(toolName);
        }
        continue;
      }

      if (event.type === 'tool/call') {
        const name = typeof data.name === 'string' ? data.name : '';
        const callId = extractCallId(data);
        if (callId && name) toolCallNames.set(callId, name);
        if (failed.has(event)) continue;
        const args = parseJsonObject(data.arguments);
        const fromPhase = state.phase;
        if (name === config.exitToolName) {
          const execArg = typeof args?.executor === 'string' && Object.hasOwn(config.executors, args.executor)
            ? args.executor
            : undefined;
          const rawCadence = args?.review_cadence;
          const cadenceArg = typeof rawCadence === 'number' && Number.isInteger(rawCadence) && rawCadence > 0
            ? rawCadence
            : undefined;
          const brief = typeof args?.brief === 'string' && args.brief.trim() ? args.brief : '(replayed)';
          const res = exitPlanMode(state, { plan: brief, executor: execArg, reviewCadence: cadenceArg }, config, time ?? Date.now());
          if (res.ok) {
            state = res.state;
            handoffs.push({
              index: handoffs.length,
              seq,
              time,
              turn,
              step,
              fromPhase,
              toPhase: 'execute',
              toolName: config.exitToolName,
              executor: res.executorName,
              targetModel: formatRole(res.targetRole),
              summaryPayload: typeof args?.brief === 'string' ? args.brief : null,
              forced: false,
              reason: config.exitToolName,
            });
          }
        } else if (config.reviewer && name === config.reviewToolName) {
          const scope = typeof args?.scope === 'string' && args.scope.trim() ? args.scope : '(replayed)';
          const summary = typeof args?.summary === 'string' ? args.summary : undefined;
          const res = requestReview(state, { scope, summary }, config, time ?? Date.now());
          if (res.ok) {
            state = res.state;
            handoffs.push({
              index: handoffs.length,
              seq,
              time,
              turn,
              step,
              fromPhase,
              toPhase: 'review',
              toolName: config.reviewToolName,
              executor: null,
              targetModel: formatRole(res.targetRole),
              summaryPayload: typeof args?.scope === 'string' ? args.scope : null,
              forced: false,
              reason: config.reviewToolName,
            });
          }
        } else if (name === config.enterToolName) {
          const report = typeof args?.report === 'string' && args.report.trim() ? args.report : '(replayed)';
          const res = enterPlanMode(state, { reason: report }, config, time ?? Date.now());
          if (res.ok) {
            state = res.state;
            handoffs.push({
              index: handoffs.length,
              seq,
              time,
              turn,
              step,
              fromPhase,
              toPhase: 'plan',
              toolName: config.enterToolName,
              executor: null,
              targetModel: formatRole(res.targetRole),
              summaryPayload: typeof args?.report === 'string' ? args.report : null,
              forced: false,
              reason: config.enterToolName,
            });
          }
        }
      }
    }
  }

  const effectiveState = liveState ?? state;
  const roleInfo = activeRoleForState(effectiveState, config);

  return {
    currentState: {
      ...effectiveState,
      activeModel: roleInfo.activeModel,
      activeRoleLabel: roleInfo.activeRoleLabel,
    },
    totalSteps: steps.length,
    totalDurationMs,
    totalUncachedInputTokens,
    totalCacheReadTokens,
    totalOutputTokens,
    overallCacheHitRatio: ratio(totalCacheReadTokens, totalUncachedInputTokens),
    phaseTotals,
    handoffs,
    steps,
  };
}

const DEFAULT_MAX_TRACE_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_RECENT_EVENTS = 200;
const DEFAULT_MAX_EVENTS_PER_SESSION = 30;

export function readGlobalTraceSummary(
  tracePath: string | null | undefined,
  options: { maxBytes?: number; maxRecent?: number } = {},
): GlobalTraceSummary {
  const empty: GlobalTraceSummary = {
    status: 'unconfigured',
    tracePath: tracePath ?? null,
    truncated: false,
    corruptLines: 0,
    sessionCount: 0,
    totalSteps: 0,
    totalSwitches: 0,
    gateDenials: 0,
    planHandbacks: 0,
    totalDurationMs: 0,
    totalUncachedInputTokens: 0,
    totalCacheReadTokens: 0,
    totalOutputTokens: 0,
    overallCacheHitRatio: null,
    byModel: [],
    bySession: [],
    recentEvents: [],
  };
  if (!tracePath) return empty;
  if (!fs.existsSync(tracePath)) return { ...empty, status: 'missing' };

  const maxBytes = Math.max(1, Math.trunc(options.maxBytes ?? DEFAULT_MAX_TRACE_BYTES));
  const maxRecent = Math.trunc(options.maxRecent ?? DEFAULT_MAX_RECENT_EVENTS);

  try {
    const stat = fs.statSync(tracePath);
    let truncated = false;
    let rawText: string;
    if (stat.size > maxBytes) {
      truncated = true;
      const fd = fs.openSync(tracePath, 'r');
      try {
        const buffer = Buffer.alloc(maxBytes);
        fs.readSync(fd, buffer, 0, maxBytes, stat.size - maxBytes);
        rawText = buffer.toString('utf8');
        const firstNewline = rawText.indexOf('\n');
        rawText = firstNewline >= 0 ? rawText.slice(firstNewline + 1) : '';
      } finally {
        fs.closeSync(fd);
      }
    } else {
      rawText = fs.readFileSync(tracePath, 'utf8');
    }

    const sessions = new Set<string>();
    const sessionMap = new Map<
      string,
      {
        sessionId: string;
        firstTs: string | null;
        lastTs: string | null;
        steps: number;
        switches: number;
        gateDenials: number;
        planHandbacks: number;
        durationMs: number;
        uncachedInputTokens: number;
        cacheReadTokens: number;
        outputTokens: number;
        modelsSet: Set<string>;
        latestEvent: string | null;
        latestPhase: string | null;
        events: TraceRecentEvent[];
      }
    >();
    const modelMap = new Map<string, Omit<TraceModelAggregate, 'cacheHitRatio'>>();
    const recent: TraceRecentEvent[] = [];
    let corruptLines = 0;
    let totalSteps = 0;
    let totalSwitches = 0;
    let gateDenials = 0;
    let planHandbacks = 0;
    let totalDurationMs = 0;
    let totalUncachedInputTokens = 0;
    let totalCacheReadTokens = 0;
    let totalOutputTokens = 0;

    for (const line of rawText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let rec: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          corruptLines += 1;
          continue;
        }
        rec = parsed as Record<string, unknown>;
      } catch {
        corruptLines += 1;
        continue;
      }

      const sid = typeof rec.sessionId === 'string' ? rec.sessionId : null;
      if (sid) sessions.add(sid);
      const ev = typeof rec.event === 'string' ? rec.event : '';
      const tsStr = typeof rec.ts === 'string' ? rec.ts : null;
      const phaseStr = typeof rec.phase === 'string' ? rec.phase : null;
      const fallbackRoute =
        typeof rec.sourceProvider === 'string' && typeof rec.sourceModel === 'string'
          ? `${rec.sourceProvider}/${rec.sourceModel}`
          : null;
      const effortSuffix =
        typeof rec.reasoningEffort === 'string' && rec.reasoningEffort.trim()
          ? ` (${rec.reasoningEffort.trim()})`
          : '';
      const targetStr =
        typeof rec.target === 'string' && rec.target
          ? rec.target
          : fallbackRoute
            ? fallbackRoute + effortSuffix
            : null;

      let sessBucket = sid ? sessionMap.get(sid) : undefined;
      if (sid && !sessBucket) {
        sessBucket = {
          sessionId: sid,
          firstTs: tsStr,
          lastTs: tsStr,
          steps: 0,
          switches: 0,
          gateDenials: 0,
          planHandbacks: 0,
          durationMs: 0,
          uncachedInputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          modelsSet: new Set<string>(),
          latestEvent: null,
          latestPhase: null,
          events: [],
        };
        sessionMap.set(sid, sessBucket);
      }
      if (sessBucket) {
        if (tsStr && !sessBucket.firstTs) sessBucket.firstTs = tsStr;
        if (tsStr) sessBucket.lastTs = tsStr;
        if (ev) sessBucket.latestEvent = ev;
        if (phaseStr) sessBucket.latestPhase = phaseStr;
      }

      if (ev === 'plan_mode_gate_denied') {
        gateDenials += 1;
        if (sessBucket) sessBucket.gateDenials += 1;
      }
      if (ev === 'plan_handback') {
        planHandbacks += 1;
        totalSwitches += 1;
        if (sessBucket) {
          sessBucket.planHandbacks += 1;
          sessBucket.switches += 1;
        }
      } else if (
        ev === 'delegate_execution' ||
        ev === 'request_review' ||
        ev === 'return_to_lead' ||
        ev === 'manual_phase_switch'
      ) {
        totalSwitches += 1;
        if (sessBucket) sessBucket.switches += 1;
      }

      if (ev === 'step_completed' || ev === 'plan_handback' || ev === 'review_due_latched') {
        const hasStepTelemetry = rec.sourceModel !== undefined || rec.usage !== undefined || ev === 'step_completed';
        if (hasStepTelemetry) {
          totalSteps += 1;
          const dur = typeof rec.stepDurationMs === 'number' && Number.isFinite(rec.stepDurationMs) ? rec.stepDurationMs : 0;
          const usage = extractUsage({ usage: rec.usage });
          const uncachedIn = usage?.inputTokens ?? 0;
          const cacheRead = usage?.cacheReadTokens ?? 0;
          const outTok = usage?.outputTokens ?? 0;

          totalDurationMs += dur;
          totalUncachedInputTokens += uncachedIn;
          totalCacheReadTokens += cacheRead;
          totalOutputTokens += outTok;

          const route = fallbackRoute ?? (typeof rec.target === 'string' ? rec.target : 'unknown');
          if (sessBucket) {
            sessBucket.steps += 1;
            sessBucket.durationMs += dur;
            sessBucket.uncachedInputTokens += uncachedIn;
            sessBucket.cacheReadTokens += cacheRead;
            sessBucket.outputTokens += outTok;
            if (route !== 'unknown') sessBucket.modelsSet.add(route);
          }
          const prev = modelMap.get(route) ?? {
            route,
            steps: 0,
            durationMs: 0,
            uncachedInputTokens: 0,
            cacheReadTokens: 0,
            outputTokens: 0,
          };
          prev.steps += 1;
          prev.durationMs += dur;
          prev.uncachedInputTokens += uncachedIn;
          prev.cacheReadTokens += cacheRead;
          prev.outputTokens += outTok;
          modelMap.set(route, prev);
        }
      }

      const traceEv: TraceRecentEvent = {
        ts: tsStr,
        sessionId: sid,
        event: ev,
        phase: phaseStr,
        activeExecutor: typeof rec.activeExecutor === 'string' ? rec.activeExecutor : null,
        target: targetStr,
        reason: typeof rec.reason === 'string' ? rec.reason : null,
        toolName: typeof rec.toolName === 'string' ? rec.toolName : null,
      };
      if (sessBucket) {
        if (fallbackRoute) sessBucket.modelsSet.add(fallbackRoute);
        sessBucket.events.push(traceEv);
        if (sessBucket.events.length > DEFAULT_MAX_EVENTS_PER_SESSION) {
          sessBucket.events.shift();
        }
      }
      recent.push(traceEv);
    }

    const byModel: TraceModelAggregate[] = [...modelMap.values()]
      .map((item) => ({ ...item, cacheHitRatio: ratio(item.cacheReadTokens, item.uncachedInputTokens) }))
      .sort((a, b) => b.steps - a.steps);

    const bySession: TraceSessionSummary[] = [...sessionMap.values()]
      .map((item) => ({
        sessionId: item.sessionId,
        firstTs: item.firstTs,
        lastTs: item.lastTs,
        steps: item.steps,
        switches: item.switches,
        gateDenials: item.gateDenials,
        planHandbacks: item.planHandbacks,
        durationMs: item.durationMs,
        uncachedInputTokens: item.uncachedInputTokens,
        cacheReadTokens: item.cacheReadTokens,
        outputTokens: item.outputTokens,
        cacheHitRatio: ratio(item.cacheReadTokens, item.uncachedInputTokens),
        models: [...item.modelsSet],
        latestEvent: item.latestEvent,
        latestPhase: item.latestPhase,
        events: [...item.events].reverse(),
      }))
      .sort((a, b) => String(b.lastTs ?? '').localeCompare(String(a.lastTs ?? '')));

    return {
      status: 'ok',
      tracePath,
      truncated,
      corruptLines,
      sessionCount: sessions.size,
      totalSteps,
      totalSwitches,
      gateDenials,
      planHandbacks,
      totalDurationMs,
      totalUncachedInputTokens,
      totalCacheReadTokens,
      totalOutputTokens,
      overallCacheHitRatio: ratio(totalCacheReadTokens, totalUncachedInputTokens),
      byModel,
      bySession,
      recentEvents: maxRecent > 0 ? recent.slice(-maxRecent).reverse() : [],
    };
  } catch (err) {
    return {
      ...empty,
      status: 'error',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}
