import { Service, type ContextLike } from '@deepseek-ai/cordis';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { ToolArgsError, ToolContextUnavailableError, defineTool } from '@deepseek-ai/dsh-tools';
import {
  applyConfigOverrides,
  formatRole,
  resolveConfig,
  roleToSelection,
  type ModelOrchestratorConfig,
  type ModelRoleConfig,
  type ResolvedModelOrchestratorConfig,
  type RoleOverridePatch,
} from './config.js';
import {
  handleSlashCommand,
  loadOverridesFile,
  removeOverridesFile,
  saveOverridesFile,
  validateRoleAgainstCatalog,
  type AgentLike,
  type CommandControllerSurface,
  type SessionMetricsSnapshot,
} from './commands.js';
import { readSessionEvents, saveSessionSwitch, withSessionSwitches } from './session-switch.js';
import { registerOrchestratorRoutes } from './routes.js';
import {
  PLAN_EXECUTE_EVENT,
  disabledMessage,
  consumePendingNotice,
  createInitialState,
  enterPlanMode,
  evaluateToolGate,
  exitPlanMode,
  hasSessionHistory,
  latchReviewDue,
  onAssistantStepCompleted,
  onToolOutcome,
  replayStateFromEvents,
  requestReview,
  resolveExecutorName,
  type ModelOrchestratorState,
} from './state.js';
import { appendTrace, extractUsage } from './trace.js';

export {
  DEFAULT_WRITE_TOOLS,
  resolveConfig,
  resolveRole,
  applyConfigOverrides,
  roleToSelection,
  formatRole,
  type ModelRoleConfig,
  type ModelOrchestratorConfig,
  type ResolvedModelOrchestratorConfig,
  type RoleOverridePatch,
  type ModelSelection,
} from './config.js';
export {
  parseRoleSpec,
  formatStatusReport,
  handleSlashCommand,
  listAvailableModelsCatalog,
  loadOverridesFile,
  saveOverridesFile,
  removeOverridesFile,
  validateRoleAgainstCatalog,
  type AgentLike,
  type CatalogModelInfo,
  type CatalogProviderInfo,
  type CommandControllerSurface,
  type ModelsCatalogSnapshot,
  type SessionMetricsSnapshot,
  type SlashCommandResult,
} from './commands.js';
export {
  foldSessionOrchestration,
  readGlobalTraceSummary,
  type PhaseTotals,
  type HandoffRecord,
  type StepRecord,
  type SessionOrchestrationSnapshot,
  type TraceModelAggregate,
  type TraceRecentEvent,
  type GlobalTraceSummary,
} from './history.js';
export { registerOrchestratorRoutes, type RouteControllerSurface } from './routes.js';
export {
  PLAN_EXECUTE_EVENT,
  createInitialState,
  exitPlanMode,
  requestReview,
  enterPlanMode,
  latchReviewDue,
  onAssistantStepCompleted,
  onToolOutcome,
  evaluateToolGate,
  consumePendingNotice,
  hasSessionHistory,
  replayStateFromEvents,
  toEventPayload,
  type ModelOrchestratorPhase,
  type ModelOrchestratorState,
} from './state.js';
export { appendTrace, extractUsage, type NormalizedUsage } from './trace.js';

function makeNoticeMessage(text: string): unknown {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: {
      kind: 'model-orchestrator',
      form: 'notice',
      summary: text.slice(0, 120),
    },
  });
}

/**
 * Extract the frozen AssistantMessage from a `session/event` payload.
 * DSH 0.3.x nests it under `event.data.message`; `event.message` is retained as a fallback for mocks.
 */
function getEventMessage(event: Record<string, any> | null | undefined): Record<string, any> | null {
  return event?.data?.message ?? event?.message ?? null;
}

/**
 * Inspect whether an assistant turn already called a handoff tool.
 * Because `assistant/message` fires before its tool calls execute, skipping step-cap
 * increments here prevents a race where `step_cap` flips the phase before the tool runs.
 */
function inspectHandoffCalls(
  event: Record<string, any> | null | undefined,
  config: ResolvedModelOrchestratorConfig,
): { calledEnterPlan: boolean; calledExitPlan: boolean; calledRequestReview: boolean } {
  const msg = getEventMessage(event);
  const content = msg?.content ?? event?.content;
  if (!Array.isArray(content)) {
    return { calledEnterPlan: false, calledExitPlan: false, calledRequestReview: false };
  }
  let calledEnterPlan = false;
  let calledExitPlan = false;
  let calledRequestReview = false;
  for (const block of content) {
    if (!block || block.type !== 'tool-call') continue;
    if (block.name === config.enterToolName) calledEnterPlan = true;
    if (block.name === config.exitToolName) calledExitPlan = true;
    if (config.reviewer && block.name === config.reviewToolName) calledRequestReview = true;
  }
  return { calledEnterPlan, calledExitPlan, calledRequestReview };
}

function isUserInterruptMessage(msg: any): boolean {
  const kind = msg?.source?.kind;
  return kind === 'user' || kind === undefined;
}

function describeExecutors(config: ResolvedModelOrchestratorConfig): string {
  const entries = Object.entries(config.executors);
  if (entries.length === 1) {
    return formatRole(entries[0]![1]);
  }
  return entries
    .map(([name, role]) => {
      const def = name === config.defaultExecutor ? ', default' : '';
      const note = role.description ? ` — ${role.description}` : '';
      return `${name}: ${formatRole(role)}${def}${note}`;
    })
    .join('; ');
}

