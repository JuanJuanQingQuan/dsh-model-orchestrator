import type { Context } from '@deepseek-ai/cordis';

export interface ModelRoleConfig {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

export interface PlanExecuteConfig {
  planner: ModelRoleConfig;
  executor: ModelRoleConfig;
  reviewCadence?: number;
  maxAllowedReviewCadence?: number;
  failureHandbackThreshold?: number;
  reviewOnUserMessage?: boolean;
  writeTools?: readonly string[];
  exitToolName?: string;
  enterToolName?: string;
  initSessionWithPlanner?: boolean;
  injectGuidance?: boolean;
  tracePath?: string | null;
}

export type PlanExecutePhase = 'plan' | 'execute';

export interface PlanExecuteState {
  phase: PlanExecutePhase;
  execInvocations: number;
  reviewCadence: number;
  reviewDue: boolean;
  reviewDueReason: string | null;
  consecutiveFailures: number;
  switchCount: number;
  lastReason: string | null;
  lastHandoffAt: number | null;
  pendingNotice: string | null;
}

export declare const PLAN_EXECUTE_EVENT = 'plan-execute/state';
export declare const DEFAULT_WRITE_TOOLS: readonly string[];

export declare function resolveConfig(raw: PlanExecuteConfig): Readonly<{
  planner: Readonly<ModelRoleConfig>;
  executor: Readonly<ModelRoleConfig>;
  reviewCadence: number;
  maxAllowedReviewCadence: number;
  failureHandbackThreshold: number;
  reviewOnUserMessage: boolean;
  writeTools: readonly string[];
  exitToolName: string;
  enterToolName: string;
  initSessionWithPlanner: boolean;
  injectGuidance: boolean;
  tracePath: string | null;
}>;

export declare class PlanExecuteController {
  static inject: string[];
  constructor(ctx: Context, rawConfig: PlanExecuteConfig);
  getState(sessionId: string): PlanExecuteState;
}

export default PlanExecuteController;
