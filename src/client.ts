(globalThis as Record<string, any>).__ModuleLoader__.load({
  id: 'dsh-model-orchestrator',
  factory(require: (id: string) => any) {
    const React = require('react');
    const h = React.createElement;
    const g = globalThis as Record<string, any>;
    const useState: <T>(initial: T | (() => T)) => [T, (next: T | ((prev: T) => T)) => void] = React.useState;
    const useEffect: (fn: () => any, deps?: any[]) => void = React.useEffect;
    const useRef: <T>(initial: T) => { current: T } = React.useRef;
    const useCallback: <T extends (...args: any[]) => any>(fn: T, deps?: any[]) => T = React.useCallback;

interface RoleDraft {
  provider: string;
  model: string;
  reasoningEffort: string;
  description: string;
  customMode: boolean;
}

interface ApiResult {
  status: number;
  ok: boolean;
  value: any;
  error: any;
}

type TranslateFn = (key: string, params?: Record<string, any>) => string;

const EN_DICT: Record<string, string> = {
  'nav.sidebarTitle': 'Model orchestrator',
  'nav.sessionTab': 'Orchestration',

  'global.title': 'Model orchestrator',
  'global.subtitle': 'Manage model roles, supervision gates, and the cross-session trace ledger.',
  'global.badge.overrides': 'Runtime Overrides Active',
  'global.badge.yaml': 'YAML Default',
  'global.badge.standby': 'Standby / Unconfigured',
  'global.reset': 'Reset to YAML',
  'global.refresh': 'Refresh',
  'global.loading': 'Loading orchestrator configuration...',
  'global.loadError': 'Failed to load orchestrator configuration',
  'global.dismiss': 'Dismiss',

  'standby.title': 'Initialize orchestrator',
  'standby.desc': 'The orchestrator is in standby mode. Pick a planner (LEAD) and an initial executor tier to activate it.',
  'standby.tierName': 'Executor tier name',
  'standby.init': 'Initialize Orchestrator',
  'standby.required': 'Provider and model are required for planner and executor.',

  'role.provider': 'Provider',
  'role.model': 'Model',
  'role.effort': 'Reasoning effort',
  'role.effortDefault': 'Default (provider default)',
  'role.description': 'Description (optional)',
  'role.customMode': 'Custom <provider>/<model>',
  'role.catalogMode': 'Use catalog picker',
  'role.selectProvider': 'Select provider',
  'role.selectModel': 'Select model',
  'role.providerPlaceholder': 'provider id',
  'role.modelPlaceholder': 'model id',
  'role.effortPlaceholder': 'e.g. low / medium / high',

  'planner.title': 'Planner (LEAD)',
  'planner.desc': 'Strong reasoning model for investigation, contracts, and course corrections.',
  'planner.save': 'Save Planner',

  'executors.title': 'Executors',
  'executors.desc': 'Named executor tiers selectable via delegate_execution.',
  'executors.default': 'Default',
  'executors.setDefault': 'Set Default',
  'executors.edit': 'Edit',
  'executors.cancel': 'Cancel',
  'executors.save': 'Save',
  'executors.delete': 'Delete',
  'executors.deleteLastHint': 'At least one executor is required.',
  'executors.add': '+ Add Executor',
  'executors.addTitle': 'New executor tier',
  'executors.addSubmit': 'Add Executor',
  'executors.nameRequired': 'Executor tier name is required.',
  'executors.nameExists': 'An executor with this name already exists.',

  'reviewer.title': 'Reviewer (Read-Only)',
  'reviewer.desc': 'Optional independent reviewer that can inspect state and report findings via request_review.',
  'reviewer.toggle': 'Enable reviewer',
  'reviewer.enabled': 'Enabled',
  'reviewer.disabled': 'Disabled',
  'reviewer.draft': 'Draft (unsaved)',
  'reviewer.cancel': 'Cancel',
  'reviewer.save': 'Save Reviewer',

  'gates.title': 'Supervision Gates',
  'gates.desc': 'Step budgets and failure thresholds that latch reviewDue and force handbacks.',
  'gates.reviewCadence': 'Review cadence (0..{max})',
  'gates.reviewCadenceHint': '0 disables periodic review checkpoints.',
  'gates.maxReviewSteps': 'Max review steps (0 = unlimited)',
  'gates.failureThreshold': 'Failure handback threshold (0 = off)',
  'gates.blockWrite': 'Block writes in LEAD',
  'gates.reviewOnUserMessage': 'Review on user message',
  'gates.on': 'On',
  'gates.off': 'Off',
  'gates.save': 'Save Gates',
  'gates.invalid': 'Gates must be non-negative integers within allowed bounds.',

  'trace.title': 'Cross-Session Trace Ledger',
  'trace.desc': 'Aggregated cost, cache hit, gate denials, and recent transitions from the JSONL trace file.',
  'trace.unconfigured': 'Trace ledger is not configured yet. Add tracePath to cordis.patch.yml to collect cross-session metrics:',
  'trace.missing': 'Trace file does not exist yet. It will be created on the first orchestrated step.',
  'trace.error': 'Failed to read trace ledger',
  'trace.truncated': 'Only the tail 4 MiB window was read.',
  'trace.corrupt': 'Skipped corrupt lines: {count}',
  'trace.sessions': 'Sessions',
  'trace.steps': 'Total Steps',
  'trace.switches': 'Phase Switches',
  'trace.cacheHit': 'Cache Hit %',
  'trace.tokens': 'Tokens (In / Cache / Out)',
  'trace.denials': 'Gate Denials / Forced Handbacks',
  'trace.byModel': 'By Model',
  'trace.recentEvents': 'Recent Events',
  'trace.noEvents': 'No trace events recorded yet.',
  'trace.noModels': 'No model telemetry recorded yet.',
  'trace.col.route': 'Model Route',
  'trace.col.steps': 'Steps',
  'trace.col.duration': 'Duration',
  'trace.col.input': 'Input (Uncached)',
  'trace.col.cacheRead': 'Cache Read',
  'trace.col.hit': 'Hit %',
  'trace.col.output': 'Output',

  'session.loading': 'Loading session orchestration state...',
  'session.loadError': 'Failed to load session orchestration state',
  'session.noSession': 'No session selected.',
  'session.standby': 'Model orchestrator is in standby mode. Configure roles in the Model orchestrator sidebar panel to enable orchestration.',
  'session.newTitle': 'New / Empty Session',
  'session.newDesc': 'This session has no persisted events yet. It starts in LEAD phase with planner {model} on the first prompt.',
  'session.phase.lead': 'LEAD',
  'session.phase.execute': 'EXECUTE',
  'session.phase.review': 'REVIEW',
  'session.live': 'Live',
  'session.offline': 'History / Offline',
  'session.activeModel': 'Active model',
  'session.stepBudget': 'Step budget',
  'session.budget.lead': 'LEAD phase — ready for decisions and delegation.',
  'session.budget.executeUnlimited': 'Review cadence disabled (0).',
  'session.budget.reviewUnlimited': 'Review steps unlimited (0).',
  'session.failures': 'Consecutive failures',
  'session.reviewDue.title': 'Review checkpoint latched (reviewDue)',
  'session.reviewDue.desc': 'Reason: {reason}. All tools except return_to_lead are gated until a structured report is submitted.',
  'session.manual.title': 'Manual phase switch',
  'session.manual.lead': 'Switch to LEAD',
  'session.manual.execute': 'Switch to EXECUTE',
  'session.manual.executor': 'Executor',
  'session.manual.refresh': 'Refresh',
  'session.manual.offlineHint': 'Historical offline session — send a new message to activate live switching.',
  'session.metrics.title': 'Session Metrics & Phase Breakdown',
  'session.metrics.steps': 'Total Steps',
  'session.metrics.switches': 'Phase Switches',
  'session.metrics.time': 'LLM Time',
  'session.metrics.cacheHit': 'Cache Hit %',
  'session.metrics.tokens': 'Tokens (In / Cache / Out)',
  'session.breakdown.phase': 'Phase',
  'session.breakdown.steps': 'Steps',
  'session.breakdown.duration': 'Duration',
  'session.breakdown.tokens': 'In / Cache / Out',
  'session.timeline.title': 'Orchestration History Timeline',
  'session.timeline.all': 'All ({count})',
  'session.timeline.handoffs': 'Handoffs ({count})',
  'session.timeline.steps': 'Steps ({count})',
  'session.timeline.empty': 'No orchestration events in this view yet.',
  'session.handoff.forced': 'forced',
  'session.handoff.expand': 'Expand {label}',
  'session.handoff.collapse': 'Collapse {label}',
  'session.handoff.brief': 'brief',
  'session.handoff.scope': 'scope',
  'session.handoff.report': 'report',
  'session.handoff.payload': 'Handoff payload',
  'session.step.gateDenied': 'Gate Denied: {tools}',
  'session.step.cache': 'cache {pct}',
  'session.action.error': 'Action failed',

  'notice.plannerSaved': 'Planner updated.',
  'notice.executorSaved': 'Executor updated.',
  'notice.executorAdded': 'Executor added.',
  'notice.executorDeleted': 'Executor deleted.',
  'notice.defaultSet': 'Default executor updated.',
  'notice.reviewerSaved': 'Reviewer updated.',
  'notice.reviewerDisabled': 'Reviewer disabled.',
  'notice.gatesSaved': 'Supervision gates updated.',
  'notice.resetDone': 'Reset to YAML defaults.',
  'notice.initialized': 'Orchestrator initialized.',

  'common.na': 'N/A',
};

const ZH_DICT: Record<string, string> = {
  'nav.sidebarTitle': '模型编排',
  'nav.sessionTab': '编排状态',

  'global.title': '模型编排',
  'global.subtitle': '管理模型角色、监督门控与跨会话编排账本。',
  'global.badge.overrides': '运行时覆盖生效中',
  'global.badge.yaml': 'YAML 默认配置',
  'global.badge.standby': '待机 / 未配置',
  'global.reset': '恢复初始 YAML',
  'global.refresh': '刷新',
  'global.loading': '正在加载编排配置...',
  'global.loadError': '加载编排配置失败',
  'global.dismiss': '关闭',

  'standby.title': '初始化模型编排',
  'standby.desc': '编排器当前处于待机模式。请选择 Planner（LEAD）与初始 Executor 档位以启用。',
  'standby.tierName': 'Executor 档位名称',
  'standby.init': '初始化编排',
  'standby.required': 'Planner 与 Executor 必须填写 Provider 和 Model。',

  'role.provider': 'Provider',
  'role.model': 'Model',
  'role.effort': '推理思考档位',
  'role.effortDefault': '默认（跟随 Provider）',
  'role.description': '描述（可选）',
  'role.customMode': '自定义 <provider>/<model>',
  'role.catalogMode': '使用模型目录选择',
  'role.selectProvider': '选择 Provider',
  'role.selectModel': '选择 Model',
  'role.providerPlaceholder': 'provider 标识',
  'role.modelPlaceholder': 'model 标识',
  'role.effortPlaceholder': '例如 low / medium / high',

  'planner.title': 'Planner（LEAD）',
  'planner.desc': '负责调研、契约设计与纠偏的高推理模型。',
  'planner.save': '保存 Planner',

  'executors.title': 'Executors 执行档位',
  'executors.desc': '可通过 delegate_execution 选择的命名执行档位。',
  'executors.default': '默认',
  'executors.setDefault': '设为默认',
  'executors.edit': '编辑',
  'executors.cancel': '取消',
  'executors.save': '保存',
  'executors.delete': '删除',
  'executors.deleteLastHint': '至少需要保留一个 Executor。',
  'executors.add': '+ 新增 Executor',
  'executors.addTitle': '新增 Executor 档位',
  'executors.addSubmit': '添加 Executor',
  'executors.nameRequired': '请填写 Executor 档位名称。',
  'executors.nameExists': '已存在同名 Executor。',

  'reviewer.title': 'Reviewer（只读审查员）',
  'reviewer.desc': '可选的独立审查模型，通过 request_review 检查状态并输出审查结论。',
  'reviewer.toggle': '启用 Reviewer',
  'reviewer.enabled': '已启用',
  'reviewer.disabled': '已禁用',
  'reviewer.draft': '草稿（未保存）',
  'reviewer.cancel': '取消',
  'reviewer.save': '保存 Reviewer',

  'gates.title': '监督门控参数',
  'gates.desc': '步数预算与连续失败阈值，用于锁存 reviewDue 并触发强制交棒。',
  'gates.reviewCadence': '复查步数周期（0..{max}）',
  'gates.reviewCadenceHint': '设为 0 可关闭周期审查检查点。',
  'gates.maxReviewSteps': '审查最大步数（0 表示不限制）',
  'gates.failureThreshold': '连续失败交棒阈值（0 表示关闭）',
  'gates.blockWrite': 'LEAD 阶段禁止写工具',
  'gates.reviewOnUserMessage': '用户消息触发审查',
  'gates.on': '开启',
  'gates.off': '关闭',
  'gates.save': '保存门控',
  'gates.invalid': '门控参数必须为允许范围内的非负整数。',

  'trace.title': '跨会话编排账本',
  'trace.desc': '来自 JSONL 追踪文件的全局成本、缓存命中、门控拦截与最近事件。',
  'trace.unconfigured': '尚未配置追踪账本。在 cordis.patch.yml 中添加 tracePath 即可收集跨会话指标：',
  'trace.missing': '追踪文件尚不存在，将在首次编排步骤执行时自动创建。',
  'trace.error': '读取追踪账本失败',
  'trace.truncated': '仅读取了文件末尾 4 MiB 窗口。',
  'trace.corrupt': '已跳过损坏行：{count}',
  'trace.sessions': '会话数',
  'trace.steps': '总步数',
  'trace.switches': '阶段切换',
  'trace.cacheHit': '缓存命中率',
  'trace.tokens': 'Token（输入 / 缓存 / 输出）',
  'trace.denials': '门控拦截 / 强制交棒',
  'trace.byModel': '按模型统计',
  'trace.recentEvents': '最近事件',
  'trace.noEvents': '暂无追踪事件。',
  'trace.noModels': '暂无模型统计。',
  'trace.col.route': '模型路由',
  'trace.col.steps': '步数',
  'trace.col.duration': '耗时',
  'trace.col.input': '输入（未缓存）',
  'trace.col.cacheRead': '缓存读取',
  'trace.col.hit': '命中率',
  'trace.col.output': '输出',

  'session.loading': '正在加载会话编排状态...',
  'session.loadError': '加载会话编排状态失败',
  'session.noSession': '未选择会话。',
  'session.standby': '模型编排器当前处于待机模式。请在左侧「模型编排」面板中配置角色以启用。',
  'session.newTitle': '新会话 / 空会话',
  'session.newDesc': '该会话尚无持久化事件，首次发送消息时将进入 LEAD 阶段并默认使用 Planner {model}。',
  'session.phase.lead': 'LEAD',
  'session.phase.execute': 'EXECUTE',
  'session.phase.review': 'REVIEW',
  'session.live': '实时在线',
  'session.offline': '历史 / 离线',
  'session.activeModel': '当前生效模型',
  'session.stepBudget': '步数预算',
  'session.budget.lead': 'LEAD 阶段 — 负责决策与任务委派。',
  'session.budget.executeUnlimited': '未启用周期审查（0）。',
  'session.budget.reviewUnlimited': '审查步数不限制（0）。',
  'session.failures': '连续失败计数',
  'session.reviewDue.title': '审查检查点已锁存（reviewDue）',
  'session.reviewDue.desc': '原因：{reason}。除 return_to_lead 外所有工具已被门控，请提交结构化状态报告。',
  'session.manual.title': '手动切换阶段',
  'session.manual.lead': '切回 LEAD',
  'session.manual.execute': '切入 EXECUTE',
  'session.manual.executor': 'Executor 档位',
  'session.manual.refresh': '刷新',
  'session.manual.offlineHint': '历史离线会话，发送新消息激活后可手动切换阶段。',
  'session.metrics.title': '会话指标与阶段分布',
  'session.metrics.steps': '总步数',
  'session.metrics.switches': '阶段切换',
  'session.metrics.time': 'LLM 耗时',
  'session.metrics.cacheHit': '缓存命中率',
  'session.metrics.tokens': 'Token（输入 / 缓存 / 输出）',
  'session.breakdown.phase': '阶段',
  'session.breakdown.steps': '步数',
  'session.breakdown.duration': '耗时',
  'session.breakdown.tokens': '输入 / 缓存 / 输出',
  'session.timeline.title': '编排历史时间轴',
  'session.timeline.all': '全部（{count}）',
  'session.timeline.handoffs': '交接（{count}）',
  'session.timeline.steps': '步骤（{count}）',
  'session.timeline.empty': '当前视图暂无编排事件。',
  'session.handoff.forced': '强制',
  'session.handoff.expand': '展开 {label}',
  'session.handoff.collapse': '收起 {label}',
  'session.handoff.brief': 'brief',
  'session.handoff.scope': 'scope',
  'session.handoff.report': 'report',
  'session.handoff.payload': '交接内容',
  'session.step.gateDenied': '门控拦截：{tools}',
  'session.step.cache': '缓存 {pct}',
  'session.action.error': '操作失败',

  'notice.plannerSaved': 'Planner 已更新。',
  'notice.executorSaved': 'Executor 已更新。',
  'notice.executorAdded': 'Executor 已添加。',
  'notice.executorDeleted': 'Executor 已删除。',
  'notice.defaultSet': '默认 Executor 已更新。',
  'notice.reviewerSaved': 'Reviewer 已更新。',
  'notice.reviewerDisabled': 'Reviewer 已禁用。',
  'notice.gatesSaved': '监督门控已更新。',
  'notice.resetDone': '已恢复初始 YAML 配置。',
  'notice.initialized': '编排器已初始化。',

  'common.na': '无',
};

const CSS_TEXT = [
  '.dmo-root { box-sizing: border-box; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; line-height: 1.45; }',
  '.dmo-root *, .dmo-root *::before, .dmo-root *::after { box-sizing: border-box; }',
  '.dmo-container { height: 100%; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-base); padding: 20px 24px 40px; }',
  '.dmo-inner { max-width: 1040px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }',
  '.dmo-session-root { isolation: isolate; }',
  '.dmo-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }',
  '.dmo-title { margin: 0; font-size: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }',
  '.dmo-subtitle { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }',
  '.dmo-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }',
  '.dmo-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }',
  '.dmo-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
  '.dmo-card-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }',
  '.dmo-card-desc { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }',
  '.dmo-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); border-radius: 7px; padding: 6px 12px; font-size: 12px; font-weight: 500; cursor: pointer; line-height: 1.3; white-space: nowrap; }',
  '.dmo-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-2)); border-color: var(--dsw-alias-brand-primary); }',
  '.dmo-btn:disabled { opacity: 0.5; cursor: not-allowed; }',
  '.dmo-btn-primary { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l2)); font-weight: 600; }',
  '.dmo-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, var(--dsw-alias-bg-layer-1)); border-color: var(--dsw-alias-brand-primary); }',
  '.dmo-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, var(--dsw-alias-border-l1)); }',
  '.dmo-btn-sm { padding: 4px 8px; font-size: 11px; }',
  '.dmo-badge { display: inline-flex; align-items: center; gap: 4px; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 500; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }',
  '.dmo-badge-brand { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent); }',
  '.dmo-badge-success { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent); }',
  '.dmo-badge-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); }',
  '.dmo-badge-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent); color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, transparent); }',
  '.dmo-badge-idle { background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }',
  '.dmo-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; border-radius: 8px; padding: 10px 12px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-banner-ok { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent); color: var(--dsw-alias-state-success-primary); }',
  '.dmo-banner-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, transparent); color: var(--dsw-alias-state-error-primary); }',
  '.dmo-banner-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); color: var(--dsw-alias-state-warn-primary); }',
  '.dmo-banner-info { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent); color: var(--dsw-alias-brand-primary); }',
  '.dmo-banner-sticky { position: sticky; top: 0; z-index: 5; background-color: var(--dsw-alias-bg-layer-1); }',
  '.dmo-banner-sticky.dmo-banner-ok { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, var(--dsw-alias-bg-layer-1)); }',
  '.dmo-banner-sticky.dmo-banner-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, var(--dsw-alias-bg-layer-1)); }',
  '.dmo-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }',
  '.dmo-grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }',
  '.dmo-grid-kpi { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }',
  '.dmo-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }',
  '.dmo-field-label { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }',
  '.dmo-input, .dmo-select { width: 100%; min-width: 0; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 5px 8px; font-size: 12px; font-family: inherit; }',
  '.dmo-select-inline { width: auto; min-width: 120px; max-width: 100%; }',
  '.dmo-input:focus, .dmo-select:focus { outline: 1px solid var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }',
  '.dmo-row { display: flex; align-items: center; gap: 8px; min-width: 0; }',
  '.dmo-row-wrap { flex-wrap: wrap; }',
  '.dmo-muted { color: var(--dsw-alias-label-secondary); font-size: 11px; }',
  '.dmo-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; word-break: break-all; }',
  '.dmo-exec-card { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }',
  '.dmo-exec-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
  '.dmo-exec-name { font-size: 13px; font-weight: 600; }',
  '.dmo-exec-editor { display: flex; flex-direction: column; gap: 10px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }',
  '.dmo-switch { position: relative; width: 36px; height: 20px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 28%, var(--dsw-alias-bg-layer-2)); cursor: pointer; padding: 0; display: inline-flex; align-items: center; }',
  '.dmo-switch:disabled { opacity: 0.5; cursor: not-allowed; }',
  '.dmo-switch-on { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }',
  '.dmo-switch-knob { display: block; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); transform: translateX(2px); transition: transform 0.15s ease; }',
  '.dmo-switch-on .dmo-switch-knob { transform: translateX(18px); }',
  '.dmo-table-wrap { width: 100%; overflow-x: auto; }',
  '.dmo-table { width: 100%; border-collapse: collapse; font-size: 12px; }',
  '.dmo-table th, .dmo-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }',
  '.dmo-table th { color: var(--dsw-alias-label-secondary); font-weight: 600; font-size: 11px; }',
  '.dmo-kpi { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
  '.dmo-kpi-label { font-size: 11px; color: var(--dsw-alias-label-secondary); }',
  '.dmo-kpi-value { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); word-break: break-word; }',
  '.dmo-progress-track { width: 100%; height: 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); overflow: hidden; }',
  '.dmo-progress-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary); }',
  '.dmo-progress-fill-success { background: var(--dsw-alias-state-success-primary); }',
  '.dmo-progress-fill-warn { background: var(--dsw-alias-state-warn-primary); }',
  '.dmo-progress-fill-error { background: var(--dsw-alias-state-error-primary); }',
  '.dmo-dist-bar { display: flex; width: 100%; height: 12px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-dist-seg { height: 100%; }',
  '.dmo-dist-plan { background: var(--dsw-alias-brand-primary); }',
  '.dmo-dist-execute { background: var(--dsw-alias-state-success-primary); }',
  '.dmo-dist-review { background: var(--dsw-alias-state-warn-primary); }',
  '.dmo-breakdown-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-timeline { display: flex; flex-direction: column; gap: 8px; }',
  '.dmo-handoff-card { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
  '.dmo-step-row { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 8px 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }',
  '.dmo-payload-pre { margin: 4px 0 0; padding: 10px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); white-space: pre-wrap; word-break: break-word; font-size: 12px; max-height: 320px; overflow-y: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
  '.dmo-pre-snippet { margin: 0; padding: 10px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); white-space: pre-wrap; word-break: break-word; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
  '.dmo-event-list { display: flex; flex-direction: column; gap: 4px; }',
  '.dmo-event-item { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 4px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 11px; }',
  '.dmo-seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; overflow: hidden; }',
  '.dmo-seg-btn { appearance: none; border: 0; border-right: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); padding: 5px 10px; font-size: 12px; cursor: pointer; }',
  '.dmo-seg-btn:last-child { border-right: 0; }',
  '.dmo-seg-btn-active { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); font-weight: 600; }',
  '.dmo-empty { padding: 24px 12px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 12px; }',
  '.dmo-manual-switch { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }',
  '@media (max-width: 520px) { .dmo-container { padding: 12px 12px 28px; } .dmo-card { padding: 12px; } .dmo-title { font-size: 18px; } }',
].join('\n');

function getLocaleSvc(ctx: any): any {
  return ctx?.locale ?? (typeof ctx?.get === 'function' ? ctx.get('locale') : undefined);
}

function detectLocaleId(localeSvc: any): string {
  let snap: any = null;
  try {
    snap = typeof localeSvc?.getLocale === 'function' ? localeSvc.getLocale() : undefined;
  } catch {
    snap = undefined;
  }
  if (!snap) {
    try {
      snap = typeof localeSvc?.getSnapshot === 'function' ? localeSvc.getSnapshot() : undefined;
    } catch {
      snap = undefined;
    }
  }
  const raw = snap?.active ?? snap?.id ?? snap?.locale ?? 'zh';
  return typeof raw === 'string' && raw ? raw : 'zh';
}

function isZhLocale(localeId: string): boolean {
  return typeof localeId === 'string' && localeId.toLowerCase().startsWith('zh');
}

function translateFor(localeId: string, key: string, params?: Record<string, any>): string {
  const dict = isZhLocale(localeId) ? ZH_DICT : EN_DICT;
  let text = dict[key] ?? EN_DICT[key] ?? key;
  if (params) {
    for (const name of Object.keys(params)) {
      const value = params[name];
      text = text.split('{' + name + '}').join(value === null || value === undefined ? '' : String(value));
    }
  }
  return text;
}

function emptyRoleDraft(): RoleDraft {
  return { provider: '', model: '', reasoningEffort: '', description: '', customMode: false };
}

function roleInCatalog(role: any, catalog: any): boolean {
  const providers = Array.isArray(catalog?.providers) ? catalog.providers : [];
  for (const prov of providers) {
    if (!prov || prov.id !== role?.provider) continue;
    const models = Array.isArray(prov.models) ? prov.models : [];
    for (const m of models) {
      if (m && m.id === role?.model) return true;
    }
  }
  return false;
}

function roleToDraft(role: any, catalog: any): RoleDraft {
  const provider = typeof role?.provider === 'string' ? role.provider : '';
  const model = typeof role?.model === 'string' ? role.model : '';
  const known = roleInCatalog({ provider, model }, catalog);
  const hasCatalog = Array.isArray(catalog?.providers) && catalog.providers.length > 0;
  return {
    provider,
    model,
    reasoningEffort: typeof role?.reasoningEffort === 'string' ? role.reasoningEffort : '',
    description: typeof role?.description === 'string' ? role.description : '',
    customMode: hasCatalog ? !known : true,
  };
}

function draftToRole(draft: RoleDraft): any {
  const role: any = {
    provider: (draft.provider || '').trim(),
    model: (draft.model || '').trim(),
  };
  const effort = (draft.reasoningEffort || '').trim();
  if (effort) role.reasoningEffort = effort;
  const desc = (draft.description || '').trim();
  if (desc) role.description = desc;
  return role;
}

function formatRoleText(role: any): string {
  if (!role) return '—';
  const effort = role.reasoningEffort ? ' (' + role.reasoningEffort + ')' : '';
  return String(role.provider ?? '') + '/' + String(role.model ?? '') + effort;
}

function formatInt(n: any): string {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  try {
    return Math.round(num).toLocaleString('en-US');
  } catch {
    return String(Math.round(num));
  }
}

function formatDuration(ms: any): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return Math.round(ms) + 'ms';
  return (ms / 1000).toFixed(1) + 's';
}

function formatPct(ratio: any): string {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return '—';
  return (ratio * 100).toFixed(1) + '%';
}

function formatClock(ts: any): string {
  if (ts === null || ts === undefined || ts === '') return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  const pad = (n: number) => (n < 10 ? '0' + n : String(n));
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function shortSessionId(id: any): string {
  if (typeof id !== 'string' || !id) return '—';
  return id.length > 10 ? id.slice(0, 8) + '…' : id;
}

function phaseLabel(phase: any): string {
  if (phase === 'execute') return 'EXECUTE';
  if (phase === 'review') return 'REVIEW';
  return 'LEAD';
}

function phaseShortLabel(phase: any): string {
  if (phase === 'execute') return 'EXEC';
  if (phase === 'review') return 'REV';
  return 'LEAD';
}

function phaseBadgeClass(phase: any): string {
  if (phase === 'execute') return 'dmo-badge-success';
  if (phase === 'review') return 'dmo-badge-warn';
  return 'dmo-badge-brand';
}

function emptyPhaseTotals(): any {
  return { steps: 0, durationMs: 0, uncachedInputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
}

function kpiCard(label: string, value: string, key?: string): any {
  return h(
    'div',
    { key: key ?? label, className: 'dmo-kpi' },
    h('div', { className: 'dmo-kpi-label' }, label),
    h('div', { className: 'dmo-kpi-value' }, value),
  );
}

    async function postApi(endpoint: string, body: any, signal?: any): Promise<ApiResult> {
      const fetchFn = g.fetch;
      if (typeof fetchFn !== 'function') {
        return { status: 0, ok: false, value: undefined, error: { code: 'no_fetch', message: 'fetch unavailable' } };
      }
      const init: Record<string, any> = {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      };
      if (signal) init.signal = signal;
      try {
        const res = await fetchFn(endpoint, init);
        let json: any = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        const status = typeof res?.status === 'number' ? res.status : 0;
        if (json && typeof json === 'object' && typeof json.ok === 'boolean') {
          return { status, ok: json.ok, value: json.value, error: json.error ?? null };
        }
        return {
          status,
          ok: false,
          value: undefined,
          error: { code: 'invalid_response', message: 'Invalid response from server' },
        };
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        return {
          status: 0,
          ok: false,
          value: undefined,
          error: { code: 'network_error', message: err?.message ?? String(err) },
        };
      }
    }

    function useLocale(ctx: any): { localeId: string; t: TranslateFn } {
      const [localeId, setLocaleId] = useState<string>(() => detectLocaleId(getLocaleSvc(ctx)));
      useEffect(() => {
        const svc = getLocaleSvc(ctx);
        setLocaleId(detectLocaleId(svc));
        const cleanups: Array<() => void> = [];
        if (typeof svc?.subscribe === 'function') {
          try {
            const off = svc.subscribe(() => setLocaleId(detectLocaleId(getLocaleSvc(ctx))));
            if (typeof off === 'function') cleanups.push(off);
          } catch {
            // ignore subscription errors
          }
        }
        if (typeof ctx?.on === 'function') {
          try {
            const off = ctx.on('locale/change', () => setLocaleId(detectLocaleId(getLocaleSvc(ctx))));
            if (typeof off === 'function') cleanups.push(off);
          } catch {
            // ignore listener errors
          }
        }
        return () => {
          for (const off of cleanups) {
            try {
              off();
            } catch {
              // ignore cleanup errors
            }
          }
        };
      }, []);
      const t: TranslateFn = (key: string, params?: Record<string, any>) => translateFor(localeId, key, params);
      return { localeId, t };
    }

    function SidebarIcon(props: any): any {
      const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 20;
      const active = Boolean(props?.active);
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: active ? 2 : 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { display: 'block', color: active ? 'var(--dsw-alias-brand-primary)' : 'currentColor' },
        },
        h('circle', { cx: 5, cy: 12, r: 2.2 }),
        h('circle', { cx: 19, cy: 6, r: 2.2 }),
        h('circle', { cx: 19, cy: 18, r: 2.2 }),
        h('path', { d: 'M7.2 12H11l3-6h2.8' }),
        h('path', { d: 'M11 12l3 6h2.8' }),
      );
    }

    function RoleFields(props: {
      catalog: any;
      value: RoleDraft;
      onChange: (next: RoleDraft) => void;
      t: TranslateFn;
      idPrefix: string;
      label?: string;
    }): any {
      const { catalog, value, onChange, t, idPrefix, label } = props;
      const providers: any[] = Array.isArray(catalog?.providers) ? catalog.providers : [];
      const hasCatalog = providers.length > 0;
      const useCatalog = hasCatalog && !value.customMode;
      let selectedProvider: any = null;
      for (const p of providers) {
        if (p && p.id === value.provider) {
          selectedProvider = p;
          break;
        }
      }
      const models: any[] = Array.isArray(selectedProvider?.models) ? selectedProvider.models : [];
      let selectedModel: any = null;
      for (const m of models) {
        if (m && m.id === value.model) {
          selectedModel = m;
          break;
        }
      }
      const supportedEfforts: string[] = Array.isArray(selectedModel?.supportedEfforts)
        ? selectedModel.supportedEfforts.filter((e: any) => typeof e === 'string' && e)
        : [];
      const currentEffortInList = supportedEfforts.includes(value.reasoningEffort);

      const providerModelFields = useCatalog
        ? [
            h(
              'div',
              { className: 'dmo-field', key: 'provider-select' },
              h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-provider' }, t('role.provider')),
              h(
                'select',
                {
                  id: idPrefix + '-provider',
                  className: 'dmo-select',
                  value: value.provider,
                  onChange: (e: any) => {
                    const pid = e?.target?.value ?? '';
                    let firstModelId = '';
                    for (const p of providers) {
                      if (p && p.id === pid) {
                        const pModels = Array.isArray(p.models) ? p.models : [];
                        if (pModels[0] && typeof pModels[0].id === 'string') firstModelId = pModels[0].id;
                        break;
                      }
                    }
                    onChange({ ...value, provider: pid, model: firstModelId, reasoningEffort: '' });
                  },
                },
                h('option', { value: '' }, t('role.selectProvider')),
                ...providers.map((p: any) => h('option', { key: p.id, value: p.id }, p.id)),
              ),
            ),
            h(
              'div',
              { className: 'dmo-field', key: 'model-select' },
              h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-model' }, t('role.model')),
              h(
                'select',
                {
                  id: idPrefix + '-model',
                  className: 'dmo-select',
                  value: value.model,
                  onChange: (e: any) => {
                    const mid = e?.target?.value ?? '';
                    let effort = value.reasoningEffort;
                    let found = false;
                    for (const m of models) {
                      if (m && m.id === mid) {
                        const efforts = Array.isArray(m.supportedEfforts) ? m.supportedEfforts : [];
                        if (efforts.length > 0 && !efforts.includes(effort)) effort = '';
                        found = true;
                        break;
                      }
                    }
                    if (!found) effort = '';
                    onChange({ ...value, model: mid, reasoningEffort: effort });
                  },
                },
                h('option', { value: '' }, t('role.selectModel')),
                ...models.map((m: any) =>
                  h('option', { key: m.id, value: m.id }, m.name ? m.id + ' (' + m.name + ')' : m.id),
                ),
              ),
            ),
          ]
        : [
            h(
              'div',
              { className: 'dmo-field', key: 'provider-input' },
              h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-provider' }, t('role.provider')),
              h('input', {
                id: idPrefix + '-provider',
                className: 'dmo-input',
                type: 'text',
                placeholder: t('role.providerPlaceholder'),
                value: value.provider,
                onChange: (e: any) => onChange({ ...value, provider: e?.target?.value ?? '' }),
              }),
            ),
            h(
              'div',
              { className: 'dmo-field', key: 'model-input' },
              h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-model' }, t('role.model')),
              h('input', {
                id: idPrefix + '-model',
                className: 'dmo-input',
                type: 'text',
                placeholder: t('role.modelPlaceholder'),
                value: value.model,
                onChange: (e: any) => onChange({ ...value, model: e?.target?.value ?? '' }),
              }),
            ),
          ];

      const effortField =
        supportedEfforts.length > 0
          ? h(
              'div',
              { className: 'dmo-field', key: 'effort-select' },
              h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-effort' }, t('role.effort')),
              h(
                'select',
                {
                  id: idPrefix + '-effort',
                  className: 'dmo-select',
                  value: value.reasoningEffort,
                  onChange: (e: any) => onChange({ ...value, reasoningEffort: e?.target?.value ?? '' }),
                },
                h('option', { value: '' }, t('role.effortDefault')),
                value.reasoningEffort && !currentEffortInList
                  ? h('option', { value: value.reasoningEffort }, value.reasoningEffort)
                  : null,
                ...supportedEfforts.map((eff: string) => h('option', { key: eff, value: eff }, eff)),
              ),
            )
          : h(
              'div',
              { className: 'dmo-field', key: 'effort-input' },
              h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-effort' }, t('role.effort')),
              h('input', {
                id: idPrefix + '-effort',
                className: 'dmo-input',
                type: 'text',
                placeholder: t('role.effortPlaceholder'),
                value: value.reasoningEffort,
                onChange: (e: any) => onChange({ ...value, reasoningEffort: e?.target?.value ?? '' }),
              }),
            );

      const descriptionField = h(
        'div',
        { className: 'dmo-field', key: 'description-input' },
        h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-desc' }, t('role.description')),
        h('input', {
          id: idPrefix + '-desc',
          className: 'dmo-input',
          type: 'text',
          value: value.description,
          onChange: (e: any) => onChange({ ...value, description: e?.target?.value ?? '' }),
        }),
      );

      const modeToggle = hasCatalog
        ? h(
            'div',
            { className: 'dmo-actions', key: 'mode-toggle' },
            h(
              'button',
              {
                type: 'button',
                className: 'dmo-btn dmo-btn-sm',
                onClick: () => onChange({ ...value, customMode: !value.customMode }),
              },
              value.customMode ? t('role.catalogMode') : t('role.customMode'),
            ),
          )
        : null;

      return h(
        'div',
        { className: 'dmo-role-editor' },
        label ? h('div', { className: 'dmo-field-label' }, label) : null,
        modeToggle,
        h('div', { className: 'dmo-grid-2' }, ...providerModelFields, effortField, descriptionField),
      );
    }

    function renderTraceCard(trace: any, t: TranslateFn): any {
      if (!trace) return null;
      const body: any[] = [];
      if (trace.status === 'ok') {
        if (trace.truncated || trace.corruptLines > 0) {
          body.push(
            h(
              'div',
              { className: 'dmo-row dmo-row-wrap', key: 'trace-notes' },
              trace.truncated
                ? h('span', { className: 'dmo-badge dmo-badge-warn' }, t('trace.truncated'))
                : null,
              trace.corruptLines > 0
                ? h('span', { className: 'dmo-badge dmo-badge-warn' }, t('trace.corrupt', { count: trace.corruptLines }))
                : null,
            ),
          );
        }
        body.push(
          h(
            'div',
            { className: 'dmo-grid-kpi', key: 'trace-kpis' },
            kpiCard(t('trace.sessions'), formatInt(trace.sessionCount), 'kpi-sessions'),
            kpiCard(t('trace.steps'), formatInt(trace.totalSteps), 'kpi-steps'),
            kpiCard(t('trace.switches'), formatInt(trace.totalSwitches), 'kpi-switches'),
            kpiCard(t('trace.cacheHit'), formatPct(trace.overallCacheHitRatio), 'kpi-cache'),
            kpiCard(
              t('trace.tokens'),
              formatInt(trace.totalUncachedInputTokens) +
                ' / ' +
                formatInt(trace.totalCacheReadTokens) +
                ' / ' +
                formatInt(trace.totalOutputTokens),
              'kpi-tokens',
            ),
            kpiCard(
              t('trace.denials'),
              formatInt(trace.gateDenials) + ' / ' + formatInt(trace.planHandbacks),
              'kpi-denials',
            ),
          ),
        );

        const models: any[] = Array.isArray(trace.byModel) ? trace.byModel : [];
        if (models.length > 0) {
          body.push(
            h(
              'div',
              { className: 'dmo-table-wrap', key: 'trace-table' },
              h(
                'table',
                { className: 'dmo-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, t('trace.col.route')),
                    h('th', null, t('trace.col.steps')),
                    h('th', null, t('trace.col.duration')),
                    h('th', null, t('trace.col.input')),
                    h('th', null, t('trace.col.cacheRead')),
                    h('th', null, t('trace.col.hit')),
                    h('th', null, t('trace.col.output')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  ...models.map((m: any, idx: number) =>
                    h(
                      'tr',
                      { key: 'model-' + idx + '-' + String(m?.route ?? '') },
                      h('td', { className: 'dmo-mono' }, String(m?.route ?? '—')),
                      h('td', null, formatInt(m?.steps)),
                      h('td', null, formatDuration(m?.durationMs)),
                      h('td', null, formatInt(m?.uncachedInputTokens)),
                      h('td', null, formatInt(m?.cacheReadTokens)),
                      h('td', null, formatPct(m?.cacheHitRatio)),
                      h('td', null, formatInt(m?.outputTokens)),
                    ),
                  ),
                ),
              ),
            ),
          );
        } else {
          body.push(h('div', { className: 'dmo-muted', key: 'no-models' }, t('trace.noModels')));
        }

        const events: any[] = Array.isArray(trace.recentEvents) ? trace.recentEvents : [];
        body.push(h('h3', { className: 'dmo-card-title', key: 'recent-title' }, t('trace.recentEvents')));
        if (events.length > 0) {
          body.push(
            h(
              'div',
              { className: 'dmo-event-list', key: 'recent-events' },
              ...events.map((ev: any, i: number) =>
                h(
                  'div',
                  { key: 'ev-' + i, className: 'dmo-event-item' },
                  h('span', { className: 'dmo-muted dmo-mono' }, formatClock(ev?.ts)),
                  h('span', { className: 'dmo-mono' }, shortSessionId(ev?.sessionId)),
                  h('span', { className: 'dmo-badge dmo-badge-brand' }, String(ev?.event || 'event')),
                  ev?.phase
                    ? h(
                        'span',
                        { className: 'dmo-muted' },
                        String(ev.phase) + (ev.activeExecutor ? ':' + String(ev.activeExecutor) : ''),
                      )
                    : null,
                  ev?.target ? h('span', { className: 'dmo-mono' }, String(ev.target)) : null,
                  ev?.toolName ? h('span', { className: 'dmo-mono' }, String(ev.toolName)) : null,
                  ev?.reason ? h('span', { className: 'dmo-muted' }, String(ev.reason)) : null,
                ),
              ),
            ),
          );
        } else {
          body.push(h('div', { className: 'dmo-muted', key: 'no-events' }, t('trace.noEvents')));
        }
      } else if (trace.status === 'unconfigured') {
        body.push(
          h('p', { className: 'dmo-card-desc', key: 'trace-guide-desc' }, t('trace.unconfigured')),
          h(
            'pre',
            { className: 'dmo-pre-snippet', key: 'trace-guide-snippet' },
            '# ~/.dsh/cordis.patch.yml (add tracePath inside your model-orchestrator config)\n' +
              '- id: model-orchestrator\n' +
              '  config:\n' +
              '    # ...keep planner & executors...\n' +
              '    tracePath: ~/.dsh/orchestrator-trace.jsonl\n',
          ),
        );
      } else if (trace.status === 'missing') {
        body.push(h('p', { className: 'dmo-card-desc', key: 'trace-guide-desc' }, t('trace.missing')));
        if (trace.tracePath) {
          body.push(h('div', { className: 'dmo-mono', key: 'missing-path' }, String(trace.tracePath)));
        }
      } else {
        body.push(
          h(
            'div',
            { className: 'dmo-banner dmo-banner-error', key: 'trace-error' },
            t('trace.error') + (trace.errorMessage ? ': ' + String(trace.errorMessage) : ''),
          ),
        );
      }
      return h(
        'div',
        { className: 'dmo-card', key: 'trace-card' },
        h('div', { className: 'dmo-card-head' }, h('h2', { className: 'dmo-card-title' }, t('trace.title'))),
        h('p', { className: 'dmo-card-desc' }, t('trace.desc')),
        ...body,
      );
    }

    function apply(ctx: any): void {
      function GlobalPanel(_props: any): any {
        const { t } = useLocale(ctx);
        const [data, setData] = useState<any>(null);
        const [loading, setLoading] = useState<boolean>(true);
        const [loadError, setLoadError] = useState<string | null>(null);
        const [notice, setNotice] = useState<{ kind: string; text: string } | null>(null);
        const [busy, setBusy] = useState<boolean>(false);
        const [reloadTick, setReloadTick] = useState<number>(0);
        const [plannerDraft, setPlannerDraft] = useState<RoleDraft>(emptyRoleDraft());
        const [execDrafts, setExecDrafts] = useState<Record<string, RoleDraft>>({});
        const [editingExec, setEditingExec] = useState<string | null>(null);
        const [reviewerDraft, setReviewerDraft] = useState<RoleDraft>(emptyRoleDraft());
        const [reviewerToggle, setReviewerToggle] = useState<boolean | null>(null);
        const [gatesDraft, setGatesDraft] = useState<{
          reviewCadence: string;
          maxReviewSteps: string;
          failureHandbackThreshold: string;
        }>({ reviewCadence: '15', maxReviewSteps: '8', failureHandbackThreshold: '2' });
        const [addOpen, setAddOpen] = useState<boolean>(false);
        const [addName, setAddName] = useState<string>('');
        const [addDraft, setAddDraft] = useState<RoleDraft>(emptyRoleDraft());
        const [standbyTierName, setStandbyTierName] = useState<string>('default');
        const [standbyPlanner, setStandbyPlanner] = useState<RoleDraft>(emptyRoleDraft());
        const [standbyExec, setStandbyExec] = useState<RoleDraft>(emptyRoleDraft());

        function syncDraftsFromServer(value: any): void {
          const cfg = value?.config;
          const catalog = value?.catalog;
          if (!cfg) {
            const providers: any[] = Array.isArray(catalog?.providers) ? catalog.providers : [];
            const firstProv = providers[0];
            const firstModels: any[] = Array.isArray(firstProv?.models) ? firstProv.models : [];
            const firstModel = firstModels[0];
            if (firstProv && firstModel && !standbyPlanner.provider && !standbyExec.provider) {
              const base = roleToDraft({ provider: firstProv.id, model: firstModel.id }, catalog);
              setStandbyPlanner(base);
              setStandbyExec({ ...base });
            }
            setReviewerToggle(null);
            return;
          }
          setPlannerDraft(roleToDraft(cfg.planner, catalog));
          const drafts: Record<string, RoleDraft> = {};
          const executors: Record<string, any> = cfg.executors ?? {};
          for (const name of Object.keys(executors)) {
            drafts[name] = roleToDraft(executors[name], catalog);
          }
          setExecDrafts(drafts);
          setReviewerDraft(cfg.reviewer ? roleToDraft(cfg.reviewer, catalog) : roleToDraft(cfg.planner, catalog));
          setReviewerToggle(null);
          setGatesDraft({
            reviewCadence: String(cfg.reviewCadence ?? 15),
            maxReviewSteps: String(cfg.maxReviewSteps ?? 8),
            failureHandbackThreshold: String(cfg.failureHandbackThreshold ?? 2),
          });
          setStandbyPlanner(roleToDraft(cfg.planner, catalog));
          setStandbyExec(roleToDraft(cfg.executor ?? cfg.planner, catalog));
        }

        useEffect(() => {
          let cancelled = false;
          setLoading(true);
          setLoadError(null);
          postApi('api/model-orchestrator/global', {})
            .then((res) => {
              if (cancelled) return;
              if (!res.ok) {
                setLoadError(res.error?.message ?? t('global.loadError'));
                setLoading(false);
                return;
              }
              setData(res.value);
              syncDraftsFromServer(res.value);
              setLoading(false);
            })
            .catch((err: any) => {
              if (cancelled) return;
              setLoadError(err?.message ?? t('global.loadError'));
              setLoading(false);
            });
          return () => {
            cancelled = true;
          };
        }, [reloadTick]);

        async function runAction(action: any, okMessage: string): Promise<boolean> {
          if (busy) return false;
          setBusy(true);
          setNotice(null);
          try {
            const res = await postApi('api/model-orchestrator/action', action);
            if (!res.ok) {
              setNotice({ kind: 'error', text: res.error?.message ?? t('session.action.error') });
              return false;
            }
            setNotice({ kind: 'ok', text: okMessage });
            setReloadTick((n: number) => n + 1);
            return true;
          } catch (err: any) {
            setNotice({ kind: 'error', text: err?.message ?? t('session.action.error') });
            return false;
          } finally {
            setBusy(false);
          }
        }

        const rootChildren: any[] = [h('style', { key: 'dmo-style' }, CSS_TEXT)];

        if (!data) {
          rootChildren.push(
            h(
              'div',
              { key: 'dmo-container', className: 'dmo-container' },
              h(
                'div',
                { className: 'dmo-inner' },
                loadError
                  ? h('div', { className: 'dmo-banner dmo-banner-error' }, t('global.loadError') + ': ' + loadError)
                  : h('div', { className: 'dmo-empty' }, loading ? t('global.loading') : t('global.loading')),
              ),
            ),
          );
          return h('div', { className: 'dmo-root' }, ...rootChildren);
        }

        const cfg = data.config;
        const catalog = data.catalog ?? { providers: [] };
        const trace = data.traceSummary;

        const header = h(
          'div',
          { className: 'dmo-header', key: 'header' },
          h(
            'div',
            null,
            h('h1', { className: 'dmo-title' }, t('global.title')),
            h('p', { className: 'dmo-subtitle' }, t('global.subtitle')),
          ),
          h(
            'div',
            { className: 'dmo-actions' },
            h(
              'span',
              {
                className:
                  'dmo-badge ' +
                  (!data.configured
                    ? 'dmo-badge-warn'
                    : data.hasOverrides
                      ? 'dmo-badge-brand'
                      : 'dmo-badge-idle'),
              },
              !data.configured
                ? t('global.badge.standby')
                : data.hasOverrides
                  ? t('global.badge.overrides')
                  : t('global.badge.yaml'),
            ),
            data.hasOverrides
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn',
                    disabled: busy,
                    onClick: () => void runAction({ type: 'reset_roles' }, t('notice.resetDone')),
                  },
                  t('global.reset'),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dmo-btn',
                disabled: busy,
                onClick: () => setReloadTick((n: number) => n + 1),
              },
              t('global.refresh'),
            ),
          ),
        );

        const noticeBanner = notice
          ? h(
              'div',
              {
                key: 'notice',
                className:
                  'dmo-banner dmo-banner-sticky ' +
                  (notice.kind === 'error' ? 'dmo-banner-error' : 'dmo-banner-ok'),
              },
              h('span', null, notice.text),
              h(
                'button',
                { type: 'button', className: 'dmo-btn dmo-btn-sm', onClick: () => setNotice(null) },
                t('global.dismiss'),
              ),
            )
          : null;

        const content: any[] = [header];
        if (loadError) {
          content.push(
            h(
              'div',
              { key: 'load-error', className: 'dmo-banner dmo-banner-error' },
              h('span', null, t('global.loadError') + ': ' + loadError),
              h(
                'button',
                { type: 'button', className: 'dmo-btn dmo-btn-sm', onClick: () => setLoadError(null) },
                t('global.dismiss'),
              ),
            ),
          );
        }
        if (noticeBanner) content.push(noticeBanner);

        if (!data.configured || !cfg) {
          const onInitialize = () => {
            const planner = draftToRole(standbyPlanner);
            const executor = draftToRole(standbyExec);
            const tierName = standbyTierName.trim() || 'default';
            if (!planner.provider || !planner.model || !executor.provider || !executor.model) {
              setNotice({ kind: 'error', text: t('standby.required') });
              return;
            }
            void runAction(
              {
                type: 'update_roles',
                patch: {
                  planner,
                  executors: { [tierName]: executor },
                  defaultExecutor: tierName,
                },
              },
              t('notice.initialized'),
            );
          };

          content.push(
            h(
              'div',
              { className: 'dmo-card', key: 'standby-card' },
              h('div', { className: 'dmo-card-head' }, h('h2', { className: 'dmo-card-title' }, t('standby.title'))),
              h('p', { className: 'dmo-card-desc' }, t('standby.desc')),
              h(RoleFields, {
                key: 'standby-planner',
                catalog,
                value: standbyPlanner,
                onChange: setStandbyPlanner,
                t,
                idPrefix: 'standby-planner',
                label: t('planner.title'),
              }),
              h(
                'div',
                { className: 'dmo-field', key: 'standby-tier' },
                h('label', { className: 'dmo-field-label', htmlFor: 'dmo-standby-tier' }, t('standby.tierName')),
                h('input', {
                  id: 'dmo-standby-tier',
                  className: 'dmo-input',
                  type: 'text',
                  value: standbyTierName,
                  onChange: (e: any) => setStandbyTierName(e?.target?.value ?? ''),
                }),
              ),
              h(RoleFields, {
                key: 'standby-exec',
                catalog,
                value: standbyExec,
                onChange: setStandbyExec,
                t,
                idPrefix: 'standby-exec',
                label: t('executors.title'),
              }),
              h(
                'div',
                { className: 'dmo-actions', key: 'standby-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn dmo-btn-primary',
                    disabled: busy,
                    onClick: onInitialize,
                  },
                  t('standby.init'),
                ),
              ),
            ),
          );
        } else {
          const onSavePlanner = () => {
            const role = draftToRole(plannerDraft);
            if (!role.provider || !role.model) {
              setNotice({ kind: 'error', text: t('standby.required') });
              return;
            }
            void runAction({ type: 'update_roles', patch: { planner: role } }, t('notice.plannerSaved'));
          };

          content.push(
            h(
              'div',
              { className: 'dmo-card', key: 'planner-card' },
              h('div', { className: 'dmo-card-head' }, h('h2', { className: 'dmo-card-title' }, t('planner.title'))),
              h('p', { className: 'dmo-card-desc' }, t('planner.desc')),
              h(RoleFields, {
                key: 'planner-fields',
                catalog,
                value: plannerDraft,
                onChange: setPlannerDraft,
                t,
                idPrefix: 'planner',
              }),
              h(
                'div',
                { className: 'dmo-actions', key: 'planner-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn dmo-btn-primary',
                    disabled: busy,
                    onClick: onSavePlanner,
                  },
                  t('planner.save'),
                ),
              ),
            ),
          );

          const executorNames = Object.keys(cfg.executors ?? {});
          const canDelete = executorNames.length > 1;

          const onSaveExecutor = (name: string, draft: RoleDraft) => {
            const role = draftToRole(draft);
            if (!role.provider || !role.model) {
              setNotice({ kind: 'error', text: t('standby.required') });
              return;
            }
            void runAction(
              { type: 'update_roles', patch: { executors: { [name]: role } } },
              t('notice.executorSaved'),
            ).then((ok) => {
              if (ok) setEditingExec(null);
            });
          };

          const onAddExecutor = () => {
            const trimmed = addName.trim();
            if (!trimmed) {
              setNotice({ kind: 'error', text: t('executors.nameRequired') });
              return;
            }
            if (Object.prototype.hasOwnProperty.call(cfg.executors ?? {}, trimmed)) {
              setNotice({ kind: 'error', text: t('executors.nameExists') });
              return;
            }
            const role = draftToRole(addDraft);
            if (!role.provider || !role.model) {
              setNotice({ kind: 'error', text: t('standby.required') });
              return;
            }
            void runAction(
              { type: 'update_roles', patch: { executors: { [trimmed]: role } } },
              t('notice.executorAdded'),
            ).then((ok) => {
              if (ok) {
                setAddOpen(false);
                setAddName('');
                setAddDraft(emptyRoleDraft());
              }
            });
          };

          const executorRows = executorNames.map((name: string) => {
            const role = cfg.executors[name];
            const isDefault = name === cfg.defaultExecutor;
            const isEditing = editingExec === name;
            const draft = execDrafts[name] ?? roleToDraft(role, catalog);
            return h(
              'div',
              { key: 'exec-' + name, className: 'dmo-exec-card' },
              h(
                'div',
                { className: 'dmo-exec-head' },
                h(
                  'div',
                  { className: 'dmo-row dmo-row-wrap' },
                  h('strong', { className: 'dmo-exec-name' }, name),
                  isDefault
                    ? h('span', { className: 'dmo-badge dmo-badge-brand' }, t('executors.default'))
                    : null,
                  h('span', { className: 'dmo-mono' }, formatRoleText(role)),
                ),
                h(
                  'div',
                  { className: 'dmo-actions' },
                  !isDefault
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'dmo-btn dmo-btn-sm',
                          disabled: busy,
                          onClick: () =>
                            void runAction(
                              { type: 'update_roles', patch: { defaultExecutor: name } },
                              t('notice.defaultSet'),
                            ),
                        },
                        t('executors.setDefault'),
                      )
                    : null,
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dmo-btn dmo-btn-sm',
                      disabled: busy,
                      onClick: () => {
                        if (isEditing) {
                          setEditingExec(null);
                        } else {
                          setExecDrafts((prev: Record<string, RoleDraft>) => ({
                            ...prev,
                            [name]: roleToDraft(role, catalog),
                          }));
                          setEditingExec(name);
                        }
                      },
                    },
                    isEditing ? t('executors.cancel') : t('executors.edit'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dmo-btn dmo-btn-sm dmo-btn-danger',
                      disabled: busy || !canDelete,
                      title: !canDelete ? t('executors.deleteLastHint') : undefined,
                      onClick: () =>
                        void runAction(
                          { type: 'update_roles', patch: { executors: { [name]: null } } },
                          t('notice.executorDeleted'),
                        ),
                    },
                    t('executors.delete'),
                  ),
                ),
              ),
              role?.description ? h('p', { className: 'dmo-card-desc' }, role.description) : null,
              isEditing
                ? h(
                    'div',
                    { className: 'dmo-exec-editor' },
                    h(RoleFields, {
                      key: 'exec-fields-' + name,
                      catalog,
                      value: draft,
                      onChange: (next: RoleDraft) =>
                        setExecDrafts((prev: Record<string, RoleDraft>) => ({ ...prev, [name]: next })),
                      t,
                      idPrefix: 'exec-' + name,
                    }),
                    h(
                      'div',
                      { className: 'dmo-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dmo-btn dmo-btn-primary',
                          disabled: busy,
                          onClick: () => onSaveExecutor(name, draft),
                        },
                        t('executors.save'),
                      ),
                    ),
                  )
                : null,
            );
          });

          const executorsCard = h(
            'div',
            { className: 'dmo-card', key: 'executors-card' },
            h(
              'div',
              { className: 'dmo-card-head' },
              h('h2', { className: 'dmo-card-title' }, t('executors.title')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dmo-btn',
                  disabled: busy,
                  onClick: () => setAddOpen(!addOpen),
                },
                t('executors.add'),
              ),
            ),
            h('p', { className: 'dmo-card-desc' }, t('executors.desc')),
            ...executorRows,
            addOpen
              ? h(
                  'div',
                  { className: 'dmo-exec-card', key: 'add-executor-card' },
                  h('h3', { className: 'dmo-card-title' }, t('executors.addTitle')),
                  h(
                    'div',
                    { className: 'dmo-field' },
                    h(
                      'label',
                      { className: 'dmo-field-label', htmlFor: 'dmo-add-exec-name' },
                      t('standby.tierName'),
                    ),
                    h('input', {
                      id: 'dmo-add-exec-name',
                      className: 'dmo-input',
                      type: 'text',
                      placeholder: 'fast',
                      value: addName,
                      onChange: (e: any) => setAddName(e?.target?.value ?? ''),
                    }),
                  ),
                  h(RoleFields, {
                    key: 'add-exec-fields',
                    catalog,
                    value: addDraft,
                    onChange: setAddDraft,
                    t,
                    idPrefix: 'add-exec',
                  }),
                  h(
                    'div',
                    { className: 'dmo-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dmo-btn dmo-btn-primary',
                        disabled: busy,
                        onClick: onAddExecutor,
                      },
                      t('executors.addSubmit'),
                    ),
                  ),
                )
              : null,
          );
          content.push(executorsCard);

          const reviewerActive = reviewerToggle !== null ? reviewerToggle : Boolean(cfg.reviewer);
          const reviewerIsDraft = reviewerToggle === true && !cfg.reviewer;
          const onToggleReviewer = () => {
            const currentlyActive = reviewerToggle !== null ? reviewerToggle : Boolean(cfg.reviewer);
            if (currentlyActive) {
              setReviewerToggle(false);
              if (cfg.reviewer) {
                void runAction({ type: 'update_roles', patch: { reviewer: null } }, t('notice.reviewerDisabled'));
              }
            } else {
              if (!reviewerDraft.provider && !reviewerDraft.model) {
                setReviewerDraft(roleToDraft(cfg.planner, catalog));
              }
              setReviewerToggle(true);
            }
          };
          const onCancelReviewerDraft = () => {
            setReviewerToggle(null);
            setReviewerDraft(cfg.reviewer ? roleToDraft(cfg.reviewer, catalog) : roleToDraft(cfg.planner, catalog));
          };
          const onSaveReviewer = () => {
            const role = draftToRole(reviewerDraft);
            if (!role.provider || !role.model) {
              setNotice({ kind: 'error', text: t('standby.required') });
              return;
            }
            void runAction({ type: 'update_roles', patch: { reviewer: role } }, t('notice.reviewerSaved'));
          };

          content.push(
            h(
              'div',
              { className: 'dmo-card', key: 'reviewer-card' },
              h(
                'div',
                { className: 'dmo-card-head' },
                h('h2', { className: 'dmo-card-title' }, t('reviewer.title')),
                h(
                  'div',
                  { className: 'dmo-row' },
                  reviewerIsDraft
                    ? h('span', { className: 'dmo-badge dmo-badge-warn' }, t('reviewer.draft'))
                    : h('span', { className: 'dmo-muted' }, reviewerActive ? t('reviewer.enabled') : t('reviewer.disabled')),
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'switch',
                      'aria-checked': reviewerActive,
                      'aria-label': t('reviewer.toggle'),
                      className: 'dmo-switch' + (reviewerActive ? ' dmo-switch-on' : ''),
                      disabled: busy,
                      onClick: onToggleReviewer,
                    },
                    h('span', { className: 'dmo-switch-knob' }),
                  ),
                ),
              ),
              h('p', { className: 'dmo-card-desc' }, t('reviewer.desc')),
              reviewerActive
                ? h(
                    'div',
                    { className: 'dmo-exec-editor' },
                    h(RoleFields, {
                      key: 'reviewer-fields',
                      catalog,
                      value: reviewerDraft,
                      onChange: setReviewerDraft,
                      t,
                      idPrefix: 'reviewer',
                    }),
                    h(
                      'div',
                      { className: 'dmo-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dmo-btn dmo-btn-primary',
                          disabled: busy,
                          onClick: onSaveReviewer,
                        },
                        t('reviewer.save'),
                      ),
                      reviewerIsDraft
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'dmo-btn',
                              disabled: busy,
                              onClick: onCancelReviewerDraft,
                            },
                            t('reviewer.cancel'),
                          )
                        : null,
                    ),
                  )
                : null,
            ),
          );

          const onSaveGates = () => {
            const rcRaw = String(gatesDraft.reviewCadence ?? '').trim();
            const mrRaw = String(gatesDraft.maxReviewSteps ?? '').trim();
            const fhRaw = String(gatesDraft.failureHandbackThreshold ?? '').trim();
            const reviewCadence = Number(rcRaw);
            const maxReviewSteps = Number(mrRaw);
            const failureHandbackThreshold = Number(fhRaw);
            const maxCadence = typeof cfg.maxAllowedReviewCadence === 'number' ? cfg.maxAllowedReviewCadence : 50;
            const valid =
              rcRaw !== '' &&
              mrRaw !== '' &&
              fhRaw !== '' &&
              Number.isInteger(reviewCadence) &&
              reviewCadence >= 0 &&
              reviewCadence <= maxCadence &&
              Number.isInteger(maxReviewSteps) &&
              maxReviewSteps >= 0 &&
              Number.isInteger(failureHandbackThreshold) &&
              failureHandbackThreshold >= 0;
            if (!valid) {
              setNotice({ kind: 'error', text: t('gates.invalid') });
              return;
            }
            void runAction(
              {
                type: 'update_roles',
                patch: { reviewCadence, maxReviewSteps, failureHandbackThreshold },
              },
              t('notice.gatesSaved'),
            );
          };

          content.push(
            h(
              'div',
              { className: 'dmo-card', key: 'gates-card' },
              h('div', { className: 'dmo-card-head' }, h('h2', { className: 'dmo-card-title' }, t('gates.title'))),
              h('p', { className: 'dmo-card-desc' }, t('gates.desc')),
              h(
                'div',
                { className: 'dmo-grid-3' },
                h(
                  'div',
                  { className: 'dmo-field' },
                  h(
                    'label',
                    { className: 'dmo-field-label', htmlFor: 'dmo-gate-cadence' },
                    t('gates.reviewCadence', { max: String(cfg.maxAllowedReviewCadence ?? 50) }),
                  ),
                  h('input', {
                    id: 'dmo-gate-cadence',
                    className: 'dmo-input',
                    type: 'number',
                    min: 0,
                    max: cfg.maxAllowedReviewCadence,
                    value: gatesDraft.reviewCadence,
                    onChange: (e: any) =>
                      setGatesDraft((prev: any) => ({ ...prev, reviewCadence: e?.target?.value ?? '' })),
                  }),
                  h('span', { className: 'dmo-muted' }, t('gates.reviewCadenceHint')),
                ),
                h(
                  'div',
                  { className: 'dmo-field' },
                  h(
                    'label',
                    { className: 'dmo-field-label', htmlFor: 'dmo-gate-review-steps' },
                    t('gates.maxReviewSteps'),
                  ),
                  h('input', {
                    id: 'dmo-gate-review-steps',
                    className: 'dmo-input',
                    type: 'number',
                    min: 0,
                    value: gatesDraft.maxReviewSteps,
                    onChange: (e: any) =>
                      setGatesDraft((prev: any) => ({ ...prev, maxReviewSteps: e?.target?.value ?? '' })),
                  }),
                ),
                h(
                  'div',
                  { className: 'dmo-field' },
                  h('label', { className: 'dmo-field-label', htmlFor: 'dmo-gate-failures' }, t('gates.failureThreshold')),
                  h('input', {
                    id: 'dmo-gate-failures',
                    className: 'dmo-input',
                    type: 'number',
                    min: 0,
                    value: gatesDraft.failureHandbackThreshold,
                    onChange: (e: any) =>
                      setGatesDraft((prev: any) => ({ ...prev, failureHandbackThreshold: e?.target?.value ?? '' })),
                  }),
                ),
              ),
              h(
                'div',
                { className: 'dmo-row dmo-row-wrap' },
                h(
                  'span',
                  { className: 'dmo-badge ' + (cfg.blockWriteInLead ? 'dmo-badge-success' : 'dmo-badge-idle') },
                  t('gates.blockWrite') + ': ' + (cfg.blockWriteInLead ? t('gates.on') : t('gates.off')),
                ),
                h(
                  'span',
                  { className: 'dmo-badge ' + (cfg.reviewOnUserMessage ? 'dmo-badge-success' : 'dmo-badge-idle') },
                  t('gates.reviewOnUserMessage') + ': ' + (cfg.reviewOnUserMessage ? t('gates.on') : t('gates.off')),
                ),
              ),
              h(
                'div',
                { className: 'dmo-actions' },
                h(
                  'button',
                  { type: 'button', className: 'dmo-btn dmo-btn-primary', disabled: busy, onClick: onSaveGates },
                  t('gates.save'),
                ),
              ),
            ),
          );
        }

        const traceCard = renderTraceCard(trace, t);
        if (traceCard) content.push(traceCard);

        rootChildren.push(
          h(
            'div',
            { key: 'dmo-container', className: 'dmo-container' },
            h('div', { className: 'dmo-inner' }, ...content),
          ),
        );
        return h('div', { className: 'dmo-root' }, ...rootChildren);
      }

      function SessionTab(props: any): any {
        const { t } = useLocale(ctx);
        const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : '';
        const sessionStamp = typeof props?.useSession === 'function'
          ? props.useSession((s: any) =>
              s
                ? `${s.openState ?? ''}:${Boolean(s.running)}:${s.pendingSubmissions?.length ?? 0}:${s.seq ?? ''}`
                : '',
            )
          : '';
        const trajStamp = typeof props?.useTrajectory === 'function'
          ? props.useTrajectory((tr: any) =>
              tr
                ? `${tr.eventNodes?.length ?? 0}:${tr.eventNodes?.at?.(-1)?.seq ?? -1}:${tr.requests?.length ?? 0}:${tr.runningCalls?.length ?? 0}`
                : '',
            )
          : '';
        const [eventRev, setEventRev] = useState<number>(0);

        const [sessionData, setSessionData] = useState<any>(null);
        const [globalData, setGlobalData] = useState<any>(null);
        const [loading, setLoading] = useState<boolean>(true);
        const [loadError, setLoadError] = useState<string | null>(null);
        const [notFound, setNotFound] = useState<boolean>(false);
        const [actionError, setActionError] = useState<string | null>(null);
        const [busy, setBusy] = useState<boolean>(false);
        const [filter, setFilter] = useState<'all' | 'handoffs' | 'steps'>('all');
        const [expandedHandoffs, setExpandedHandoffs] = useState<Record<number, boolean>>({});
        const [selectedExecutor, setSelectedExecutor] = useState<string>('');
        const [refreshTick, setRefreshTick] = useState<number>(0);

        const lastSessionIdRef = useRef<string | null>(null);
        const lastWatermarkRef = useRef<{ sessionId: string; watermark: string } | null>(null);
        const abortRef = useRef<any>(null);

        function abortCurrent(): void {
          if (abortRef.current && typeof abortRef.current.abort === 'function') {
            try {
              abortRef.current.abort();
            } catch {
              // ignore abort errors
            }
          }
          abortRef.current = null;
        }

        useEffect(() => {
          return () => {
            abortCurrent();
          };
        }, []);

        const fetchSession = useCallback(
          (signal?: any) => {
            if (!sessionId) return Promise.resolve();
            return postApi('api/model-orchestrator/session', { sessionId }, signal)
              .then((res) => {
                if (signal?.aborted) return;
                if (res.status === 404 && res.error?.code === 'session_not_found') {
                  setNotFound(true);
                  setSessionData(null);
                  setLoadError(null);
                  setLoading(false);
                  return;
                }
                if (!res.ok) {
                  setNotFound(false);
                  setLoadError(res.error?.message ?? t('session.loadError'));
                  setLoading(false);
                  return;
                }
                setNotFound(false);
                setSessionData(res.value);
                setLoadError(null);
                setLoading(false);
              })
              .catch((err: any) => {
                if (err?.name === 'AbortError' || signal?.aborted) return;
                setLoadError(err?.message ?? t('session.loadError'));
                setLoading(false);
              });
          },
          [sessionId],
        );

        useEffect(() => {
          const sessionChanged = lastSessionIdRef.current !== sessionId;
          lastSessionIdRef.current = sessionId;
          if (sessionChanged) {
            setSessionData(null);
            setActionError(null);
            setExpandedHandoffs({});
            setSelectedExecutor('');
          }
          if (!sessionId) {
            abortCurrent();
            setLoading(false);
            return;
          }
          setLoading(true);
          setLoadError(null);
          setNotFound(false);
          abortCurrent();
          const AC = g.AbortController;
          const controller = typeof AC === 'function' ? new AC() : null;
          abortRef.current = controller;
          const signal = controller ? controller.signal : undefined;

          postApi('api/model-orchestrator/global', {}, signal)
            .then((res) => {
              if (signal?.aborted) return;
              if (res.ok) setGlobalData(res.value);
            })
            .catch(() => {});

          void fetchSession(signal);

          return () => {
            if (controller && typeof controller.abort === 'function') {
              try {
                controller.abort();
              } catch {
                // ignore abort errors
              }
            }
          };
        }, [sessionId, refreshTick]);

        useEffect(() => {
          if (!sessionId) return;
          const sessionsSvc = ctx?.sessions ?? (typeof ctx?.get === 'function' ? ctx.get('sessions') : undefined);
          const eventSource = sessionsSvc?.binding?.(sessionId)?.eventSource;
          if (!eventSource || typeof eventSource.subscribe !== 'function') return;
          let lastRev = eventSource.getSnapshot?.()?.revision;
          let off: any = null;
          try {
            off = eventSource.subscribe(() => {
              const nextRev = eventSource.getSnapshot?.()?.revision;
              if (nextRev !== lastRev) {
                lastRev = nextRev;
                setEventRev((n: number) => n + 1);
              }
            });
          } catch {
            off = null;
          }
          return () => {
            if (typeof off === 'function') {
              try {
                off();
              } catch {
                // ignore unsubscribe errors
              }
            }
          };
        }, [sessionId]);

        const liveWatermark = `${sessionStamp}|${trajStamp}|${eventRev}`;

        useEffect(() => {
          const prev = lastWatermarkRef.current;
          lastWatermarkRef.current = { sessionId, watermark: liveWatermark };
          if (!sessionId || !prev || prev.sessionId !== sessionId || prev.watermark === liveWatermark) return;
          const timer = setTimeout(() => {
            abortCurrent();
            const AC = g.AbortController;
            const controller = typeof AC === 'function' ? new AC() : null;
            abortRef.current = controller;
            void fetchSession(controller ? controller.signal : undefined);
          }, 120);
          return () => {
            clearTimeout(timer);
          };
        }, [liveWatermark, sessionId]);

        const rootChildren: any[] = [h('style', { key: 'dmo-style' }, CSS_TEXT)];
        const shell = (inner: any) =>
          h(
            'div',
            { key: 'dmo-container', className: 'dmo-container' },
            h('div', { className: 'dmo-inner' }, inner),
          );

        const currentState = sessionData?.currentState ?? null;
        const isLive = sessionData?.isLive === true;
        const globalConfig = globalData?.config ?? null;

        const runSwitch = async (targetPhase: 'plan' | 'execute') => {
          if (!sessionId || !isLive || busy) return;
          setBusy(true);
          setActionError(null);
          const body: any = { type: 'switch_phase', sessionId, targetPhase };
          if (targetPhase === 'execute') {
            const chosen = selectedExecutor || currentState?.activeExecutor || globalConfig?.defaultExecutor || '';
            if (chosen) body.executor = chosen;
          }
          try {
            const res = await postApi('api/model-orchestrator/action', body);
            if (!res.ok) {
              setActionError(res.error?.message ?? t('session.action.error'));
            } else {
              setRefreshTick((n: number) => n + 1);
            }
          } catch (err: any) {
            setActionError(err?.message ?? t('session.action.error'));
          } finally {
            setBusy(false);
          }
        };

        if (!sessionId) {
          rootChildren.push(shell(h('div', { className: 'dmo-empty' }, t('session.noSession'))));
          return h('div', { className: 'dmo-root dmo-session-root', style: { isolation: 'isolate' } }, ...rootChildren);
        }

        if (!sessionData && loading && !notFound && !loadError) {
          rootChildren.push(shell(h('div', { className: 'dmo-empty' }, t('session.loading'))));
          return h('div', { className: 'dmo-root dmo-session-root', style: { isolation: 'isolate' } }, ...rootChildren);
        }

        if (!sessionData && loadError && !notFound) {
          rootChildren.push(
            shell(
              h(
                'div',
                { className: 'dmo-banner dmo-banner-error' },
                t('session.loadError') + ': ' + loadError,
              ),
            ),
          );
          return h('div', { className: 'dmo-root dmo-session-root', style: { isolation: 'isolate' } }, ...rootChildren);
        }

        if (notFound || (!sessionData && !loading)) {
          const plannerText = globalConfig ? formatRoleText(globalConfig.planner) : t('common.na');
          const newCard = h(
            'div',
            { className: 'dmo-card', key: 'new-session-card' },
            h(
              'div',
              { className: 'dmo-card-head' },
              h('h2', { className: 'dmo-card-title' }, t('session.newTitle')),
              h('span', { className: 'dmo-badge dmo-badge-brand' }, t('session.phase.lead')),
            ),
            h('p', { className: 'dmo-card-desc' }, t('session.newDesc', { model: plannerText })),
          );
          rootChildren.push(shell(newCard));
          return h('div', { className: 'dmo-root dmo-session-root', style: { isolation: 'isolate' } }, ...rootChildren);
        }

        const cards: any[] = [];
        if (loadError) {
          cards.push(
            h(
              'div',
              { className: 'dmo-banner dmo-banner-error', key: 'refresh-error' },
              t('session.loadError') + ': ' + loadError,
            ),
          );
        }

        if (sessionData.configured === false || !currentState) {
          cards.push(
            h(
              'div',
              { className: 'dmo-card', key: 'standby-notice' },
              h('div', { className: 'dmo-card-head' }, h('h2', { className: 'dmo-card-title' }, t('global.title'))),
              h('div', { className: 'dmo-banner dmo-banner-info' }, t('session.standby')),
            ),
          );
        } else {
          const phase: 'plan' | 'execute' | 'review' =
            currentState.phase === 'execute' || currentState.phase === 'review' ? currentState.phase : 'plan';
          const activeExecutor = currentState.activeExecutor ?? null;
          const phasePillText =
            phase === 'execute'
              ? 'EXECUTE:' + String(activeExecutor || globalConfig?.defaultExecutor || '')
              : phase === 'review'
                ? t('session.phase.review')
                : t('session.phase.lead');
          const phasePillClass = phaseBadgeClass(phase);

          let budgetText = '';
          let budgetRatio: number | null = null;
          let budgetClass = 'dmo-progress-fill';
          if (phase === 'execute') {
            const cadence = typeof currentState.reviewCadence === 'number' ? currentState.reviewCadence : 0;
            if (cadence > 0) {
              const used = typeof currentState.execInvocations === 'number' ? currentState.execInvocations : 0;
              budgetRatio = Math.min(1, Math.max(0, used / cadence));
              budgetText = used + ' / ' + cadence;
              budgetClass += ' dmo-progress-fill-success';
            } else {
              budgetText = t('session.budget.executeUnlimited');
            }
          } else if (phase === 'review') {
            const maxReviewSteps = typeof globalConfig?.maxReviewSteps === 'number' ? globalConfig.maxReviewSteps : 0;
            if (maxReviewSteps > 0) {
              const used = typeof currentState.reviewInvocations === 'number' ? currentState.reviewInvocations : 0;
              budgetRatio = Math.min(1, Math.max(0, used / maxReviewSteps));
              budgetText = used + ' / ' + maxReviewSteps;
              budgetClass += ' dmo-progress-fill-warn';
            } else {
              budgetText = t('session.budget.reviewUnlimited');
            }
          } else {
            budgetText = t('session.budget.lead');
          }
          if (currentState.reviewDue === true && phase !== 'plan') {
            budgetClass = 'dmo-progress-fill dmo-progress-fill-error';
          }

          const failures = typeof currentState.consecutiveFailures === 'number' ? currentState.consecutiveFailures : 0;
          const failureThreshold =
            typeof globalConfig?.failureHandbackThreshold === 'number' ? globalConfig.failureHandbackThreshold : 0;

          const executorNames = Object.keys(globalConfig?.executors ?? {});
          if (executorNames.length === 0) {
            executorNames.push(activeExecutor || globalConfig?.defaultExecutor || 'default');
          } else if (activeExecutor && !executorNames.includes(activeExecutor)) {
            executorNames.push(activeExecutor);
          }
          const currentExecutorValue =
            selectedExecutor || activeExecutor || globalConfig?.defaultExecutor || executorNames[0] || '';

          const stateCardChildren: any[] = [
            h(
              'div',
              { className: 'dmo-card-head', key: 'state-head' },
              h(
                'div',
                { className: 'dmo-row dmo-row-wrap' },
                h('span', { className: 'dmo-badge ' + phasePillClass }, phasePillText),
                h(
                  'span',
                  { className: 'dmo-badge ' + (isLive ? 'dmo-badge-success' : 'dmo-badge-idle') },
                  isLive ? t('session.live') : t('session.offline'),
                ),
                h('span', { className: 'dmo-muted' }, t('session.activeModel')),
                h('span', { className: 'dmo-mono' }, String(currentState.activeModel ?? '—')),
              ),
            ),
            h(
              'div',
              { className: 'dmo-grid-2', key: 'state-budget' },
              h(
                'div',
                { className: 'dmo-field' },
                h(
                  'div',
                  { className: 'dmo-row dmo-row-wrap' },
                  h('span', { className: 'dmo-field-label' }, t('session.stepBudget')),
                  h('span', { className: 'dmo-muted' }, budgetText),
                ),
                budgetRatio !== null
                  ? h(
                      'div',
                      { className: 'dmo-progress-track' },
                      h('div', {
                        className: budgetClass,
                        style: { width: Math.round(budgetRatio * 100) + '%' },
                      }),
                    )
                  : null,
              ),
              h(
                'div',
                { className: 'dmo-field' },
                h('span', { className: 'dmo-field-label' }, t('session.failures')),
                h(
                  'div',
                  { className: 'dmo-row dmo-row-wrap' },
                  h(
                    'span',
                    { className: 'dmo-badge ' + (failures > 0 ? 'dmo-badge-warn' : 'dmo-badge-idle') },
                    String(failures) + ' / ' + (failureThreshold > 0 ? String(failureThreshold) : '—'),
                  ),
                ),
              ),
            ),
          ];

          if (currentState.reviewDue === true) {
            stateCardChildren.push(
              h(
                'div',
                { className: 'dmo-banner dmo-banner-warn dmo-review-due', key: 'review-due-banner' },
                h(
                  'div',
                  null,
                  h('strong', null, t('session.reviewDue.title')),
                  h(
                    'div',
                    null,
                    t('session.reviewDue.desc', { reason: currentState.reviewDueReason ?? 'review_due' }),
                  ),
                ),
              ),
            );
          }

          if (actionError) {
            stateCardChildren.push(
              h(
                'div',
                { className: 'dmo-banner dmo-banner-error', key: 'action-error' },
                t('session.action.error') + ': ' + actionError,
              ),
            );
          }

          stateCardChildren.push(
            h(
              'div',
              { className: 'dmo-manual-switch', key: 'manual-switch' },
              h('h3', { className: 'dmo-card-title' }, t('session.manual.title')),
              h(
                'div',
                { className: 'dmo-row dmo-row-wrap' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn',
                    disabled: !isLive || busy,
                    onClick: () => void runSwitch('plan'),
                  },
                  t('session.manual.lead'),
                ),
                h('label', { className: 'dmo-field-label', htmlFor: 'dmo-executor-select' }, t('session.manual.executor')),
                h(
                  'select',
                  {
                    id: 'dmo-executor-select',
                    className: 'dmo-select dmo-select-inline',
                    disabled: !isLive || busy,
                    value: currentExecutorValue,
                    onChange: (e: any) => setSelectedExecutor(e?.target?.value ?? ''),
                  },
                  ...executorNames.map((name: string) => h('option', { key: name, value: name }, name)),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn dmo-btn-primary',
                    disabled: !isLive || busy,
                    onClick: () => void runSwitch('execute'),
                  },
                  t('session.manual.execute'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn',
                    disabled: busy,
                    onClick: () => setRefreshTick((n: number) => n + 1),
                  },
                  t('session.manual.refresh'),
                ),
              ),
              !isLive ? h('div', { className: 'dmo-muted' }, t('session.manual.offlineHint')) : null,
            ),
          );

          cards.push(
            h('div', { className: 'dmo-card', key: 'state-card' }, ...stateCardChildren),
          );

          const phaseTotalsRaw = sessionData.phaseTotals;
          const phaseTotals = {
            plan: phaseTotalsRaw?.plan ?? emptyPhaseTotals(),
            execute: phaseTotalsRaw?.execute ?? emptyPhaseTotals(),
            review: phaseTotalsRaw?.review ?? emptyPhaseTotals(),
          };
          const phaseOrder: Array<'plan' | 'execute' | 'review'> = ['plan', 'execute', 'review'];
          let totalPhaseSteps = 0;
          for (const p of phaseOrder) {
            totalPhaseSteps += typeof phaseTotals[p].steps === 'number' ? phaseTotals[p].steps : 0;
          }
          const distBar = h(
            'div',
            { className: 'dmo-dist-bar', key: 'dist-bar' },
            ...phaseOrder.map((p: 'plan' | 'execute' | 'review') => {
              const steps = typeof phaseTotals[p].steps === 'number' ? phaseTotals[p].steps : 0;
              if (steps <= 0) return null;
              const width = totalPhaseSteps > 0 ? (steps / totalPhaseSteps) * 100 : 0;
              return h('div', {
                key: 'seg-' + p,
                className: 'dmo-dist-seg dmo-dist-' + p,
                style: { width: width + '%' },
                title: phaseLabel(p) + ': ' + steps,
              });
            }),
          );

          const breakdownRows = phaseOrder.map((p: 'plan' | 'execute' | 'review') => {
            const pt = phaseTotals[p];
            return h(
              'div',
              { key: 'breakdown-' + p, className: 'dmo-breakdown-row' },
              h('span', { className: 'dmo-badge ' + phaseBadgeClass(p) }, phaseLabel(p)),
              h('span', { className: 'dmo-muted' }, t('session.breakdown.steps') + ': ' + formatInt(pt.steps)),
              h('span', { className: 'dmo-muted' }, t('session.breakdown.duration') + ': ' + formatDuration(pt.durationMs)),
              h(
                'span',
                { className: 'dmo-muted dmo-mono' },
                formatInt(pt.uncachedInputTokens) + ' / ' + formatInt(pt.cacheReadTokens) + ' / ' + formatInt(pt.outputTokens),
              ),
            );
          });

          cards.push(
            h(
              'div',
              { className: 'dmo-card', key: 'metrics-card' },
              h('div', { className: 'dmo-card-head' }, h('h2', { className: 'dmo-card-title' }, t('session.metrics.title'))),
              h(
                'div',
                { className: 'dmo-grid-kpi' },
                kpiCard(t('session.metrics.steps'), formatInt(sessionData.totalSteps), 'kpi-total-steps'),
                kpiCard(t('session.metrics.switches'), formatInt(currentState.switchCount), 'kpi-switches'),
                kpiCard(t('session.metrics.time'), formatDuration(sessionData.totalDurationMs), 'kpi-time'),
                kpiCard(t('session.metrics.cacheHit'), formatPct(sessionData.overallCacheHitRatio), 'kpi-cache'),
                kpiCard(
                  t('session.metrics.tokens'),
                  formatInt(sessionData.totalUncachedInputTokens) +
                    ' / ' +
                    formatInt(sessionData.totalCacheReadTokens) +
                    ' / ' +
                    formatInt(sessionData.totalOutputTokens),
                  'kpi-tokens',
                ),
              ),
              distBar,
              h('div', { className: 'dmo-timeline' }, ...breakdownRows),
            ),
          );

          const handoffs: any[] = Array.isArray(sessionData.handoffs) ? sessionData.handoffs : [];
          const steps: any[] = Array.isArray(sessionData.steps) ? sessionData.steps : [];
          const timelineItems: Array<{ kind: 'handoff' | 'step'; seq: number; order: number; data: any }> = [];
          handoffs.forEach((item: any, idx: number) => {
            timelineItems.push({
              kind: 'handoff',
              seq: typeof item?.seq === 'number' ? item.seq : Number.MAX_SAFE_INTEGER,
              order: idx * 2 + 1,
              data: item,
            });
          });
          steps.forEach((item: any, idx: number) => {
            timelineItems.push({
              kind: 'step',
              seq: typeof item?.seq === 'number' ? item.seq : Number.MAX_SAFE_INTEGER,
              order: idx * 2,
              data: item,
            });
          });
          timelineItems.sort((a, b) => a.seq - b.seq || a.order - b.order);
          const visibleItems = timelineItems.filter((item) => {
            if (filter === 'all') return true;
            if (filter === 'handoffs') return item.kind === 'handoff';
            return item.kind === 'step';
          });

          const timelineNodes = visibleItems.map((item) => {
            if (item.kind === 'handoff') {
              const hd = item.data;
              const hIndex = typeof hd?.index === 'number' ? hd.index : item.order;
              const expanded = Boolean(expandedHandoffs[hIndex]);
              const payloadKind =
                hd?.toPhase === 'execute' ? 'brief' : hd?.toPhase === 'review' ? 'scope' : 'report';
              const payloadLabel = t('session.handoff.' + payloadKind);
              const fromLabel = phaseLabel(hd?.fromPhase);
              const toLabel = phaseLabel(hd?.toPhase);
              const hasPayload = typeof hd?.summaryPayload === 'string' && hd.summaryPayload.length > 0;
              return h(
                'div',
                { key: 'handoff-' + hIndex, className: 'dmo-handoff-card' },
                h(
                  'div',
                  { className: 'dmo-row dmo-row-wrap' },
                  h('span', { className: 'dmo-mono' }, '#' + String(hd?.seq ?? '—')),
                  h('span', { className: 'dmo-muted' }, formatClock(hd?.time)),
                  h('span', { className: 'dmo-badge dmo-badge-brand' }, fromLabel + ' → ' + toLabel),
                  h(
                    'span',
                    { className: 'dmo-badge ' + (hd?.forced ? 'dmo-badge-warn' : 'dmo-badge-success') },
                    String(hd?.toolName ?? 'handoff'),
                  ),
                  hd?.forced ? h('span', { className: 'dmo-badge dmo-badge-warn' }, t('session.handoff.forced')) : null,
                  hd?.executor ? h('span', { className: 'dmo-mono' }, 'executor: ' + String(hd.executor)) : null,
                  h('span', { className: 'dmo-mono' }, String(hd?.targetModel ?? '')),
                ),
                hasPayload
                  ? h(
                      'div',
                      { className: 'dmo-row' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dmo-btn dmo-btn-sm',
                          'aria-expanded': expanded,
                          onClick: () =>
                            setExpandedHandoffs((prev: Record<number, boolean>) => {
                              const next: Record<number, boolean> = { ...prev };
                              next[hIndex] = !next[hIndex];
                              return next;
                            }),
                        },
                        expanded
                          ? t('session.handoff.collapse', { label: payloadLabel })
                          : t('session.handoff.expand', { label: payloadLabel }),
                      ),
                    )
                  : null,
                hasPayload && expanded
                  ? h('pre', { className: 'dmo-payload-pre' }, String(hd.summaryPayload))
                  : null,
              );
            }

            const st = item.data;
            const turn = typeof st?.turn === 'number' ? st.turn : null;
            const stepNum = typeof st?.step === 'number' ? st.step : null;
            const turnStep =
              turn !== null && stepNum !== null
                ? 'T' + turn + '.S' + stepNum
                : '#' + (typeof st?.index === 'number' ? st.index + 1 : item.order + 1);
            const deniedTools: string[] = Array.isArray(st?.gateDeniedTools) ? st.gateDeniedTools : [];
            const providerModel =
              (typeof st?.provider === 'string' ? st.provider : '') +
              '/' +
              (typeof st?.model === 'string' ? st.model : '');
            return h(
              'div',
              { key: 'step-' + item.order, className: 'dmo-step-row' },
              h('span', { className: 'dmo-mono' }, turnStep),
              h('span', { className: 'dmo-mono' }, '#' + String(st?.seq ?? '—')),
              h('span', { className: 'dmo-badge ' + phaseBadgeClass(st?.phase) }, phaseShortLabel(st?.phase)),
              h('span', { className: 'dmo-mono' }, providerModel),
              h('span', { className: 'dmo-muted' }, formatDuration(st?.durationMs)),
              h(
                'span',
                { className: 'dmo-muted dmo-mono' },
                formatInt(st?.uncachedInputTokens) + ' / ' + formatInt(st?.cacheReadTokens) + ' / ' + formatInt(st?.outputTokens),
              ),
              h(
                'span',
                { className: 'dmo-muted' },
                t('session.step.cache', { pct: formatPct(st?.cacheHitRatio) }),
              ),
              st?.handoffTool ? h('span', { className: 'dmo-badge dmo-badge-brand' }, String(st.handoffTool)) : null,
              deniedTools.length > 0
                ? h(
                    'span',
                    { className: 'dmo-badge dmo-badge-error' },
                    t('session.step.gateDenied', { tools: deniedTools.join(', ') }),
                  )
                : null,
            );
          });

          const timelineCard = h(
            'div',
            { className: 'dmo-card', key: 'timeline-card' },
            h(
              'div',
              { className: 'dmo-card-head' },
              h('h2', { className: 'dmo-card-title' }, t('session.timeline.title')),
              h(
                'div',
                { className: 'dmo-seg' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-seg-btn' + (filter === 'all' ? ' dmo-seg-btn-active' : ''),
                    'aria-pressed': filter === 'all',
                    onClick: () => setFilter('all'),
                  },
                  t('session.timeline.all', { count: handoffs.length + steps.length }),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-seg-btn' + (filter === 'handoffs' ? ' dmo-seg-btn-active' : ''),
                    'aria-pressed': filter === 'handoffs',
                    onClick: () => setFilter('handoffs'),
                  },
                  t('session.timeline.handoffs', { count: handoffs.length }),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-seg-btn' + (filter === 'steps' ? ' dmo-seg-btn-active' : ''),
                    'aria-pressed': filter === 'steps',
                    onClick: () => setFilter('steps'),
                  },
                  t('session.timeline.steps', { count: steps.length }),
                ),
              ),
            ),
            timelineNodes.length > 0
              ? h('div', { className: 'dmo-timeline' }, ...timelineNodes)
              : h('div', { className: 'dmo-empty' }, t('session.timeline.empty')),
          );
          cards.push(timelineCard);
        }

        rootChildren.push(shell(cards));
        return h('div', { className: 'dmo-root dmo-session-root', style: { isolation: 'isolate' } }, ...rootChildren);
      }

      const setup = (): (() => void) => {
        const disposers: Array<() => void> = [];

        const localeSvc = getLocaleSvc(ctx);
        if (typeof localeSvc?.register === 'function') {
          let registered = false;
          try {
            const d = localeSvc.register('dsh-model-orchestrator', {
              zh: ZH_DICT,
              en: EN_DICT,
            });
            registered = true;
            if (typeof d === 'function') disposers.push(d);
          } catch {
            registered = false;
          }
          if (!registered) {
            for (const [localeId, dict] of [
              ['en', EN_DICT],
              ['zh', ZH_DICT],
            ] as const) {
              try {
                const d = localeSvc.register('dsh-model-orchestrator', localeId, dict);
                if (typeof d === 'function') disposers.push(d);
              } catch {
                // ignore fallback registration errors
              }
            }
          }
        }

        const slots = ctx?.slots;
        if (slots && typeof slots.inject === 'function' && typeof slots.register === 'function') {
          const addSlot = (owner: string, options: any, component: any) => {
            try {
              const d = slots.inject(owner, () => slots.register(options, component));
              if (typeof d === 'function') disposers.push(d);
            } catch {
              // ignore slot registration errors
            }
          };
          addSlot(
            'sidebar.panellist',
            {
              name: 'sidebar.panellist',
              id: 'model-orchestrator',
              order: 25,
              label: () => translateFor(detectLocaleId(getLocaleSvc(ctx)), 'nav.sidebarTitle'),
            },
            SidebarIcon,
          );
          addSlot(
            'main',
            {
              name: 'main',
              key: 'model-orchestrator',
            },
            GlobalPanel,
          );
          addSlot(
            'conversation.view',
            {
              name: 'conversation.view',
              id: 'model-orchestrator',
              order: 25,
              label: () => translateFor(detectLocaleId(getLocaleSvc(ctx)), 'nav.sessionTab'),
            },
            SessionTab,
          );
        }

        return () => {
          for (const d of disposers.reverse()) {
            try {
              d();
            } catch {
              // ignore disposer errors
            }
          }
        };
      };

      if (typeof ctx?.effect === 'function') {
        ctx.effect(setup);
      } else {
        setup();
      }
    }

    return {
      inject: ['slots'],
      apply,
    };
  },
});