/**
 * Render a strictly STATIC system-prompt section (independent of phase, step count, and reviewDue)
 * so prefix KV caches are never invalidated during `LEAD <-> EXECUTE <-> REVIEW` switches or per-step execution.
 * All dynamic state transitions and checkpoint notices flow exclusively through append-only tool results
 * and `agent/pre-step` trailing notice messages.
 */
export function renderPolicyText(config: ResolvedModelOrchestratorConfig): string {
  const plannerDesc = formatRole(config.planner);
  const execDesc = describeExecutors(config);
  const execHint = Object.keys(config.executors).length > 1
    ? ` (optional \`executor\` from [${Object.keys(config.executors).join(', ')}], default "${config.defaultExecutor}")`
    : '';
  const writeRule = config.blockWriteInLead !== false
    ? `Direct file-write tools are gated in LEAD phase — include core code snippets/pseudocode directly in \`${config.exitToolName}\`.`
    : 'Prefer delegating repetitive edits when handing off is cheaper than doing them inline.';

  const leadResponsibility = config.reviewer
    ? 'exploratory research, requirement clarification, trade-offs, contracts, core code snippets/pseudocode, and course-correction/integration'
    : 'exploratory research, requirement clarification, trade-offs, contracts, core code snippets/pseudocode, and review/correction';

  const lines = [
    `Shared-trajectory model orchestration is active (LEAD: ${plannerDesc}; EXECUTORS: [${execDesc}]).`,
    `Split steps by intelligence demand, NOT "plan vs code" and NOT IO volume alone: keep ${leadResponsibility} on LEAD; offload routine execution steps that follow established direction (e.g., directed reads/searches, batch edits, builds/tests, log checks) to EXECUTOR via \`${config.exitToolName}\`${execHint} (default review_cadence=${config.reviewCadence}).`,
    writeRule,
    `In EXECUTE phase, carry out the delegated brief and verify as specified; call \`${config.enterToolName}\` with a concise status report when done, blocked, a verification fails twice, assumptions break, high-intelligence decisions are needed, or \`[plan review due]\` appears.`,
  ];

  if (config.reviewer) {
    lines.push(
      `For focused independent read-only review (contracts, compatibility, logic, concurrency, security), hand off early via \`${config.reviewToolName}\` (${formatRole(config.reviewer)}, maxReviewSteps=${config.maxReviewSteps}) rather than duplicating full review on LEAD; report evidence-backed P0–P2 defects with exact file:line and return via \`${config.enterToolName}\`.`,
    );
  }
  return lines.join(' ');
}

function isEmptyRawConfig(raw: unknown): boolean {
  return (
    raw === undefined ||
    raw === null ||
    (typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === 0)
  );
}

function canBuildConfigFromOverrides(overrides: RoleOverridePatch | null | undefined): boolean {
  if (!overrides || typeof overrides !== 'object') return false;
  if (!overrides.planner) return false;
  const raw = overrides as Record<string, unknown>;
  if (raw.executor && typeof raw.executor === 'object') return true;
  if (overrides.executors && typeof overrides.executors === 'object') {
    return Object.values(overrides.executors).some((v) => v !== null && v !== undefined);
  }
  return false;
}

function buildRawFromOverrides(overrides: RoleOverridePatch): Record<string, unknown> {
  const nextExecutors: Record<string, ModelRoleConfig> = {};
  if (overrides.executors) {
    for (const [k, v] of Object.entries(overrides.executors)) {
      if (v !== null && v !== undefined) nextExecutors[k] = v;
    }
  }
  const raw: Record<string, unknown> = {
    planner: overrides.planner,
  };
  const ovrAny = overrides as Record<string, unknown>;
  if (Object.keys(nextExecutors).length > 0) {
    raw.executors = nextExecutors;
  } else if (ovrAny.executor) {
    raw.executor = ovrAny.executor;
  }
  if (overrides.defaultExecutor !== undefined) raw.defaultExecutor = overrides.defaultExecutor;
  if (overrides.reviewer !== undefined) raw.reviewer = overrides.reviewer;
  if (overrides.reviewCadence !== undefined) raw.reviewCadence = overrides.reviewCadence;
  if (overrides.maxReviewSteps !== undefined) raw.maxReviewSteps = overrides.maxReviewSteps;
  if (overrides.failureHandbackThreshold !== undefined) {
    raw.failureHandbackThreshold = overrides.failureHandbackThreshold;
  }
  if (overrides.defaultSessionEnabled !== undefined) {
    raw.defaultSessionEnabled = overrides.defaultSessionEnabled;
  }
  return raw;
}

/**
 * Cordis host service wiring the pure Model Orchestrator state machine into DSH 0.3.x:
 * - `ctx.tools.register` for static handoff tools (`delegate_execution`, `return_to_lead`, optional `request_review`);
 * - `ctx.tools.guard` for hard read-only and `reviewDue` enforcement;
 * - `ctx.systemPrompt.section` for static role/policy guidance (prefix-cache safe);
 * - `ctx.commands.register` (optional) for zero-token `/orch` runtime model switching;
 * - `agent/*`, `tools/result`, and `session/event` listeners for lifecycle, failure tracking, and `PlanHandback`.
 */
export class ModelOrchestratorController extends Service {
  static inject = ['tools', 'systemPrompt', 'agents', 'llm'];

  declare public ctx: ContextLike;
  public readonly baseConfig: ResolvedModelOrchestratorConfig | null;
  public readonly overridesFilePath: string | null;
  public overrides: RoleOverridePatch;
  public config: ResolvedModelOrchestratorConfig | null;
  public isConfigured: boolean;
  private initialized = false;
  private runtimeFrameworkRegistered = false;
  private coreToolDisposers: Array<() => void> = [];
  private writeToolSet: Set<string>;
  private readonly states: Map<string, ModelOrchestratorState>;
  private readonly stepStartTimes: Map<string, number>;
  private readonly lastModelRoutes: Map<string, string>;
  private readonly sessionMetrics: Map<string, SessionMetricsSnapshot>;
  private reviewToolDispose: (() => void) | null;

