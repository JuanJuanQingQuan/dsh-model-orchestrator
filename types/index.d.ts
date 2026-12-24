import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';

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
  /** Named executor roles selectable by `delegate_execution(plan, executor?)`. */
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
  tracePath?: string | null;
}

export type ModelOrchestratorPhase = 'plan' | 'execute' | 'review';

export interface ModelOrchestratorState {
  phase: ModelOrchestratorPhase;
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

export interface RoleOverridePatch {
  planner?: ModelRoleConfig;
  executors?: Record<string, ModelRoleConfig | null>;
  defaultExecutor?: string;
  reviewer?: ModelRoleConfig | null;
  reviewCadence?: number;
  maxReviewSteps?: number;
  failureHandbackThreshold?: number;
}

export declare const PLAN_EXECUTE_EVENT = 'model-orchestrator/state';
export declare const DEFAULT_WRITE_TOOLS: readonly string[];

export declare function resolveConfig(raw: ModelOrchestratorConfig): Readonly<{
  planner: Readonly<ModelRoleConfig>;
  executor: Readonly<ModelRoleConfig>;
  executors: Readonly<Record<string, Readonly<ModelRoleConfig>>>;
  defaultExecutor: string;
  reviewer: Readonly<ModelRoleConfig> | null;
  reviewCadence: number;
  maxAllowedReviewCadence: number;
  maxReviewSteps: number;
  failureHandbackThreshold: number;
  reviewOnUserMessage: boolean;
  writeTools: readonly string[];
  exitToolName: string;
  enterToolName: string;
  reviewToolName: string;
  commandName: string | null;
  overridesPath: string | null | undefined;
  initSessionWithPlanner: boolean;
  injectGuidance: boolean;
  tracePath: string | null;
}>;

export declare class ModelOrchestratorController {
  static inject: string[];
  constructor(ctx: Context, rawConfig: ModelOrchestratorConfig);
  getConfig(): ReturnType<typeof resolveConfig>;
  getState(sessionId: string): ModelOrchestratorState;
  updateRoles(patch: RoleOverridePatch, options?: { agent?: Agent | null; persist?: boolean }): Promise<ReturnType<typeof resolveConfig>>;
  resetRoles(options?: { agent?: Agent | null; persist?: boolean }): Promise<ReturnType<typeof resolveConfig>>;
  switchSessionPhase(agent: Agent, targetPhase: 'plan' | 'execute', executorArg?: string): Readonly<ModelRoleConfig>;
}

export default ModelOrchestratorController;