  constructor(ctx: ContextLike, rawConfig?: Partial<ModelOrchestratorConfig> | null) {
    super(ctx, 'modelOrchestrator');
    if (isEmptyRawConfig(rawConfig)) {
      this.baseConfig = null;
      this.overridesFilePath = typeof ctx.dshHomePath === 'function'
        ? ctx.dshHomePath('orchestrator-overrides.json')
        : null;
      this.overrides = loadOverridesFile(this.overridesFilePath, ctx.logger) ?? {};
      if (canBuildConfigFromOverrides(this.overrides) && this.overrides.planner) {
        try {
          this.config = resolveConfig(buildRawFromOverrides(this.overrides));
          this.isConfigured = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          ctx.logger?.warn?.('dsh-model-orchestrator: invalid overrides file at %s: %s', this.overridesFilePath, msg);
          this.config = null;
          this.isConfigured = false;
        }
      } else {
        this.config = null;
        this.isConfigured = false;
      }
    } else {
      this.baseConfig = resolveConfig(rawConfig);
      this.overridesFilePath = this.baseConfig.overridesPath === undefined
        ? (typeof ctx.dshHomePath === 'function' ? ctx.dshHomePath('orchestrator-overrides.json') : null)
        : this.baseConfig.overridesPath;
      this.overrides = loadOverridesFile(this.overridesFilePath, ctx.logger) ?? {};
      this.config = applyConfigOverrides(this.baseConfig, this.overrides);
      this.isConfigured = true;
    }
    this.writeToolSet = new Set(this.config?.writeTools ?? []);
    this.states = new Map();
    this.stepStartTimes = new Map();
    this.lastModelRoutes = new Map();
    this.sessionMetrics = new Map();
    this.reviewToolDispose = null;
  }

  getSessionMetrics(sessionId: string): SessionMetricsSnapshot | null {
    return this.sessionMetrics.get(sessionId) ?? null;
  }

  getConfig(): ResolvedModelOrchestratorConfig {
    if (!this.config) {
      throw new Error('Model Orchestrator is not configured');
    }
    return this.config;
  }

  private requireConfig(): ResolvedModelOrchestratorConfig {
    if (!this.config) {
      throw new Error('Model Orchestrator is not configured');
    }
    return this.config;
  }

  hasActiveOverrides(): boolean {
    return Object.keys(this.overrides).length > 0;
  }

  registerRoutes(): void {
    registerOrchestratorRoutes(this);
  }

  private activateRuntimeFeaturesIfNeeded(): void {
    if (!this.initialized || !this.isConfigured || !this.config) return;
    if (!this.runtimeFrameworkRegistered) {
      this.runtimeFrameworkRegistered = true;
      const ctx = this.ctx;
      if (this.config.injectGuidance) {
        const order = typeof ctx.systemPrompt.getSectionOrder === 'function'
          ? ctx.systemPrompt.getSectionOrder('PLAN_POLICY') + 2
          : 202;
        ctx.systemPrompt.section({
          name: 'model-orchestrator:policy',
          retirement: 'Model Orchestrator orchestration is no longer active.',
          order,
          text: (context) => {
            if (!context?.agent || !this.isConfigured || !this.config) return '';
            const agent = context.agent as { session?: { id?: string } } | null | undefined;
            const sid = agent?.session?.id;
            if (sid && !this.getState(sid).enabled) return '';
            return renderPolicyText(this.config);
          },
        });
      }
      this.registerGate();
      this.registerSlashCommand();
    }
    if (this.coreToolDisposers.length === 0) {
      this.registerTools();
    }
  }

  getState(sessionId: string): ModelOrchestratorState {
    let state = this.states.get(sessionId);
    if (!state) {
      const session = this.ctx.agents?.get?.(sessionId)?.session;
      const events = withSessionSwitches(this.ctx, sessionId, session ? readSessionEvents(session) : []);
      state = replayStateFromEvents(events, this.requireConfig());
      this.states.set(sessionId, state);
    }
    return state;
  }

  setState(session: { id: string }, nextState: ModelOrchestratorState, persist = true): void {
    this.states.set(session.id, nextState);
    // Do NOT append unknown custom events into DSH's strict core session log:
    // DSH refuses to reload logs containing unknown event types unless stamped `ignorable: true`,
    // and external plugins should keep their own state out of the core transcript envelope.
    // Persistence is handled safely in memory (and via the plugin-owned trace/overrides files).
    void persist;
  }

  roleForState(state: ModelOrchestratorState): Readonly<ModelRoleConfig> {
    const cfg = this.requireConfig();
    if (state.phase === 'execute') {
      const name = state.activeExecutor ?? cfg.defaultExecutor;
      return cfg.executors[name] ?? cfg.executor;
    }
    if (state.phase === 'review' && cfg.reviewer) {
      return cfg.reviewer;
    }
    return cfg.planner;
  }

  syncReviewToolRegistration(): void {
    if (!this.isConfigured || !this.config) {
      if (this.reviewToolDispose) {
        this.reviewToolDispose();
        this.reviewToolDispose = null;
      }
      return;
    }
    const regCfg = this.config;
    if (this.config.reviewer && !this.reviewToolDispose) {
      const self = this;
      this.reviewToolDispose = this.ctx.tools.register(
        defineTool<{ scope: string; summary?: string }, { phase: string; target: string; maxReviewSteps: number; switchCount: number }>({
          name: regCfg.reviewToolName,
          host: 'independent',
          description:
            'Switch this shared-trajectory session to the read-only REVIEWER model starting next step for targeted contract, compatibility, logic, concurrency, or security review. Hand off early with exact scope and suspected risks — do not pre-compute the full review before delegating.',
          parameters: {
            scope: {
              type: 'string',
              required: true,
              description: 'Exact file paths/diffs and verification focus for the reviewer.',
            },
            summary: {
              type: 'string',
              description: 'Optional concise context on changes made and suspected risks.',
            },
          },
          output: {
            schema: {
              type: 'object',
              additionalProperties: false,
              properties: {
                phase: { type: 'string', required: true },
                target: { type: 'string', required: true },
                maxReviewSteps: { type: 'integer', required: true },
                switchCount: { type: 'integer', required: true },
              },
            },
            render: (args, value) => [
              {
                type: 'text',
                text: [
                  `[review mode] The next step runs on the read-only reviewer model (${value.target}, maxReviewSteps=${value.maxReviewSteps}).`,
                  `Editing tools are refused. Report only evidence-backed P0-P2 defects with exact file:line, then call \`${self.config?.enterToolName ?? regCfg.enterToolName}\`.`,
                  `<review_scope>\n${args.scope}\n</review_scope>`,
                ].join('\n'),
              },
            ],
          },
          execute: async (args, exec) => {
            const curCfg = self.requireConfig();
            const agent = exec.agent;
            if (!agent) {
              throw new ToolContextUnavailableError(`${curCfg.reviewToolName} requires a calling agent`);
            }
            const current = self.getState(agent.session.id);
            const result = requestReview(
              current,
              { scope: args?.scope, summary: args?.summary },
              curCfg,
            );
            if (!result.ok) {
              throw new ToolArgsError([result.error]);
            }
            self.setState(agent.session, result.state);
            agent.model.select(roleToSelection(result.targetRole));
            self.writeTrace(agent.session.id, curCfg.reviewToolName, result.state, {
              target: formatRole(result.targetRole),
            });
            return {
              phase: result.state.phase,
              target: formatRole(result.targetRole),
              maxReviewSteps: curCfg.maxReviewSteps,
              switchCount: result.state.switchCount,
            };
          },
        }),
      );
    } else if (!this.config.reviewer && this.reviewToolDispose) {
      this.reviewToolDispose();
      this.reviewToolDispose = null;
    }
  }

  private collectAgentsToSync(agent: AgentLike | null | undefined): AgentLike[] {
    const byId = new Map<string, AgentLike>();
    if (agent?.session?.id) {
      byId.set(agent.session.id, agent);
    }
    try {
      const live = this.ctx.agents?.list?.();
      if (Array.isArray(live)) {
        for (const ag of live) {
          if (ag?.session?.id && !byId.has(ag.session.id)) {
            byId.set(ag.session.id, ag);
          }
        }
      }
    } catch {
      // ignore list errors
    }
    return [...byId.values()];
  }

  /**
   * Programmatically update planner / executors / defaultExecutor / reviewer / reviewCadence at runtime.
   * Validates before committing, persists to `overridesFilePath` (unless `persist: false`),
   * and updates the active agent's selected model if its current phase uses the modified role.
   */
  async updateRoles(
    patch: RoleOverridePatch,
    { agent = null, persist = true }: { agent?: AgentLike | null; persist?: boolean } = {},
  ): Promise<ResolvedModelOrchestratorConfig> {
    const mergedOverrides: RoleOverridePatch = {
      ...this.overrides,
      ...patch,
      ...(patch.executors
        ? { executors: { ...(this.overrides.executors ?? {}), ...patch.executors } }
        : {}),
    };
    if (!this.baseConfig && !canBuildConfigFromOverrides(mergedOverrides)) {
      throw new Error('Initial configuration requires both planner and executor(s)');
    }
    const nextConfig = this.baseConfig
      ? applyConfigOverrides(this.baseConfig, mergedOverrides)
      : resolveConfig(buildRawFromOverrides(mergedOverrides));
    this.overrides = mergedOverrides;
    this.config = nextConfig;
    this.isConfigured = true;
    this.writeToolSet = new Set(nextConfig.writeTools);
    this.activateRuntimeFeaturesIfNeeded();
    this.syncReviewToolRegistration();

    if (persist && this.overridesFilePath) {
      saveOverridesFile(this.overridesFilePath, this.overrides);
    }

    const targets = this.collectAgentsToSync(agent);
    for (const target of targets) {
      if (!target?.session?.id) continue;
      const sid = target.session.id;
      let st = this.getState(sid);
      if (patch.reviewCadence !== undefined) {
        st = { ...st, reviewCadence: nextConfig.reviewCadence };
      }
      // If reviewer was disabled while session was in review, fall back to plan
      if (st.phase === 'review' && !nextConfig.reviewer) {
        st = { ...st, phase: 'plan', reviewInvocations: 0, reviewDue: false, reviewDueReason: null };
      }
      if (st.activeExecutor && !Object.hasOwn(nextConfig.executors, st.activeExecutor)) {
        st = {
          ...st,
          activeExecutor: st.phase === 'execute' ? nextConfig.defaultExecutor : null,
        };
      }
      this.setState(target.session, st, false);
      if (st.enabled) {
        target.model.select(roleToSelection(this.roleForState(st)));
        this.writeTrace(sid, 'roles_updated', st, {
          target: formatRole(this.roleForState(st)),
        });
      }
    }
    return nextConfig;
  }

  /**
   * Clear all runtime overrides and restore initial YAML config (or standby mode if no baseConfig).
   */
  async resetRoles(
    { agent = null, persist = true }: { agent?: AgentLike | null; persist?: boolean } = {},
  ): Promise<ResolvedModelOrchestratorConfig | null> {
    this.overrides = {};
    if (persist && this.overridesFilePath) {
      removeOverridesFile(this.overridesFilePath);
    }
    if (!this.baseConfig) {
      this.config = null;
      this.isConfigured = false;
      this.writeToolSet = new Set();
      this.syncReviewToolRegistration();
      for (const dispose of this.coreToolDisposers.splice(0)) {
        try {
          dispose();
        } catch {
          // ignore cleanup errors
        }
      }
      return null;
    }
    const nextConfig = this.baseConfig;
    this.config = nextConfig;
    this.isConfigured = true;
    this.writeToolSet = new Set(nextConfig.writeTools);
    this.syncReviewToolRegistration();
    const targets = this.collectAgentsToSync(agent);
    for (const target of targets) {
      if (!target?.session?.id) continue;
      const sid = target.session.id;
      const st = this.getState(sid);
      let safeState: ModelOrchestratorState = st.phase === 'review' && !nextConfig.reviewer
        ? { ...st, phase: 'plan', reviewInvocations: 0, reviewDue: false, reviewDueReason: null }
        : { ...st, reviewCadence: nextConfig.reviewCadence };
      // Clear runtime-only executor names that disappeared after resetting to base YAML config.
      if (
        safeState.activeExecutor &&
        !Object.hasOwn(nextConfig.executors, safeState.activeExecutor)
      ) {
        safeState = {
          ...safeState,
          activeExecutor: safeState.phase === 'execute' ? nextConfig.defaultExecutor : null,
        };
      }
      this.setState(target.session, safeState, false);
      if (safeState.enabled) {
        target.model.select(roleToSelection(this.roleForState(safeState)));
      }
    }
    return nextConfig;
  }

  /**
   * Manually switch an active session's phase via `/orch phase <plan|execute> [executor]`.
   */
  switchSessionPhase(
    agent: AgentLike,
    targetPhase: 'plan' | 'execute',
    executorArg?: string,
  ): Readonly<ModelRoleConfig> {
    const cfg = this.requireConfig();
    const current = this.getState(agent.session.id);
    if (!current.enabled) {
      throw new Error(disabledMessage(cfg));
    }
    if (targetPhase === 'plan') {
      const next: ModelOrchestratorState = {
        ...current,
        phase: 'plan',
        activeExecutor: null,
        execInvocations: 0,
        reviewInvocations: 0,
        reviewDue: false,
        reviewDueReason: null,
        consecutiveFailures: 0,
        switchCount: current.switchCount + (current.phase === 'plan' ? 0 : 1),
        lastReason: 'manual_command',
      };
      this.setState(agent.session, next);
      agent.model.select(roleToSelection(cfg.planner));
      this.writeTrace(agent.session.id, 'manual_phase_switch', next, {
        target: formatRole(cfg.planner),
      });
      return cfg.planner;
    }

    const execName = resolveExecutorName(executorArg, cfg);
    const role = cfg.executors[execName]!;
    const next: ModelOrchestratorState = {
      ...current,
      phase: 'execute',
      activeExecutor: execName,
      execInvocations: 0,
      reviewInvocations: 0,
      reviewCadence: cfg.reviewCadence,
      reviewDue: false,
      reviewDueReason: null,
      consecutiveFailures: 0,
      switchCount: current.switchCount + (current.phase === 'execute' && current.activeExecutor === execName ? 0 : 1),
      lastReason: 'manual_command',
    };
    this.setState(agent.session, next);
    agent.model.select(roleToSelection(role));
    this.writeTrace(agent.session.id, 'manual_phase_switch', next, {
      executor: execName,
      target: formatRole(role),
    });
    return role;
  }

  /**
   * Enable or disable orchestration for a single session without touching global config.
   * Disabling leaves the user's current model selection untouched; enabling resets the
   * session to LEAD and selects the configured planner.
   */
  setSessionEnabled(agent: AgentLike, enabled: boolean): ModelOrchestratorState {
    const cfg = this.requireConfig();
    const current = this.getState(agent.session.id);
    saveSessionSwitch(this.ctx, agent.session, current.enabled, enabled, () => {
      agent.model.select(roleToSelection(cfg.planner));
    });
    if (current.enabled === enabled) {
      return current;
    }
    const next: ModelOrchestratorState = {
      ...createInitialState(cfg),
      enabled,
      switchCount: current.switchCount,
      lastReason: enabled ? 'session_enabled' : 'session_disabled',
    };
    this.setState(agent.session, next);
    this.stepStartTimes.delete(agent.session.id);
    this.lastModelRoutes.delete(agent.session.id);
    this.writeTrace(agent.session.id, enabled ? 'session_enabled' : 'session_disabled', next, {
      target: enabled ? formatRole(cfg.planner) : null,
    });
    return next;
  }

  initAgent(agent: AgentLike): void {
    if (!this.isConfigured || !this.config) return;
    const cfg = this.config;
    const session = agent.session;
    const events = withSessionSwitches(this.ctx, session.id, readSessionEvents(session));
    const hasHistory = hasSessionHistory(events, cfg);
    const replayed = hasHistory
      ? replayStateFromEvents(events, cfg)
      : createInitialState(cfg);
    this.states.set(session.id, replayed);

    const activeRole = this.roleForState(replayed);
    if (replayed.enabled) {
      if (hasHistory) {
        agent.model.select(roleToSelection(activeRole));
      } else if (cfg.initSessionWithPlanner) {
        agent.model.select(roleToSelection(cfg.planner));
      }
      this.writeTrace(session.id, 'session_init', replayed, {
        replayed: hasHistory,
        target: formatRole(activeRole),
        reasoningEffort: activeRole.reasoningEffort ?? null,
      });
    }
  }

  private async validateConfiguredRolesAtStartup(): Promise<void> {
    if (!this.isConfigured || !this.config) return;
    const cfg = this.config;
    const checks: Array<[string, Readonly<ModelRoleConfig>]> = [
      ['planner', cfg.planner],
      ...Object.entries(cfg.executors).map(
        ([name, role]): [string, Readonly<ModelRoleConfig>] => [`executors.${name}`, role],
      ),
    ];
    if (cfg.reviewer) {
      checks.push(['reviewer', cfg.reviewer]);
    }
    for (const [label, role] of checks) {
      try {
        await validateRoleAgainstCatalog(this.ctx, role);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.ctx.logger?.warn?.(
          'dsh-model-orchestrator: startup check warning for %s (%s): %s',
          label,
          formatRole(role),
          msg,
        );
      }
    }
  }

  writeTrace(
    sessionId: string,
    eventName: string,
    state: ModelOrchestratorState,
    extra: Record<string, unknown> = {},
  ): void {
    if (!this.config?.tracePath) return;
    appendTrace(this.config.tracePath, {
      sessionId,
      event: eventName,
      phase: state.phase,
      activeExecutor: state.activeExecutor,
      execInvocations: state.execInvocations,
      reviewInvocations: state.reviewInvocations,
      reviewCadence: state.reviewCadence,
      reviewDue: state.reviewDue,
      reviewDueReason: state.reviewDueReason,
      consecutiveFailures: state.consecutiveFailures,
      switchCount: state.switchCount,
      reason: state.lastReason,
      ...extra,
    });
  }

  registerGate(): void {
    const self = this;
    const guard = (execution: { name: string; agent?: { session?: { id?: string } } }) => {
      if (!self.isConfigured || !self.config) return undefined;
      const cfg = self.config;
      const sessionId = execution?.agent?.session?.id;
      if (!sessionId) return undefined;
      const state = self.getState(sessionId);
      const denial = evaluateToolGate(state, execution.name, cfg, self.writeToolSet);
      if (denial) {
        self.writeTrace(sessionId, 'plan_mode_gate_denied', state, {
          toolName: execution.name,
        });
        const code = state.phase !== 'plan' && state.reviewDue
          ? 'PLAN_REVIEW_DUE'
          : state.phase === 'review'
            ? 'REVIEW_MODE_READ_ONLY'
            : 'PLAN_MODE_READ_ONLY';
        return {
          reason: denial,
          info: { name: 'PlanModeGateError', code },
        };
      }
      return undefined;
    };

    if (typeof this.ctx.tools.guard === 'function') {
      this.ctx.tools.guard(guard);
    }
  }

  registerTools(): void {
    const regCfg = this.requireConfig();
    const self = this;
    // Keep parameter schema static (`type: 'string'` without a fixed enum) so runtime `/orch executor`
    // additions never invalidate prompt-cache tool schemas.
    const exitParameters = {
      brief: {
        type: 'string',
        required: true,
        description:
          'Execution brief containing concrete core code snippets/pseudocode, exact target files, contracts, verification commands, and stop conditions (NOT just a high-level prose outline).',
      },
      executor: {
        type: 'string',
        description:
          'Optional named executor role to run this delegated work (omit to use defaultExecutor; available names are listed in the system policy).',
      },
      review_cadence: {
        type: 'integer',
        description: `Optional positive step cadence before forced review checkpoint (1..${regCfg.maxAllowedReviewCadence}, default ${regCfg.reviewCadence}). Omit unless adjusting budget for task size.`,
      },
    };

    const exitDispose = this.ctx.tools.register(
      defineTool<
        { brief: string; executor?: string; review_cadence?: number },
        { phase: string; executor: string; target: string; reviewCadence: number; switchCount: number }
      >({
        name: regCfg.exitToolName,
        host: 'independent',
        description:
          'Hand off routine execution steps that no longer require frontier reasoning (e.g., applying edits, running builds/tests, broad reads, log checks) to an EXECUTOR model starting next step. Include core code snippets/pseudocode, contracts, verification commands, and stop conditions directly in `brief`. Hand off once direction is clear — do not pre-solve routine execution before delegating. Refused if already in execute phase.',
        parameters: exitParameters,
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              phase: { type: 'string', required: true },
              executor: { type: 'string', required: true },
              target: { type: 'string', required: true },
              reviewCadence: { type: 'integer', required: true },
              switchCount: { type: 'integer', required: true },
            },
          },
          render: (args, value) => {
            const cadenceText = value.reviewCadence > 0
              ? `review_cadence=${value.reviewCadence}`
              : 'periodic review disabled';
            return [
              {
                type: 'text',
                text: [
                  `Switched to EXECUTE on "${value.executor}" (${value.target}, ${cadenceText}).`,
                  `Carry out the delegated brief below in order, verify as specified, and call \`${self.config?.enterToolName ?? regCfg.enterToolName}\` if a verification fails twice, assumptions break, work goes outside scope, or \`[plan review due]\` is requested.`,
                  `<brief>\n${args.brief}\n</brief>`,
                ].join('\n'),
              },
            ];
          },
        },
        execute: async (args, exec) => {
          const curCfg = self.requireConfig();
          const agent = exec.agent;
          if (!agent) {
            throw new ToolContextUnavailableError(`${curCfg.exitToolName} requires a calling agent`);
          }
          const current = self.getState(agent.session.id);
          let result;
          try {
            result = exitPlanMode(
              current,
              {
                plan: args?.brief,
                executor: args?.executor,
                reviewCadence: args?.review_cadence,
              },
              curCfg,
            );
          } catch (err) {
            throw new ToolArgsError([err instanceof Error ? err.message : String(err)]);
          }
          if (!result.ok) {
            throw new ToolArgsError([result.error]);
          }
          self.setState(agent.session, result.state);
          agent.model.select(roleToSelection(result.targetRole));
          self.writeTrace(agent.session.id, curCfg.exitToolName, result.state, {
            executor: result.executorName,
            target: formatRole(result.targetRole),
          });
          return {
            phase: result.state.phase,
            executor: result.executorName,
            target: formatRole(result.targetRole),
            reviewCadence: result.state.reviewCadence,
            switchCount: result.state.switchCount,
          };
        },
      }),
    );
    this.coreToolDisposers.push(exitDispose);

    this.syncReviewToolRegistration();

    const enterDispose = this.ctx.tools.register(
      defineTool<{ report: string }, { phase: string; target: string; switchCount: number }>({
        name: regCfg.enterToolName,
        host: 'independent',
        description:
          'Return control from EXECUTE or REVIEW phase back to the LEAD model starting next step. Provide a factual status report or evidence-backed review findings.',
        parameters: {
          report: {
            type: 'string',
            required: true,
            description:
              'Structured status report (completed work, verification outputs, repeated failures, open decisions) or review findings.',
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              phase: { type: 'string', required: true },
              target: { type: 'string', required: true },
              switchCount: { type: 'integer', required: true },
            },
          },
          render: (args, value) => [
            {
              type: 'text',
              text: [
                `[lead review] Switched back to LEAD (${value.target}). Report received:`,
                `<report>\n${args.report}\n</report>`,
              ].join('\n'),
            },
          ],
        },
        execute: async (args, exec) => {
          const curCfg = self.requireConfig();
          const agent = exec.agent;
          if (!agent) {
            throw new ToolContextUnavailableError(`${curCfg.enterToolName} requires a calling agent`);
          }
          const current = self.getState(agent.session.id);
          const result = enterPlanMode(current, { reason: args?.report }, curCfg);
          if (!result.ok) {
            throw new ToolArgsError([result.error]);
          }
          self.setState(agent.session, result.state);
          agent.model.select(roleToSelection(result.targetRole));
          self.writeTrace(agent.session.id, curCfg.enterToolName, result.state, {
            target: formatRole(result.targetRole),
          });
          return {
            phase: result.state.phase,
            target: formatRole(result.targetRole),
            switchCount: result.state.switchCount,
          };
        },
      }),
    );
    this.coreToolDisposers.push(enterDispose);
  }

  registerSlashCommand(): void {
    const cfg = this.config;
    if (!cfg?.commandName) return;
    const self = this;
    const cmdName = cfg.commandName;
    if (typeof this.ctx.inject === 'function') {
      this.ctx.inject(['commands'], (cmdCtx) => {
        cmdCtx.commands.register({
          name: cmdName,
          description: 'Inspect or hot-switch Model Orchestrator lead/executor/reviewer models and step cadence',
          input: {
            hint: '[status | on | off | models | planner <p>/<m> [effort] | executor [name] <p>/<m> [effort] | default <name> | reviewer <p>/<m>|off | cadence <n> | phase <lead|execute> | reset]',
          },
          handler: (invocation: { agent?: AgentLike | null; rawInput?: string }) => {
            if (!self.isConfigured || !self.config) {
              return {
                kind: 'error',
                text: 'Model Orchestrator is in standby mode (unconfigured). Configure roles in the Model Orchestrator sidebar first.',
              };
            }
            return handleSlashCommand(self as unknown as CommandControllerSurface, invocation);
          },
        });
      });
    }
  }

  async [Service.init](): Promise<void> {
    const ctx = this.ctx;
    this.initialized = true;
    this.registerRoutes();

    if (this.isConfigured && this.config) {
      this.activateRuntimeFeaturesIfNeeded();
      void this.validateConfiguredRolesAtStartup();
    }

    ctx.on('agent/created', ({ agent }: { agent: AgentLike }) => {
      if (!this.isConfigured || !this.config) return;
      this.initAgent(agent);
    });

    ctx.on('agent/disposed', ({ agent }: { agent: AgentLike }) => {
      this.states.delete(agent.session.id);
      this.stepStartTimes.delete(agent.session.id);
      this.lastModelRoutes.delete(agent.session.id);
      this.sessionMetrics.delete(agent.session.id);
    });

    ctx.on('agent/pre-step', async ({ agent, messages, signal }: any, next: () => Promise<any>) => {
      const decision = await next();
      if (!this.isConfigured || !this.config || decision.kind === 'reject' || signal?.aborted) return decision;
      const cfg = this.config;

      let current = this.getState(agent.session.id);
      if (!current.enabled) return decision;
      if (
        cfg.reviewOnUserMessage &&
        current.phase === 'execute' &&
        !current.reviewDue &&
        Array.isArray(messages) &&
        messages.some(isUserInterruptMessage)
      ) {
        const notice =
          `[plan review due] New user input arrived during execute phase. ` +
          `All tools except \`${cfg.enterToolName}\` are now refused. ` +
          `Call \`${cfg.enterToolName}\` with current progress so the planner can evaluate the updated request.`;
        const latched = latchReviewDue(current, 'user_message', notice);
        current = latched.state;
        this.setState(agent.session, current);
        this.writeTrace(agent.session.id, 'review_due_latched', current, {
          trigger: 'user_message',
        });
      }

      const { notice, state: nextState } = consumePendingNotice(current);
      if (!notice) return decision;
      this.states.set(agent.session.id, nextState);
      return {
        ...decision,
        messages: [...decision.messages, makeNoticeMessage(notice)],
      };
    });

    ctx.on('tools/result', (exec: any, result: any) => {
      if (!this.isConfigured || !this.config) return;
      const cfg = this.config;
      const sessionId = exec?.agent?.session?.id;
      if (!sessionId) return;
      const current = this.getState(sessionId);
      if (!current.enabled) return;
      const isError = Boolean(result?.isError || result?.error || result?.ok === false || result?.kind === 'error');
      const errCode = result?.error?.code ?? result?.info?.code;
      const isGateDenial =
        errCode === 'PLAN_MODE_READ_ONLY' ||
        errCode === 'REVIEW_MODE_READ_ONLY' ||
        errCode === 'PLAN_REVIEW_DUE';
      const outcome = onToolOutcome(
        current,
        { toolName: exec.name, isError, isGateDenial },
        cfg,
      );
      if (outcome.state !== current) {
        this.setState(exec.agent.session, outcome.state, outcome.latched);
        if (outcome.latched) {
          this.writeTrace(sessionId, 'review_due_latched', outcome.state, {
            trigger: 'consecutive_failures',
            toolName: exec.name,
          });
        }
      }
    });

    ctx.on('session/event', (session: { id: string }, event: any) => {
      if (!event || !this.isConfigured || !this.config) return;
      const cfg = this.config;
      if (event.type === 'step/start') {
        if (!this.getState(session.id).enabled) return;
        const startMs = typeof event.time === 'number' ? event.time : Date.now();
        this.stepStartTimes.set(session.id, startMs);
        return;
      }
      if (event.type !== 'assistant/message') return;
      const current = this.getState(session.id);
      if (!current.enabled) return;
      const activeRole = this.roleForState(current);
      const msg = getEventMessage(event);
      const usage = extractUsage(event?.data ?? event);
      const sourceModel = msg?.source?.model ?? null;
      const sourceProvider = msg?.source?.provider ?? null;
      const endMs = typeof event.time === 'number' ? event.time : Date.now();
      const startMs = this.stepStartTimes.get(session.id);
      const stepDurationMs = typeof startMs === 'number' && endMs >= startMs ? endMs - startMs : null;
      this.stepStartTimes.delete(session.id);

      const routeKey = sourceProvider && sourceModel ? `${sourceProvider}/${sourceModel}` : null;
      const prevRoute = this.lastModelRoutes.get(session.id) ?? null;
      const switchedFrom = routeKey && prevRoute && prevRoute !== routeKey ? prevRoute : null;
      if (routeKey) this.lastModelRoutes.set(session.id, routeKey);

      const uncachedIn = usage?.inputTokens ?? 0;
      const cacheRead = usage?.cacheReadTokens ?? 0;
      const totalIn = uncachedIn + cacheRead;
      const cacheHitRatio = totalIn > 0 ? Number((cacheRead / totalIn).toFixed(4)) : null;

      const prevMetrics = this.sessionMetrics.get(session.id) ?? {
        steps: 0,
        totalDurationMs: 0,
        totalUncachedInputTokens: 0,
        totalCacheReadTokens: 0,
        totalOutputTokens: 0,
      };
      this.sessionMetrics.set(session.id, {
        steps: prevMetrics.steps + 1,
        totalDurationMs: prevMetrics.totalDurationMs + (stepDurationMs ?? 0),
        totalUncachedInputTokens: prevMetrics.totalUncachedInputTokens + uncachedIn,
        totalCacheReadTokens: prevMetrics.totalCacheReadTokens + cacheRead,
        totalOutputTokens: prevMetrics.totalOutputTokens + (usage?.outputTokens ?? 0),
      });

      const stepTelemetry = {
        sourceProvider,
        sourceModel,
        reasoningEffort: activeRole.reasoningEffort ?? null,
        stepDurationMs,
        switchedFrom,
        cacheHitRatio,
        usage,
      };

      const calls = inspectHandoffCalls(event, cfg);

      const stepOutcome = onAssistantStepCompleted(current, calls, cfg);
      if (stepOutcome.action === 'plan_handback' && stepOutcome.targetRole) {
        const agent = ctx.agents?.get?.(session.id);
        this.setState(session, stepOutcome.state);
        if (agent) {
          agent.model.select(roleToSelection(stepOutcome.targetRole));
        }
        this.writeTrace(session.id, 'plan_handback', stepOutcome.state, {
          ...stepTelemetry,
          target: formatRole(stepOutcome.targetRole),
        });
      } else if (stepOutcome.action === 'latch_review_due') {
        this.setState(session, stepOutcome.state);
        this.writeTrace(session.id, 'review_due_latched', stepOutcome.state, {
          trigger: current.phase === 'review' ? 'review_step_cap' : 'cadence_cap',
          ...stepTelemetry,
        });
      } else {
        this.states.set(session.id, stepOutcome.state);
        this.writeTrace(session.id, 'step_completed', stepOutcome.state, {
          ...stepTelemetry,
          calledEnterPlan: calls.calledEnterPlan,
          calledExitPlan: calls.calledExitPlan,
          calledRequestReview: calls.calledRequestReview,
        });
      }
    });
  }
}

export default ModelOrchestratorController;
