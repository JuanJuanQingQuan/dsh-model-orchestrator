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
  'global.defaultSession': 'New sessions default',
  'global.defaultSessionHint': 'Whether new sessions start with orchestration enabled (existing sessions unchanged).',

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
  'executors.selectTier': 'Select a tier name',
  'executors.custom': 'Custom…',
  'executors.customName': 'Custom tier name',
  'executors.nameRequired': 'Select a tier name or enter a custom name.',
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
  'session.phase.off': 'OFF',
  'session.live': 'Live',
  'session.offline': 'History / Offline',
  'session.activeModel': 'Active model',
  'session.stepBudget': 'Step budget',
  'session.budget.lead': 'LEAD phase — ready for decisions and delegation.',
  'session.budget.executeUnlimited': 'Review cadence disabled (0).',
  'session.budget.reviewUnlimited': 'Review steps unlimited (0).',
  'session.budget.off': 'Paused — enable orchestration to track step budgets.',
  'session.failures': 'Consecutive failures',
  'session.reviewDue.title': 'Review checkpoint latched (reviewDue)',
  'session.reviewDue.desc': 'Reason: {reason}. All tools except return_to_lead are gated until a structured report is submitted.',
  'session.manual.title': 'Manual phase switch',
  'session.manual.lead': 'Switch to LEAD',
  'session.manual.execute': 'Switch to EXECUTE',
  'session.manual.executor': 'Executor',
  'session.manual.refresh': 'Refresh',
  'session.manual.offlineHint': 'Historical offline session — send a new message to activate live switching.',
  'session.enable': 'Enable orchestration',
  'session.disable': 'Disable orchestration',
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
  'session.timeline.desc': 'Newest events first — shows timestamp, event action, model, latency, cache hit rate, and token usage.',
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
  'session.step.event.plan': 'Plan step',
  'session.step.event.planTools': 'Plan · tool calls',
  'session.step.event.planText': 'Plan · output',
  'session.step.event.execute': 'Execute step',
  'session.step.event.executeTools': 'Execute · tool calls',
  'session.step.event.review': 'Review step',
  'session.step.event.reviewTools': 'Review · inspect',
  'session.step.event.handoff': 'Handoff: {tool}',
  'session.step.event.denied': 'Gate blocked',
  'session.step.reasoning': 'think {n}',
  'session.step.detail.output': 'Output / Plan',
  'session.step.detail.tools': 'Tool Calls ({count})',
  'session.step.detail.metrics': 'Step Metrics',
  'session.step.detail.noBody': 'No text output or tool arguments recorded for this step.',
  'session.step.copy': 'Copy',
  'session.step.copied': 'Copied',
  'session.step.copyStep': 'Copy step details',
  'session.handoff.action.delegate': 'Delegate execution',
  'session.handoff.action.return': 'Return to lead',
  'session.handoff.action.review': 'Request review',
  'session.state.summary.plan': 'Lead/Planner is thinking, planning, and deciding when to delegate.',
  'session.state.summary.execute': 'Executor ({exec}) is running scoped implementation and verification steps.',
  'session.state.summary.review': 'Reviewer is performing read-only contract, logic, and security checks.',
  'session.state.summary.off': 'Orchestration is off. This plugin leaves the current model and ordinary tools unchanged.',
  'session.state.lastHandoff': 'Last handoff: {time}',
  'session.state.lastReason': 'Reason: {reason}',
  'session.state.totalSteps': 'Total steps: {n}',
  'filter.searchPlaceholder': 'Search event, model, tool, session, text…',
  'filter.allEvents': 'All events',
  'filter.allPhases': 'All phases',
  'filter.clear': 'Clear',
  'filter.count': 'Showing {shown} / {total}',
  'filter.noMatch': 'No matching events.',
  'trace.view.sessions': 'By Session ({count})',
  'trace.view.events': 'Event Stream ({count})',
  'trace.session.eventsCount': '{n} events',
  'trace.session.copyId': 'Copy ID',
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
  'notice.defaultSessionEnabled': 'New sessions will start with orchestration enabled.',
  'notice.defaultSessionDisabled': 'New sessions will start with orchestration disabled.',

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
  'global.defaultSession': '新会话默认开启',
  'global.defaultSessionHint': '控制新会话默认是否开启编排（不影响已有会话）。',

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
  'executors.selectTier': '请选择档位名称',
  'executors.custom': '自定义…',
  'executors.customName': '自定义档位名称',
  'executors.nameRequired': '请选择档位名称或填写自定义名称。',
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
  'session.phase.off': '已关闭',
  'session.live': '实时在线',
  'session.offline': '历史 / 离线',
  'session.activeModel': '当前生效模型',
  'session.stepBudget': '步数预算',
  'session.budget.lead': 'LEAD 阶段 — 负责决策与任务委派。',
  'session.budget.executeUnlimited': '未启用周期审查（0）。',
  'session.budget.reviewUnlimited': '审查步数不限制（0）。',
  'session.budget.off': '已暂停 — 开启编排后恢复步数预算统计。',
  'session.failures': '连续失败计数',
  'session.reviewDue.title': '审查检查点已锁存（reviewDue）',
  'session.reviewDue.desc': '原因：{reason}。除 return_to_lead 外所有工具已被门控，请提交结构化状态报告。',
  'session.manual.title': '手动切换阶段',
  'session.manual.lead': '切回 LEAD',
  'session.manual.execute': '切入 EXECUTE',
  'session.manual.executor': 'Executor 档位',
  'session.manual.refresh': '刷新',
  'session.manual.offlineHint': '历史离线会话，发送新消息激活后可手动切换阶段。',
  'session.enable': '开启编排',
  'session.disable': '关闭编排',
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
  'session.timeline.title': '编排历史时间线',
  'session.timeline.desc': '按时间从近到远排列，展示每次调用的时间、事件类型、模型、耗时、缓存命中率与 Token 消耗。',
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
  'session.step.event.plan': '规划步',
  'session.step.event.planTools': '规划 · 调研/调工具',
  'session.step.event.planText': '规划 · 输出方案/答复',
  'session.step.event.execute': '执行步',
  'session.step.event.executeTools': '执行 · 调工具',
  'session.step.event.review': '审查步',
  'session.step.event.reviewTools': '审查 · 取证',
  'session.step.event.handoff': '触发交接：{tool}',
  'session.step.event.denied': '门控拦截',
  'session.step.reasoning': '思考 {n}',
  'session.step.detail.output': '输出 / 规划正文',
  'session.step.detail.tools': '工具调用（{count}）',
  'session.step.detail.metrics': '步骤指标',
  'session.step.detail.noBody': '该步骤未记录正文输出或工具参数。',
  'session.step.copy': '复制',
  'session.step.copied': '已复制',
  'session.step.copyStep': '复制本步详情',
  'session.handoff.action.delegate': '委派执行',
  'session.handoff.action.return': '交回主控',
  'session.handoff.action.review': '发起审查',
  'session.state.summary.plan': '当前由 Planner（主控）主导分析与拆解，负责决策何时切给执行器。',
  'session.state.summary.execute': '当前由 Executor（{exec}）按方案执行修改与验证，达到审查步数或连续失败会交回。',
  'session.state.summary.review': '当前由 Reviewer 执行只读审查，检查契约、逻辑与风险。',
  'session.state.summary.off': '当前会话已关闭编排。插件保留当前模型，普通工具照常使用。',
  'session.state.lastHandoff': '最近交接：{time}',
  'session.state.lastReason': '原因：{reason}',
  'session.state.totalSteps': '累计步数：{n}',
  'filter.searchPlaceholder': '搜索事件、模型、工具、会话或正文…',
  'filter.allEvents': '全部事件',
  'filter.allPhases': '全部阶段',
  'filter.clear': '清空',
  'filter.count': '显示 {shown} / {total} 条',
  'filter.noMatch': '没有符合筛选条件的记录。',
  'trace.view.sessions': '按会话（{count}）',
  'trace.view.events': '时间流（{count}）',
  'trace.session.eventsCount': '{n} 条事件',
  'trace.session.copyId': '复制 ID',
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
  'notice.defaultSessionEnabled': '已设为新会话默认开启编排。',
  'notice.defaultSessionDisabled': '已设为新会话默认关闭编排。',

  'common.na': '无',
};

const CSS_TEXT = [
  '.dmo-root { box-sizing: border-box; height: 100%; max-height: 100%; min-height: 0; width: 100%; display: flex; flex-direction: column; overflow: hidden; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; line-height: 1.45; }',
  '.dmo-root *, .dmo-root *::before, .dmo-root *::after { box-sizing: border-box; }',
  '.dmo-container { flex: 1 1 auto; min-height: 0; height: 100%; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; background: var(--dsw-alias-bg-base); padding: 20px 24px 64px; }',
  '.dmo-inner { max-width: 1040px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }',
  '.dmo-session-root { isolation: isolate; }',
  '.dmo-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }',
  '.dmo-title { margin: 0; font-size: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }',
  '.dmo-subtitle { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }',
  '.dmo-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }',
  '.dmo-header-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }',
  '.dmo-card { background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1)); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }',
  '.dmo-card-plan { box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary); }',
  '.dmo-card-execute { box-shadow: inset 3px 0 0 var(--dsw-alias-state-success-primary); }',
  '.dmo-card-review { box-shadow: inset 3px 0 0 var(--dsw-alias-state-warn-primary); }',
  '.dmo-card-accent { box-shadow: inset 3px 0 0 var(--dsw-alias-state-done-primary); }',
  '.dmo-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
  '.dmo-card-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }',
  '.dmo-card-desc { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }',
  '.dmo-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); border-radius: 7px; padding: 6px 12px; font-size: 12px; font-weight: 500; cursor: pointer; line-height: 1.3; white-space: nowrap; }',
  '.dmo-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, var(--dsw-alias-bg-layer-2)); border-color: var(--dsw-alias-state-business-primary); }',
  '.dmo-btn:disabled { opacity: 0.5; cursor: not-allowed; }',
  '.dmo-btn-primary { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 16%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-state-business-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 45%, var(--dsw-alias-border-l2)); font-weight: 600; }',
  '.dmo-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 24%, var(--dsw-alias-bg-layer-1)); border-color: var(--dsw-alias-state-business-primary); }',
  '.dmo-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, var(--dsw-alias-border-l1)); }',
  '.dmo-btn-sm { padding: 4px 8px; font-size: 11px; }',
  '.dmo-badge { display: inline-flex; align-items: center; gap: 4px; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 500; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }',
  '.dmo-badge-brand { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent); color: var(--dsw-alias-state-business-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 32%, transparent); }',
  '.dmo-badge-success { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent); }',
  '.dmo-badge-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); }',
  '.dmo-badge-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent); color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, transparent); }',
  '.dmo-badge-idle { background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }',
  '.dmo-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; border-radius: 8px; padding: 10px 12px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-banner-ok { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent); color: var(--dsw-alias-state-success-primary); }',
  '.dmo-banner-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, transparent); color: var(--dsw-alias-state-error-primary); }',
  '.dmo-banner-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); color: var(--dsw-alias-state-warn-primary); }',
  '.dmo-banner-info { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 28%, transparent); color: var(--dsw-alias-state-business-primary); }',
  '.dmo-banner-sticky { position: sticky; top: 0; z-index: 5; background-color: var(--dsw-alias-bg-layer-1); }',
  '.dmo-banner-sticky.dmo-banner-ok { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, var(--dsw-alias-bg-layer-1)); }',
  '.dmo-banner-sticky.dmo-banner-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, var(--dsw-alias-bg-layer-1)); }',
  '.dmo-role-editor { display: flex; flex-direction: column; gap: 10px; min-width: 0; }',
  '.dmo-role-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
  '.dmo-role-grid { display: grid; grid-template-columns: minmax(160px, 1fr) minmax(240px, 2.2fr) minmax(120px, 0.8fr); gap: 12px; }',
  '.dmo-role-desc { grid-column: 1 / -1; }',
  '.dmo-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }',
  '.dmo-grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }',
  '.dmo-grid-kpi { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }',
  '.dmo-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }',
  '.dmo-field-label { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }',
  '.dmo-input, .dmo-select { width: 100%; min-width: 0; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 5px 8px; font-size: 12px; font-family: inherit; }',
  '.dmo-select-inline { width: auto; min-width: 120px; max-width: 100%; }',
  '.dmo-input:focus, .dmo-select:focus { outline: 1px solid var(--dsw-alias-state-business-primary); border-color: var(--dsw-alias-state-business-primary); }',
  '.dmo-row { display: flex; align-items: center; gap: 8px; min-width: 0; }',
  '.dmo-row-wrap { flex-wrap: wrap; }',
  '.dmo-muted { color: var(--dsw-alias-label-secondary); font-size: 11px; }',
  '.dmo-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; word-break: break-all; }',
  '.dmo-exec-card { border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1)); box-shadow: inset 3px 0 0 var(--dsw-alias-state-success-primary); background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2)); border-radius: 10px; padding: 12px 14px 12px 16px; display: flex; flex-direction: column; gap: 8px; min-width: 0; user-select: text; }',
  '.dmo-exec-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
  '.dmo-exec-name { font-size: 13px; font-weight: 600; }',
  '.dmo-exec-editor { display: flex; flex-direction: column; gap: 10px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }',
  '.dmo-switch { position: relative; width: 38px; height: 22px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); cursor: pointer; padding: 0; display: inline-flex; align-items: center; transition: background 0.16s ease, border-color 0.16s ease; }',
  '.dmo-switch:disabled { opacity: 0.5; cursor: not-allowed; }',
  '.dmo-switch-on { background: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }',
  '.dmo-switch-knob { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-secondary); transform: translateX(2px); transition: transform 0.16s ease, background 0.16s ease; }',
  '.dmo-switch-on .dmo-switch-knob { background: var(--dsw-alias-bg-base); transform: translateX(18px); }',
  '.dmo-table-wrap { width: 100%; overflow-x: auto; }',
  '.dmo-table { width: 100%; border-collapse: collapse; font-size: 12px; }',
  '.dmo-table th, .dmo-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }',
  '.dmo-table th { color: var(--dsw-alias-label-secondary); font-weight: 600; font-size: 11px; }',
  '.dmo-kpi { border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 16%, var(--dsw-alias-border-l1)); background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, var(--dsw-alias-bg-layer-2)) 0%, var(--dsw-alias-bg-layer-2) 100%); border-radius: 8px; padding: 9px 11px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
  '.dmo-kpi-label { font-size: 11px; color: var(--dsw-alias-label-secondary); }',
  '.dmo-kpi-value { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); word-break: break-word; }',
  '.dmo-progress-track { width: 100%; height: 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); overflow: hidden; }',
  '.dmo-progress-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-state-business-primary); }',
  '.dmo-progress-fill-success { background: var(--dsw-alias-state-success-primary); }',
  '.dmo-progress-fill-warn { background: var(--dsw-alias-state-warn-primary); }',
  '.dmo-progress-fill-error { background: var(--dsw-alias-state-error-primary); }',
  '.dmo-dist-bar { display: flex; width: 100%; height: 12px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-dist-seg { height: 100%; }',
  '.dmo-dist-plan { background: var(--dsw-alias-state-business-primary); }',
  '.dmo-dist-execute { background: var(--dsw-alias-state-success-primary); }',
  '.dmo-dist-review { background: var(--dsw-alias-state-warn-primary); }',
  '.dmo-breakdown-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-timeline { display: flex; flex-direction: column; gap: 10px; }',
  '.dmo-handoff-card { border: 1px solid color-mix(in srgb, var(--dsw-alias-state-done-primary) 32%, var(--dsw-alias-border-l2, var(--dsw-alias-border-l1))); box-shadow: inset 3px 0 0 var(--dsw-alias-state-done-primary); background: color-mix(in srgb, var(--dsw-alias-state-done-primary) 6%, var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; min-width: 0; transition: border-color .15s ease; }',
  '.dmo-handoff-inner { padding: 12px 14px 12px 16px; display: flex; flex-direction: column; gap: 8px; min-width: 0; user-select: text; }',
  '.dmo-step-row { border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1)); background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2)); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; min-width: 0; transition: border-color .15s ease; }',
  '.dmo-step-row:hover { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 42%, var(--dsw-alias-border-l2, var(--dsw-alias-border-l1))); }',
  '.dmo-step-row-plan { box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary); }',
  '.dmo-step-row-execute { box-shadow: inset 3px 0 0 var(--dsw-alias-state-success-primary); }',
  '.dmo-step-row-review { box-shadow: inset 3px 0 0 var(--dsw-alias-state-warn-primary); }',
  '.dmo-step-row-denied { box-shadow: inset 3px 0 0 var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))); }',
  '.dmo-step-head { appearance: none; width: 100%; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 11px 14px; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; min-width: 0; transition: background .15s ease; }',
  '.dmo-step-head:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }',
  '.dmo-step-head:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }',
  '.dmo-step-head-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }',
  '.dmo-step-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }',
  '.dmo-step-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 11px; color: var(--dsw-alias-label-secondary); user-select: text; }',
  '.dmo-chev { flex-shrink: 0; margin-top: 3px; color: var(--dsw-alias-label-secondary); transition: transform .16s ease; }',
  '.dmo-chev-open { transform: rotate(180deg); color: var(--dsw-alias-state-business-primary); }',
  '.dmo-time-pill { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; padding: 2px 7px; }',
  '.dmo-tool-pill { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, var(--dsw-alias-bg-layer-2)); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 24%, transparent); border-radius: 5px; padding: 1px 6px; white-space: nowrap; }',
  '.dmo-step-preview { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; user-select: text; }',
  '.dmo-step-detail { border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; min-width: 0; user-select: text; }',
  '.dmo-detail-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
  '.dmo-detail-label { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }',
  '.dmo-detail-box { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; font-size: 12px; line-height: 1.55; max-height: 360px; overflow-y: auto; user-select: text; }',
  '.dmo-detail-box-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; }',
  '.dmo-tool-detail-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
  '.dmo-model-name { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); user-select: text; }',
  '.dmo-state-summary { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, var(--dsw-alias-bg-base)); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; user-select: text; }',
  '.dmo-payload-pre { margin: 4px 0 0; padding: 10px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); white-space: pre-wrap; word-break: break-word; font-size: 12px; max-height: 320px; overflow-y: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
  '.dmo-pre-snippet { margin: 0; padding: 10px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); white-space: pre-wrap; word-break: break-word; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
  '.dmo-event-list { display: flex; flex-direction: column; gap: 8px; }',
  '.dmo-event-item { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1)); border-radius: 10px; background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2)); overflow: hidden; font-size: 12px; }',
  '.dmo-event-item-plan { box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary); }',
  '.dmo-event-item-execute { box-shadow: inset 3px 0 0 var(--dsw-alias-state-success-primary); }',
  '.dmo-event-item-review { box-shadow: inset 3px 0 0 var(--dsw-alias-state-warn-primary); }',
  '.dmo-event-item-denied { box-shadow: inset 3px 0 0 var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))); }',
  '.dmo-seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; overflow: hidden; }',
  '.dmo-seg-btn { appearance: none; border: 0; border-right: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); padding: 5px 10px; font-size: 12px; cursor: pointer; }',
  '.dmo-seg-btn:last-child { border-right: 0; }',
  '.dmo-seg-btn-active { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent); color: var(--dsw-alias-state-business-primary); font-weight: 600; }',
  '.dmo-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 9px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }',
  '.dmo-filter-search { flex: 1 1 200px; min-width: 160px; }',
  '.dmo-filter-select { width: auto; min-width: 120px; max-width: 220px; }',
  '.dmo-empty { padding: 24px 12px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 12px; }',
  '.dmo-manual-switch { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }',
  '@media (max-width: 720px) { .dmo-role-grid { grid-template-columns: 1fr; } }',
  '@media (max-width: 520px) { .dmo-container { padding: 12px 12px 28px; } .dmo-card { padding: 12px; } .dmo-title { font-size: 18px; } }',
].join('\n');

function getOptionalClientSvc(ctx: any, key: string): any {
  if (typeof ctx?.get === 'function') {
    try {
      const svc = ctx.get(key);
      if (svc !== undefined) return svc;
    } catch {
      // fall through to direct property access for non-Cordis test stubs
    }
  }
  try {
    return ctx?.[key];
  } catch {
    return undefined;
  }
}

function getLocaleSvc(ctx: any): any {
  return getOptionalClientSvc(ctx, 'locale');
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

function resolveModelDisplayName(provider: any, model: any, catalog: any): string {
  const pid = typeof provider === 'string' ? provider : '';
  const mid = typeof model === 'string' ? model : '';
  const providers: any[] = Array.isArray(catalog?.providers) ? catalog.providers : [];
  for (const p of providers) {
    if (!p || (pid && p.id !== pid)) continue;
    const models: any[] = Array.isArray(p.models) ? p.models : [];
    for (const m of models) {
      if (m && m.id === mid && typeof m.name === 'string' && m.name.trim()) {
        return m.name.trim();
      }
    }
  }
  return mid || pid || '—';
}

function resolveTargetModelDisplay(targetModel: any, catalog: any): string {
  if (typeof targetModel !== 'string' || !targetModel.trim()) return '—';
  const trimmed = targetModel.trim();
  const effortMatch = trimmed.match(/^(.*?)\s*\(([^)]+)\)$/);
  const base = effortMatch && effortMatch[1] ? effortMatch[1].trim() : trimmed;
  const effortSuffix = effortMatch && effortMatch[2] ? ' (' + effortMatch[2] + ')' : '';
  const slashIdx = base.indexOf('/');
  if (slashIdx > 0) {
    const provider = base.slice(0, slashIdx);
    const model = base.slice(slashIdx + 1);
    return resolveModelDisplayName(provider, model, catalog) + effortSuffix;
  }
  return resolveModelDisplayName('', base, catalog) + effortSuffix;
}

function syncAutoDescription(
  prev: RoleDraft,
  nextProvider: string,
  nextModel: string,
  nextEffort: string,
  catalog: any,
): string {
  const prevDesc = (prev.description || '').trim();
  const nextDisplay = nextModel ? resolveModelDisplayName(nextProvider, nextModel, catalog) : '';
  const nextPrefix = nextDisplay ? (nextEffort ? nextDisplay + ' (' + nextEffort + ')' : nextDisplay) : '';
  if (!prevDesc) return prevDesc;
  if (!nextPrefix) return prevDesc;

  const prevDisplay = prev.model ? resolveModelDisplayName(prev.provider, prev.model, catalog) : '';
  const candidates = [prevDisplay, prev.model].filter((s): s is string => typeof s === 'string' && s.length > 0);
  for (const label of candidates) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + escaped + '(?:\\s*\\([^)]*\\))?(?=\\s|$)');
    if (re.test(prevDesc)) {
      return prevDesc.replace(re, nextPrefix);
    }
  }
  return prevDesc;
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
  const stripped = id.startsWith('session-') ? id.slice(8) : id;
  return stripped.length > 8 ? stripped.slice(0, 8) : stripped;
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

function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return Promise.resolve(false);
  try {
    const nav: any = typeof navigator !== 'undefined' ? navigator : null;
    if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
      return nav.clipboard.writeText(text).then(
        () => true,
        () => fallbackCopyText(text),
      );
    }
  } catch {
    // ignore clipboard API error
  }
  return Promise.resolve(fallbackCopyText(text));
}

function fallbackCopyText(text: string): boolean {
  try {
    const doc: any = typeof document !== 'undefined' ? document : null;
    if (!doc?.createElement || !doc?.body) return false;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body.appendChild(ta);
    ta.select();
    const ok = typeof doc.execCommand === 'function' ? Boolean(doc.execCommand('copy')) : false;
    doc.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function ChevronIcon(props: { open: boolean }): any {
  return h(
    'svg',
    {
      width: 14,
      height: 14,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      className: 'dmo-chev' + (props.open ? ' dmo-chev-open' : ''),
    },
    h('path', { d: 'M4 6l4 4 4-4' }),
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
      const branchTop = 'var(--dsw-alias-state-business-primary)';
      const branchBottom = 'var(--dsw-alias-state-success-primary)';
      const hub = 'var(--dsw-alias-state-warn-primary)';
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: {
            display: 'block',
            borderRadius: '6px',
            background: active ? 'color-mix(in srgb, var(--dsw-alias-state-business-primary) 16%, transparent)' : 'transparent',
          },
        },
        h('path', { d: 'M7.2 12H11l3-6h2.8', stroke: branchTop, strokeWidth: active ? 2.1 : 1.75 }),
        h('path', { d: 'M11 12l3 6h2.8', stroke: branchBottom, strokeWidth: active ? 2.1 : 1.75 }),
        h('circle', { cx: 5, cy: 12, r: 2.3, fill: hub, stroke: hub, strokeWidth: 1.2 }),
        h('circle', { cx: 19, cy: 6, r: 2.3, fill: active ? branchTop : 'none', stroke: branchTop, strokeWidth: 1.8 }),
        h('circle', { cx: 19, cy: 18, r: 2.3, fill: active ? branchBottom : 'none', stroke: branchBottom, strokeWidth: 1.8 }),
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
                    onChange({
                      ...value,
                      provider: pid,
                      model: firstModelId,
                      reasoningEffort: '',
                      description: syncAutoDescription(value, pid, firstModelId, '', catalog),
                    });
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
                    onChange({
                      ...value,
                      model: mid,
                      reasoningEffort: effort,
                      description: syncAutoDescription(value, value.provider, mid, effort, catalog),
                    });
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

      const defaultEffortOptions = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
      const effortOptions = supportedEfforts.length > 0 ? supportedEfforts : defaultEffortOptions;
      const effortInOptions = effortOptions.includes(value.reasoningEffort);

      const effortField = h(
        'div',
        { className: 'dmo-field', key: 'effort-select' },
        h('label', { className: 'dmo-field-label', htmlFor: idPrefix + '-effort' }, t('role.effort')),
        h(
          'select',
          {
            id: idPrefix + '-effort',
            className: 'dmo-select',
            value: value.reasoningEffort,
            onChange: (e: any) => {
              const eff = e?.target?.value ?? '';
              onChange({
                ...value,
                reasoningEffort: eff,
                description: syncAutoDescription(value, value.provider, value.model, eff, catalog),
              });
            },
          },
          h('option', { value: '' }, t('role.effortDefault')),
          value.reasoningEffort && !effortInOptions
            ? h('option', { value: value.reasoningEffort }, value.reasoningEffort)
            : null,
          ...effortOptions.map((eff: string) => h('option', { key: eff, value: eff }, eff)),
        ),
      );

      const descriptionField = h(
        'div',
        { className: 'dmo-field dmo-role-desc', key: 'description-input' },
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
            'button',
            {
              key: 'mode-toggle',
              type: 'button',
              className: 'dmo-btn dmo-btn-sm',
              onClick: () => onChange({ ...value, customMode: !value.customMode }),
            },
            value.customMode ? t('role.catalogMode') : t('role.customMode'),
          )
        : null;

      return h(
        'div',
        { className: 'dmo-role-editor' },
        label || modeToggle
          ? h(
              'div',
              { className: 'dmo-role-top' },
              label ? h('div', { className: 'dmo-field-label' }, label) : h('span', null),
              modeToggle,
            )
          : null,
        h('div', { className: 'dmo-role-grid' }, ...providerModelFields, effortField, descriptionField),
      );
    }

    function renderTraceCard(
      trace: any,
      t: TranslateFn,
      catalog?: any,
      traceUi?: {
        viewMode: 'sessions' | 'events';
        onViewModeChange: (m: 'sessions' | 'events') => void;
        expandedSessions: Record<string, boolean>;
        onToggleSession: (sid: string) => void;
        expandedEvents: Record<string, boolean>;
        onToggleEvent: (key: string) => void;
        copiedKey: string | null;
        onCopy: (key: string, text: string) => void;
        searchQuery: string;
        onSearchChange: (q: string) => void;
        eventFilter: string;
        onEventFilterChange: (ev: string) => void;
        phaseFilter: string;
        onPhaseFilterChange: (ph: string) => void;
        onClearFilters: () => void;
      },
    ): any {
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
                  ...models.map((m: any, idx: number) => {
                    const rawRoute = String(m?.route ?? '—');
                    const displayRoute = resolveTargetModelDisplay(rawRoute, catalog);
                    return h(
                      'tr',
                      { key: 'model-' + idx + '-' + rawRoute },
                      h(
                        'td',
                        { style: { userSelect: 'text' } },
                        h('div', { className: 'dmo-model-name', title: rawRoute }, displayRoute),
                        displayRoute !== rawRoute
                          ? h('div', { className: 'dmo-mono dmo-muted' }, rawRoute)
                          : null,
                      ),
                      h('td', null, formatInt(m?.steps)),
                      h('td', null, formatDuration(m?.durationMs)),
                      h('td', null, formatInt(m?.uncachedInputTokens)),
                      h('td', null, formatInt(m?.cacheReadTokens)),
                      h('td', null, formatPct(m?.cacheHitRatio)),
                      h('td', null, formatInt(m?.outputTokens)),
                    );
                  }),
                ),
              ),
            ),
          );
        } else {
          body.push(h('div', { className: 'dmo-muted', key: 'no-models' }, t('trace.noModels')));
        }

        const events: any[] = Array.isArray(trace.recentEvents) ? trace.recentEvents : [];
        const sessionGroups: any[] = Array.isArray(trace.bySession) ? trace.bySession : [];
        const viewMode: 'sessions' | 'events' =
          traceUi?.viewMode === 'events' || (sessionGroups.length === 0 && events.length > 0) ? 'events' : 'sessions';

        const uniqueEventNames: string[] = [];
        const collectEv = (ev: any) => {
          const name = typeof ev?.event === 'string' && ev.event ? ev.event : '';
          if (name && !uniqueEventNames.includes(name)) uniqueEventNames.push(name);
        };
        for (const ev of events) collectEv(ev);
        for (const s of sessionGroups) {
          if (Array.isArray(s?.events)) for (const ev of s.events) collectEv(ev);
        }
        uniqueEventNames.sort();

        const searchQ = (traceUi?.searchQuery ?? '').trim().toLowerCase();
        const eventF = traceUi?.eventFilter ?? '';
        const phaseF = traceUi?.phaseFilter ?? '';
        const hasActiveFilter = Boolean(searchQ || eventF || phaseF);

        const matchesEvent = (ev: any): boolean => {
          if (eventF && String(ev?.event || '') !== eventF) return false;
          if (phaseF && String(ev?.phase || '') !== phaseF) return false;
          if (searchQ) {
            const targetDisp = ev?.target ? resolveTargetModelDisplay(String(ev.target), catalog) : '';
            const hay = [
              ev?.sessionId,
              ev?.event,
              ev?.phase,
              ev?.activeExecutor,
              ev?.target,
              targetDisp,
              ev?.toolName,
              ev?.reason,
            ]
              .filter((x) => x !== null && x !== undefined)
              .join(' ')
              .toLowerCase();
            if (!hay.includes(searchQ)) return false;
          }
          return true;
        };

        const renderEventCard = (ev: any, evKey: string): any => {
          const evName = String(ev?.event || 'event');
          const isDenied = /denied|error|fail/i.test(evName);
          const phaseClass = isDenied
            ? 'dmo-event-item-denied'
            : ev?.phase === 'execute'
              ? 'dmo-event-item-execute'
              : ev?.phase === 'review'
                ? 'dmo-event-item-review'
                : 'dmo-event-item-plan';
          const badgeClass = isDenied
            ? 'dmo-badge-error'
            : ev?.phase === 'execute'
              ? 'dmo-badge-success'
              : ev?.phase === 'review'
                ? 'dmo-badge-warn'
                : 'dmo-badge-brand';
          const targetDisplay = ev?.target ? resolveTargetModelDisplay(String(ev.target), catalog) : '';
          const expanded = Boolean(traceUi?.expandedEvents?.[evKey]);
          const detailJson = JSON.stringify(
            {
              ts: ev?.ts ?? null,
              sessionId: ev?.sessionId ?? null,
              event: ev?.event ?? null,
              phase: ev?.phase ?? null,
              activeExecutor: ev?.activeExecutor ?? null,
              target: ev?.target ?? null,
              toolName: ev?.toolName ?? null,
              reason: ev?.reason ?? null,
            },
            null,
            2,
          );
          return h(
            'div',
            { key: evKey, className: 'dmo-event-item ' + phaseClass },
            h(
              'button',
              {
                type: 'button',
                className: 'dmo-step-head',
                'aria-expanded': expanded,
                onClick: () => traceUi?.onToggleEvent(evKey),
              },
              h(
                'div',
                { className: 'dmo-step-head-main' },
                h(
                  'div',
                  { className: 'dmo-step-top' },
                  h('span', { className: 'dmo-time-pill' }, formatClock(ev?.ts)),
                  h('span', { className: 'dmo-badge ' + badgeClass }, evName),
                  ev?.phase
                    ? h(
                        'span',
                        { className: 'dmo-badge dmo-badge-idle' },
                        String(ev.phase) + (ev.activeExecutor ? ':' + String(ev.activeExecutor) : ''),
                      )
                    : null,
                  targetDisplay
                    ? h('span', { className: 'dmo-model-name', title: String(ev?.target ?? '') }, targetDisplay)
                    : null,
                  ev?.toolName ? h('span', { className: 'dmo-tool-pill' }, String(ev.toolName)) : null,
                ),
                h(
                  'div',
                  { className: 'dmo-step-meta' },
                  ev?.sessionId ? h('span', { className: 'dmo-mono', title: String(ev.sessionId) }, shortSessionId(ev.sessionId)) : null,
                  ev?.reason ? h('span', null, t('session.state.lastReason', { reason: String(ev.reason) })) : null,
                ),
              ),
              h(ChevronIcon, { open: expanded }),
            ),
            expanded
              ? h(
                  'div',
                  { className: 'dmo-step-detail' },
                  h(
                    'div',
                    { className: 'dmo-detail-head' },
                    h('span', { className: 'dmo-detail-label' }, t('session.step.detail.metrics')),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dmo-btn dmo-btn-sm',
                        onClick: () => traceUi?.onCopy(evKey, detailJson),
                      },
                      traceUi?.copiedKey === evKey ? t('session.step.copied') : t('session.step.copy'),
                    ),
                  ),
                  h('pre', { className: 'dmo-detail-box dmo-detail-box-mono' }, detailJson),
                )
              : null,
          );
        };

        const filteredSessions = sessionGroups
          .map((sess: any) => {
            const sessEvents: any[] = Array.isArray(sess?.events) ? sess.events : [];
            const matchedEvents = sessEvents.filter(matchesEvent);
            if (!hasActiveFilter) return { sess, matchedEvents: sessEvents };
            const modelNames = Array.isArray(sess?.models)
              ? sess.models.map((m: string) => resolveTargetModelDisplay(m, catalog))
              : [];
            const sidHit =
              searchQ &&
              !eventF &&
              !phaseF &&
              [sess?.sessionId, ...(Array.isArray(sess?.models) ? sess.models : []), ...modelNames]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .includes(searchQ);
            if (matchedEvents.length > 0 || sidHit) {
              return { sess, matchedEvents: matchedEvents.length > 0 ? matchedEvents : sessEvents };
            }
            return null;
          })
          .filter((x): x is { sess: any; matchedEvents: any[] } => x !== null);

        const filteredEvents = events
          .map((ev: any, origIdx: number) => ({ ev, origIdx }))
          .filter(({ ev }) => matchesEvent(ev));

        body.push(
          h(
            'div',
            { className: 'dmo-card-head', key: 'recent-title-head' },
            h('h3', { className: 'dmo-card-title', key: 'recent-title' }, t('trace.recentEvents')),
            traceUi && (sessionGroups.length > 0 || events.length > 0)
              ? h(
                  'div',
                  { className: 'dmo-row dmo-row-wrap' },
                  h(
                    'div',
                    { className: 'dmo-seg' },
                    sessionGroups.length > 0
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'dmo-seg-btn' + (viewMode === 'sessions' ? ' dmo-seg-btn-active' : ''),
                            'aria-pressed': viewMode === 'sessions',
                            onClick: () => traceUi.onViewModeChange('sessions'),
                          },
                          t('trace.view.sessions', { count: filteredSessions.length }),
                        )
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dmo-seg-btn' + (viewMode === 'events' ? ' dmo-seg-btn-active' : ''),
                        'aria-pressed': viewMode === 'events',
                        onClick: () => traceUi.onViewModeChange('events'),
                      },
                      t('trace.view.events', { count: filteredEvents.length }),
                    ),
                  ),
                )
              : null,
          ),
        );
        if ((events.length > 0 || sessionGroups.length > 0) && traceUi) {
          body.push(
            h(
              'div',
              { className: 'dmo-filter-bar', key: 'trace-filter-bar' },
              h('input', {
                type: 'search',
                className: 'dmo-input dmo-filter-search',
                placeholder: t('filter.searchPlaceholder'),
                value: traceUi.searchQuery,
                onChange: (e: any) => traceUi.onSearchChange(e?.target?.value ?? ''),
              }),
              h(
                'select',
                {
                  className: 'dmo-select dmo-filter-select',
                  value: eventF,
                  onChange: (e: any) => traceUi.onEventFilterChange(e?.target?.value ?? ''),
                },
                h('option', { value: '' }, t('filter.allEvents')),
                ...uniqueEventNames.map((name) => h('option', { key: name, value: name }, name)),
              ),
              h(
                'select',
                {
                  className: 'dmo-select dmo-filter-select',
                  value: phaseF,
                  onChange: (e: any) => traceUi.onPhaseFilterChange(e?.target?.value ?? ''),
                },
                h('option', { value: '' }, t('filter.allPhases')),
                h('option', { value: 'plan' }, 'LEAD / plan'),
                h('option', { value: 'execute' }, 'EXECUTE'),
                h('option', { value: 'review' }, 'REVIEW'),
              ),
              hasActiveFilter
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dmo-btn dmo-btn-sm',
                      onClick: traceUi.onClearFilters,
                    },
                    t('filter.clear'),
                  )
                : null,
            ),
          );
        }

        if (viewMode === 'sessions' && sessionGroups.length > 0) {
          if (filteredSessions.length > 0) {
            body.push(
              h(
                'div',
                { className: 'dmo-event-list', key: 'session-groups' },
                ...filteredSessions.map(({ sess, matchedEvents }) => {
                  const sid = String(sess?.sessionId || '');
                  const expanded = Boolean(traceUi?.expandedSessions?.[sid]);
                  const phaseClass =
                    sess?.latestPhase === 'execute'
                      ? 'dmo-event-item-execute'
                      : sess?.latestPhase === 'review'
                        ? 'dmo-event-item-review'
                        : 'dmo-event-item-plan';
                  const models: string[] = Array.isArray(sess?.models) ? sess.models : [];
                  return h(
                    'div',
                    { key: 'sess-' + sid, className: 'dmo-event-item ' + phaseClass },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dmo-step-head',
                        'aria-expanded': expanded,
                        onClick: () => traceUi?.onToggleSession(sid),
                      },
                      h(
                        'div',
                        { className: 'dmo-step-head-main' },
                        h(
                          'div',
                          { className: 'dmo-step-top' },
                          h('span', { className: 'dmo-time-pill' }, formatClock(sess?.lastTs)),
                          h('span', { className: 'dmo-model-name dmo-mono', title: sid }, shortSessionId(sid)),
                          sess?.latestPhase
                            ? h('span', { className: 'dmo-badge ' + phaseBadgeClass(sess.latestPhase) }, phaseShortLabel(sess.latestPhase))
                            : null,
                          sess?.latestEvent
                            ? h('span', { className: 'dmo-badge dmo-badge-idle' }, String(sess.latestEvent))
                            : null,
                          h('span', { className: 'dmo-badge dmo-badge-brand' }, t('trace.session.eventsCount', { n: formatInt(matchedEvents.length) })),
                        ),
                        h(
                          'div',
                          { className: 'dmo-step-meta' },
                          h('span', null, t('trace.steps') + ': ' + formatInt(sess?.steps)),
                          h('span', null, t('trace.switches') + ': ' + formatInt(sess?.switches)),
                          h('span', null, formatDuration(sess?.durationMs)),
                          h('span', null, t('session.step.cache', { pct: formatPct(sess?.cacheHitRatio) })),
                          ...models.map((m, mi) =>
                            h('span', { key: 'sm-' + mi, className: 'dmo-tool-pill', title: m }, resolveTargetModelDisplay(m, catalog)),
                          ),
                        ),
                      ),
                      h(ChevronIcon, { open: expanded }),
                    ),
                    expanded
                      ? h(
                          'div',
                          { className: 'dmo-step-detail' },
                          h(
                            'div',
                            { className: 'dmo-detail-head' },
                            h('span', { className: 'dmo-mono dmo-muted' }, sid),
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'dmo-btn dmo-btn-sm',
                                onClick: () => traceUi?.onCopy('sid-' + sid, sid),
                              },
                              traceUi?.copiedKey === 'sid-' + sid ? t('session.step.copied') : t('trace.session.copyId'),
                            ),
                          ),
                          h(
                            'div',
                            { className: 'dmo-event-list' },
                            ...matchedEvents.map((ev: any, ei: number) =>
                              renderEventCard(ev, 'sev-' + sid + '-' + ei),
                            ),
                          ),
                        )
                      : null,
                  );
                }),
              ),
            );
          } else {
            body.push(h('div', { className: 'dmo-empty', key: 'no-match-sessions' }, t('filter.noMatch')));
          }
        } else if (filteredEvents.length > 0) {
          body.push(
            h(
              'div',
              { className: 'dmo-event-list', key: 'recent-events' },
              ...filteredEvents.map(({ ev, origIdx: i }) => renderEventCard(ev, 'trace-ev-' + i)),
            ),
          );
        } else if (events.length > 0) {
          body.push(h('div', { className: 'dmo-empty', key: 'no-match-events' }, t('filter.noMatch')));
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
        { className: 'dmo-card dmo-card-accent', key: 'trace-card' },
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
        const [addTier, setAddTier] = useState<string | null>(null);
        const [customName, setCustomName] = useState<string>('');
        const [addDraft, setAddDraft] = useState<RoleDraft>(emptyRoleDraft());
        const [standbyTierName, setStandbyTierName] = useState<string>('default');
        const [standbyPlanner, setStandbyPlanner] = useState<RoleDraft>(emptyRoleDraft());
        const [standbyExec, setStandbyExec] = useState<RoleDraft>(emptyRoleDraft());
        const [traceViewMode, setTraceViewMode] = useState<'sessions' | 'events'>('sessions');
        const [expandedTraceSessions, setExpandedTraceSessions] = useState<Record<string, boolean>>({});
        const [expandedTraceEvents, setExpandedTraceEvents] = useState<Record<string, boolean>>({});
        const [traceSearch, setTraceSearch] = useState<string>('');
        const [traceEventFilter, setTraceEventFilter] = useState<string>('');
        const [tracePhaseFilter, setTracePhaseFilter] = useState<string>('');
        const [globalCopiedKey, setGlobalCopiedKey] = useState<string | null>(null);
        const globalCopyTimerRef = useRef<any>(null);

        const handleGlobalCopy = (key: string, text: string): void => {
          void copyTextSafe(text).then((ok) => {
            if (!ok) return;
            setGlobalCopiedKey(key);
            if (globalCopyTimerRef.current) clearTimeout(globalCopyTimerRef.current);
            globalCopyTimerRef.current = setTimeout(() => {
              setGlobalCopiedKey((prev: string | null) => (prev === key ? null : prev));
            }, 1500);
          });
        };

        useEffect(() => {
          return () => {
            if (globalCopyTimerRef.current) clearTimeout(globalCopyTimerRef.current);
          };
        }, []);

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
            data.configured && cfg
              ? h(
                  'div',
                  { className: 'dmo-header-toggle', title: t('global.defaultSessionHint') },
                  h('span', { className: 'dmo-muted' }, t('global.defaultSession')),
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'switch',
                      'aria-checked': cfg.defaultSessionEnabled !== false,
                      'aria-label': t('global.defaultSession'),
                      className: 'dmo-switch' + (cfg.defaultSessionEnabled !== false ? ' dmo-switch-on' : ''),
                      disabled: busy,
                      onClick: () => {
                        const next = cfg.defaultSessionEnabled === false;
                        void runAction(
                          { type: 'update_roles', patch: { defaultSessionEnabled: next } },
                          t(next ? 'notice.defaultSessionEnabled' : 'notice.defaultSessionDisabled'),
                        );
                      },
                    },
                    h('span', { className: 'dmo-switch-knob' }),
                  ),
                )
              : null,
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
              { className: 'dmo-card dmo-card-plan', key: 'planner-card' },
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

          const addOpen = addTier !== null;
          const availableTiers = ['default', 'fast', 'light', 'standard', 'deep'].filter(
            (name) => !executorNames.includes(name),
          );
          const closeAddExecutor = () => {
            setAddTier(null);
            setCustomName('');
            setAddDraft(emptyRoleDraft());
          };
          const onAddExecutor = () => {
            const trimmed = addTier === 'custom' ? customName.trim() : addTier;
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
              if (ok) closeAddExecutor();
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
                  h('span', { className: 'dmo-model-name', title: formatRoleText(role) }, resolveModelDisplayName(role?.provider, role?.model, catalog) + (role?.reasoningEffort ? ' (' + role.reasoningEffort + ')' : '')),
                  h('span', { className: 'dmo-mono dmo-muted' }, formatRoleText(role)),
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
            { className: 'dmo-card dmo-card-execute', key: 'executors-card' },
            h(
              'div',
              { className: 'dmo-card-head' },
              h('h2', { className: 'dmo-card-title' }, t('executors.title')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dmo-btn',
                  disabled: busy || addOpen,
                  onClick: () => setAddTier((current) => current ?? ''),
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
                    h(
                      'select',
                      {
                        id: 'dmo-add-exec-name',
                        className: 'dmo-select',
                        value: addTier,
                        onChange: (e: any) => setAddTier(e.target.value),
                      },
                      h('option', { value: '' }, t('executors.selectTier')),
                      ...availableTiers.map((name) => h('option', { key: name, value: name }, name)),
                      h('option', { value: 'custom' }, t('executors.custom')),
                    ),
                  ),
                  addTier === 'custom'
                    ? h(
                        'div',
                        { className: 'dmo-field' },
                        h('label', { className: 'dmo-field-label', htmlFor: 'dmo-add-exec-custom' }, t('executors.customName')),
                        h('input', {
                          id: 'dmo-add-exec-custom',
                          className: 'dmo-input',
                          type: 'text',
                          value: customName,
                          onChange: (e: any) => setCustomName(e.target.value),
                        }),
                      )
                    : null,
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
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dmo-btn',
                        disabled: busy,
                        onClick: closeAddExecutor,
                      },
                      t('executors.cancel'),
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
              { className: 'dmo-card dmo-card-review', key: 'reviewer-card' },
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
              { className: 'dmo-card dmo-card-accent', key: 'gates-card' },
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

        const traceCard = renderTraceCard(trace, t, catalog, {
          viewMode: traceViewMode,
          onViewModeChange: setTraceViewMode,
          expandedSessions: expandedTraceSessions,
          onToggleSession: (sid: string) =>
            setExpandedTraceSessions((prev: Record<string, boolean>) => {
              const next: Record<string, boolean> = { ...prev };
              next[sid] = !next[sid];
              return next;
            }),
          expandedEvents: expandedTraceEvents,
          onToggleEvent: (key: string) =>
            setExpandedTraceEvents((prev: Record<string, boolean>) => {
              const next: Record<string, boolean> = { ...prev };
              next[key] = !next[key];
              return next;
            }),
          copiedKey: globalCopiedKey,
          onCopy: handleGlobalCopy,
          searchQuery: traceSearch,
          onSearchChange: setTraceSearch,
          eventFilter: traceEventFilter,
          onEventFilterChange: setTraceEventFilter,
          phaseFilter: tracePhaseFilter,
          onPhaseFilterChange: setTracePhaseFilter,
          onClearFilters: () => {
            setTraceSearch('');
            setTraceEventFilter('');
            setTracePhaseFilter('');
          },
        });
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
        const [sessionSearch, setSessionSearch] = useState<string>('');
        const [sessionPhaseFilter, setSessionPhaseFilter] = useState<string>('');
        const [expandedHandoffs, setExpandedHandoffs] = useState<Record<number, boolean>>({});
        const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
        const [copiedKey, setCopiedKey] = useState<string | null>(null);
        const copiedTimerRef = useRef<any>(null);
        const [selectedExecutor, setSelectedExecutor] = useState<string>('');
        const [refreshTick, setRefreshTick] = useState<number>(0);

        const handleCopy = (key: string, text: string): void => {
          void copyTextSafe(text).then((ok) => {
            if (!ok) return;
            setCopiedKey(key);
            if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
            copiedTimerRef.current = setTimeout(() => {
              setCopiedKey((prev: string | null) => (prev === key ? null : prev));
            }, 1500);
          });
        };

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
            if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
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
            setExpandedSteps({});
            setCopiedKey(null);
            setSessionSearch('');
            setSessionPhaseFilter('');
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
          const sessionsSvc = getOptionalClientSvc(ctx, 'sessions');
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

        const runSessionAction = async (action: { type: 'set_enabled'; enabled: boolean } |
          { type: 'switch_phase'; targetPhase: 'plan' | 'execute'; executor?: string }) => {
          if (!sessionId || !isLive || busy) return;
          setBusy(true);
          setActionError(null);
          try {
            const res = await postApi('api/model-orchestrator/action', { ...action, sessionId });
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
          const startsOff = globalConfig?.defaultSessionEnabled === false;
          const plannerText = globalConfig ? formatRoleText(globalConfig.planner) : t('common.na');
          const newCard = h(
            'div',
            { className: 'dmo-card', key: 'new-session-card' },
            h(
              'div',
              { className: 'dmo-card-head' },
              h('h2', { className: 'dmo-card-title' }, t('session.newTitle')),
              h('span', { className: startsOff ? 'dmo-badge dmo-badge-idle' : 'dmo-badge dmo-badge-brand' },
                t(startsOff ? 'session.phase.off' : 'session.phase.lead')),
            ),
            h('p', { className: 'dmo-card-desc' },
              startsOff ? t('session.state.summary.off') : t('session.newDesc', { model: plannerText })),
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
          const isEnabled = currentState.enabled !== false;
          const phase: 'plan' | 'execute' | 'review' =
            currentState.phase === 'execute' || currentState.phase === 'review' ? currentState.phase : 'plan';
          const activeExecutor = currentState.activeExecutor ?? null;
          const phasePillText =
            !isEnabled
              ? t('session.phase.off')
              : phase === 'execute'
                ? 'EXECUTE:' + String(activeExecutor || globalConfig?.defaultExecutor || '')
                : phase === 'review'
                  ? t('session.phase.review')
                  : t('session.phase.lead');
          const phasePillClass = isEnabled ? phaseBadgeClass(phase) : 'dmo-badge-idle';

          let budgetText = '';
          let budgetRatio: number | null = null;
          let budgetClass = 'dmo-progress-fill';
          if (!isEnabled) {
            budgetText = t('session.budget.off');
          } else if (phase === 'execute') {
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
          if (isEnabled && currentState.reviewDue === true && phase !== 'plan') {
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

          const activeCatalog = globalData?.catalog ?? null;
          const activeModelDisplay = resolveTargetModelDisplay(currentState.activeModel, activeCatalog);
          const stateSummaryText =
            !isEnabled
              ? t('session.state.summary.off')
              : phase === 'execute'
                ? t('session.state.summary.execute', { exec: activeExecutor || globalConfig?.defaultExecutor || 'default' })
                : phase === 'review'
                  ? t('session.state.summary.review')
                  : t('session.state.summary.plan');
          const stateCardAccent =
            !isEnabled
              ? ''
              : phase === 'execute' ? 'dmo-card-execute' : phase === 'review' ? 'dmo-card-review' : 'dmo-card-plan';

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
                isEnabled ? h('span', { className: 'dmo-muted' }, t('session.activeModel')) : null,
                isEnabled
                  ? h(
                      'span',
                      { className: 'dmo-model-name', title: String(currentState.activeModel ?? '') },
                      activeModelDisplay,
                    )
                  : null,
                isEnabled && activeModelDisplay !== String(currentState.activeModel ?? '')
                  ? h('span', { className: 'dmo-muted dmo-mono' }, String(currentState.activeModel ?? ''))
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'dmo-state-summary', key: 'state-summary' },
              h('span', null, stateSummaryText),
              h('span', { className: 'dmo-badge dmo-badge-idle' }, t('session.state.totalSteps', { n: formatInt(sessionData.totalSteps) })),
              currentState.lastHandoffAt
                ? h('span', { className: 'dmo-badge dmo-badge-brand' }, t('session.state.lastHandoff', { time: formatClock(currentState.lastHandoffAt) }))
                : null,
              currentState.lastReason
                ? h('span', { className: 'dmo-badge dmo-badge-warn' }, t('session.state.lastReason', { reason: String(currentState.lastReason) }))
                : null,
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

          if (isEnabled && currentState.reviewDue === true) {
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
                    className: isEnabled ? 'dmo-btn' : 'dmo-btn dmo-btn-primary',
                    disabled: !isLive || busy,
                    onClick: () => void runSessionAction({ type: 'set_enabled', enabled: !isEnabled }),
                  },
                  isEnabled ? t('session.disable') : t('session.enable'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn',
                    disabled: !isLive || busy || !isEnabled,
                    onClick: () => void runSessionAction({ type: 'switch_phase', targetPhase: 'plan' }),
                  },
                  t('session.manual.lead'),
                ),
                h('label', { className: 'dmo-field-label', htmlFor: 'dmo-executor-select' }, t('session.manual.executor')),
                h(
                  'select',
                  {
                    id: 'dmo-executor-select',
                    className: 'dmo-select dmo-select-inline',
                    disabled: !isLive || busy || !isEnabled,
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
                    disabled: !isLive || busy || !isEnabled,
                    onClick: () => void runSessionAction({ type: 'switch_phase', targetPhase: 'execute', executor: currentExecutorValue }),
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
            h('div', { className: 'dmo-card ' + stateCardAccent, key: 'state-card' }, ...stateCardChildren),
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
              { className: 'dmo-card dmo-card-accent', key: 'metrics-card' },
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
              seq: typeof item?.seq === 'number' ? item.seq : -1,
              order: idx * 2 + 1,
              data: item,
            });
          });
          steps.forEach((item: any, idx: number) => {
            timelineItems.push({
              kind: 'step',
              seq: typeof item?.seq === 'number' ? item.seq : -1,
              order: idx * 2,
              data: item,
            });
          });
          timelineItems.sort((a, b) => b.seq - a.seq || b.order - a.order);
          const sessionQueryLower = sessionSearch.trim().toLowerCase();
          const hasSessionFilter = Boolean(sessionQueryLower || sessionPhaseFilter);
          const typeFilteredItems = timelineItems.filter((item) => {
            if (filter === 'all') return true;
            if (filter === 'handoffs') return item.kind === 'handoff';
            return item.kind === 'step';
          });
          const visibleItems = typeFilteredItems.filter((item) => {
            if (sessionPhaseFilter) {
              const p = item.kind === 'handoff' ? item.data?.toPhase : item.data?.phase;
              const fp = item.kind === 'handoff' ? item.data?.fromPhase : null;
              if (p !== sessionPhaseFilter && fp !== sessionPhaseFilter) return false;
            }
            if (sessionQueryLower) {
              const d = item.data;
              const hayParts =
                item.kind === 'handoff'
                  ? [
                      d?.toolName,
                      d?.fromPhase,
                      d?.toPhase,
                      d?.executor,
                      d?.targetModel,
                      resolveTargetModelDisplay(d?.targetModel, activeCatalog),
                      d?.reason,
                      d?.summaryPayload,
                    ]
                  : [
                      d?.phase,
                      d?.activeExecutor,
                      d?.provider,
                      d?.model,
                      resolveModelDisplayName(d?.provider, d?.model, activeCatalog),
                      d?.handoffTool,
                      ...(Array.isArray(d?.toolCalls) ? d.toolCalls : []),
                      ...(Array.isArray(d?.gateDeniedTools) ? d.gateDeniedTools : []),
                      d?.fullText,
                      d?.textPreview,
                    ];
              const hay = hayParts
                .filter((x) => x !== null && x !== undefined)
                .join(' ')
                .toLowerCase();
              if (!hay.includes(sessionQueryLower)) return false;
            }
            return true;
          });

          const handoffActionLabel = (toolName: any, toPhase: any): string => {
            if (toolName === 'delegate_execution' || toPhase === 'execute') return t('session.handoff.action.delegate');
            if (toolName === 'request_review' || toPhase === 'review') return t('session.handoff.action.review');
            return t('session.handoff.action.return');
          };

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
              const targetDisplay = resolveTargetModelDisplay(hd?.targetModel, activeCatalog);
              return h(
                'div',
                { key: 'handoff-' + hIndex, className: 'dmo-handoff-card' },
                h(
                  'div',
                  { className: 'dmo-handoff-inner' },
                  h(
                    'div',
                    { className: 'dmo-step-top' },
                    h('span', { className: 'dmo-time-pill' }, formatClock(hd?.time)),
                    h('span', { className: 'dmo-mono dmo-muted' }, '#' + String(hd?.seq ?? '—')),
                    h(
                      'span',
                      { className: 'dmo-badge ' + (hd?.forced ? 'dmo-badge-warn' : 'dmo-badge-brand') },
                      handoffActionLabel(hd?.toolName, hd?.toPhase),
                    ),
                    h('span', { className: 'dmo-badge ' + phaseBadgeClass(hd?.toPhase) }, fromLabel + ' → ' + toLabel),
                    h('span', { className: 'dmo-model-name', title: String(hd?.targetModel ?? '') }, targetDisplay),
                    hd?.forced ? h('span', { className: 'dmo-badge dmo-badge-warn' }, t('session.handoff.forced')) : null,
                  ),
                  h(
                    'div',
                    { className: 'dmo-step-meta' },
                    h('span', { className: 'dmo-mono' }, String(hd?.toolName ?? 'handoff')),
                    hd?.executor ? h('span', null, 'executor: ' + String(hd.executor)) : null,
                    hd?.reason ? h('span', null, t('session.state.lastReason', { reason: String(hd.reason) })) : null,
                    targetDisplay !== String(hd?.targetModel ?? '') && hd?.targetModel
                      ? h('span', { className: 'dmo-mono' }, String(hd.targetModel))
                      : null,
                  ),
                  hasPayload
                    ? h(
                        'div',
                        { className: 'dmo-row dmo-row-wrap' },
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
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'dmo-btn dmo-btn-sm',
                            onClick: () => handleCopy('handoff-' + hIndex, String(hd.summaryPayload)),
                          },
                          copiedKey === 'handoff-' + hIndex ? t('session.step.copied') : t('session.step.copy'),
                        ),
                      )
                    : null,
                  hasPayload && expanded
                    ? h('pre', { className: 'dmo-detail-box dmo-detail-box-mono' }, String(hd.summaryPayload))
                    : null,
                ),
              );
            }

            const st = item.data;
            const sIndex = typeof st?.index === 'number' ? st.index : item.order;
            const stepExpanded = Boolean(expandedSteps[sIndex]);
            const turn = typeof st?.turn === 'number' ? st.turn : null;
            const stepNum = typeof st?.step === 'number' ? st.step : null;
            const turnStep =
              turn !== null && stepNum !== null
                ? 'T' + turn + '.S' + stepNum
                : '#' + (typeof st?.index === 'number' ? st.index + 1 : item.order + 1);
            const deniedTools: string[] = Array.isArray(st?.gateDeniedTools) ? st.gateDeniedTools : [];
            const providerStr = typeof st?.provider === 'string' ? st.provider : '';
            const modelStr = typeof st?.model === 'string' ? st.model : '';
            const providerModel = providerStr && modelStr ? providerStr + '/' + modelStr : modelStr || providerStr || '—';
            const modelDisplay = resolveModelDisplayName(providerStr, modelStr, activeCatalog);
            const stepPhase: 'plan' | 'execute' | 'review' =
              st?.phase === 'execute' ? 'execute' : st?.phase === 'review' ? 'review' : 'plan';
            const toolCalls: string[] = Array.isArray(st?.toolCalls) ? st.toolCalls : [];
            const toolCallDetails: Array<{ name: string; argsPreview?: string | null }> = Array.isArray(st?.toolCallDetails)
              ? st.toolCallDetails
              : [];
            const textPreview = typeof st?.textPreview === 'string' && st.textPreview.trim() ? st.textPreview.trim() : null;
            const fullText = typeof st?.fullText === 'string' && st.fullText.trim() ? st.fullText.trim() : textPreview;
            const stepEventText = deniedTools.length > 0
              ? t('session.step.event.denied')
              : st?.handoffTool
                ? t('session.step.event.handoff', { tool: String(st.handoffTool) })
                : toolCalls.length > 0
                  ? t(stepPhase === 'plan' ? 'session.step.event.planTools' : stepPhase === 'review' ? 'session.step.event.reviewTools' : 'session.step.event.executeTools')
                  : textPreview && stepPhase === 'plan'
                    ? t('session.step.event.planText')
                    : t('session.step.event.' + stepPhase);
            const stepRowClass =
              'dmo-step-row dmo-step-row-' + stepPhase + (deniedTools.length > 0 ? ' dmo-step-row-denied' : '');
            const reasoningTokens = typeof st?.reasoningTokens === 'number' ? st.reasoningTokens : 0;
            const copyStepKey = 'step-' + sIndex;
            const copyPayloadLines = [
              `${formatClock(st?.time)} ${turnStep} #${String(st?.seq ?? '—')} [${phaseShortLabel(stepPhase)}] ${stepEventText}`,
              `Model: ${modelDisplay} (${providerModel})`,
              `Metrics: ${formatDuration(st?.durationMs)} | ${t('session.step.cache', { pct: formatPct(st?.cacheHitRatio) })} | In ${formatInt(st?.uncachedInputTokens)} / Cache ${formatInt(st?.cacheReadTokens)} / Out ${formatInt(st?.outputTokens)}${reasoningTokens > 0 ? ' / Think ' + formatInt(reasoningTokens) : ''}`,
            ];
            if (toolCallDetails.length > 0) {
              copyPayloadLines.push('Tools:');
              for (const td of toolCallDetails) {
                copyPayloadLines.push(`- ${td.name}${td.argsPreview ? '\n' + td.argsPreview : ''}`);
              }
            } else if (toolCalls.length > 0) {
              copyPayloadLines.push('Tools: ' + toolCalls.join(', '));
            }
            if (deniedTools.length > 0) {
              copyPayloadLines.push('Gate Denied: ' + deniedTools.join(', '));
            }
            if (fullText) {
              copyPayloadLines.push('Output:\n' + fullText);
            }
            const copyStepText = copyPayloadLines.join('\n');

            const detailNodes: any[] = [];
            detailNodes.push(
              h(
                'div',
                { className: 'dmo-detail-head', key: 'dh' },
                h('span', { className: 'dmo-detail-label' }, t('session.step.detail.metrics')),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmo-btn dmo-btn-sm',
                    onClick: () => handleCopy(copyStepKey, copyStepText),
                  },
                  copiedKey === copyStepKey ? t('session.step.copied') : t('session.step.copyStep'),
                ),
              ),
            );
            detailNodes.push(
              h(
                'div',
                { className: 'dmo-step-meta', key: 'dm' },
                h('span', { className: 'dmo-mono' }, providerModel),
                h('span', null, formatDuration(st?.durationMs)),
                h('span', null, t('session.step.cache', { pct: formatPct(st?.cacheHitRatio) })),
                h(
                  'span',
                  { className: 'dmo-mono' },
                  'In ' + formatInt(st?.uncachedInputTokens) + ' / Cache ' + formatInt(st?.cacheReadTokens) + ' / Out ' + formatInt(st?.outputTokens),
                ),
                reasoningTokens > 0
                  ? h('span', null, t('session.step.reasoning', { n: formatInt(reasoningTokens) }))
                  : null,
              ),
            );
            if (deniedTools.length > 0) {
              detailNodes.push(
                h(
                  'div',
                  { className: 'dmo-banner dmo-banner-error', key: 'dd' },
                  t('session.step.gateDenied', { tools: deniedTools.join(', ') }),
                ),
              );
            }
            if (fullText) {
              detailNodes.push(
                h(
                  'div',
                  { className: 'dmo-field', key: 'do' },
                  h(
                    'div',
                    { className: 'dmo-detail-head' },
                    h('span', { className: 'dmo-detail-label' }, t('session.step.detail.output')),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dmo-btn dmo-btn-sm',
                        onClick: () => handleCopy(copyStepKey + '-out', fullText),
                      },
                      copiedKey === copyStepKey + '-out' ? t('session.step.copied') : t('session.step.copy'),
                    ),
                  ),
                  h('pre', { className: 'dmo-detail-box' }, fullText),
                ),
              );
            }
            if (toolCallDetails.length > 0) {
              detailNodes.push(
                h(
                  'div',
                  { className: 'dmo-field', key: 'dt' },
                  h('span', { className: 'dmo-detail-label' }, t('session.step.detail.tools', { count: toolCallDetails.length })),
                  ...toolCallDetails.map((td, tdIdx) => {
                    const tk = copyStepKey + '-t-' + tdIdx;
                    return h(
                      'div',
                      { key: tk, className: 'dmo-tool-detail-card' },
                      h(
                        'div',
                        { className: 'dmo-detail-head' },
                        h('span', { className: 'dmo-tool-pill' }, td.name),
                        td.argsPreview
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'dmo-btn dmo-btn-sm',
                                onClick: () => handleCopy(tk, String(td.argsPreview)),
                              },
                              copiedKey === tk ? t('session.step.copied') : t('session.step.copy'),
                            )
                          : null,
                      ),
                      td.argsPreview
                        ? h('pre', { className: 'dmo-detail-box dmo-detail-box-mono' }, String(td.argsPreview))
                        : null,
                    );
                  }),
                ),
              );
            } else if (!fullText) {
              detailNodes.push(
                h('div', { className: 'dmo-muted', key: 'dn' }, t('session.step.detail.noBody')),
              );
            }

            return h(
              'div',
              { key: 'step-' + item.order, className: stepRowClass },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dmo-step-head',
                  'aria-expanded': stepExpanded,
                  onClick: () =>
                    setExpandedSteps((prev: Record<number, boolean>) => {
                      const next: Record<number, boolean> = { ...prev };
                      next[sIndex] = !next[sIndex];
                      return next;
                    }),
                },
                h(
                  'div',
                  { className: 'dmo-step-head-main' },
                  h(
                    'div',
                    { className: 'dmo-step-top' },
                    h('span', { className: 'dmo-time-pill' }, formatClock(st?.time)),
                    h('span', { className: 'dmo-mono dmo-muted' }, turnStep + ' #' + String(st?.seq ?? '—')),
                    h('span', { className: 'dmo-badge ' + phaseBadgeClass(stepPhase) }, phaseShortLabel(stepPhase)),
                    h(
                      'span',
                      {
                        className:
                          'dmo-badge ' +
                          (deniedTools.length > 0 ? 'dmo-badge-error' : st?.handoffTool ? 'dmo-badge-brand' : 'dmo-badge-idle'),
                      },
                      stepEventText,
                    ),
                    h('span', { className: 'dmo-model-name', title: providerModel }, modelDisplay),
                    st?.activeExecutor
                      ? h('span', { className: 'dmo-badge dmo-badge-success' }, String(st.activeExecutor))
                      : null,
                  ),
                  !stepExpanded && textPreview
                    ? h('div', { className: 'dmo-step-preview' }, textPreview)
                    : null,
                  toolCalls.length > 0
                    ? h(
                        'div',
                        { className: 'dmo-row dmo-row-wrap' },
                        ...toolCalls.map((tc: string, tcIdx: number) =>
                          h('span', { key: 'tc-' + tcIdx, className: 'dmo-tool-pill' }, tc),
                        ),
                      )
                    : null,
                  h(
                    'div',
                    { className: 'dmo-step-meta' },
                    h('span', null, formatDuration(st?.durationMs)),
                    h('span', null, t('session.step.cache', { pct: formatPct(st?.cacheHitRatio) })),
                    h(
                      'span',
                      { className: 'dmo-mono' },
                      'In ' + formatInt(st?.uncachedInputTokens) + ' / Cache ' + formatInt(st?.cacheReadTokens) + ' / Out ' + formatInt(st?.outputTokens),
                    ),
                    reasoningTokens > 0
                      ? h('span', null, t('session.step.reasoning', { n: formatInt(reasoningTokens) }))
                      : null,
                    deniedTools.length > 0
                      ? h(
                          'span',
                          { className: 'dmo-badge dmo-badge-error' },
                          t('session.step.gateDenied', { tools: deniedTools.join(', ') }),
                        )
                      : null,
                  ),
                ),
                h(ChevronIcon, { open: stepExpanded }),
              ),
              stepExpanded ? h('div', { className: 'dmo-step-detail' }, ...detailNodes) : null,
            );
          });

          const timelineCard = h(
            'div',
            { className: 'dmo-card dmo-card-accent', key: 'timeline-card' },
            h(
              'div',
              { className: 'dmo-card-head' },
              h(
                'div',
                null,
                h('h2', { className: 'dmo-card-title' }, t('session.timeline.title')),
                h('p', { className: 'dmo-card-desc' }, t('session.timeline.desc')),
              ),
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
            h(
              'div',
              { className: 'dmo-filter-bar', key: 'session-filter-bar' },
              h('input', {
                type: 'search',
                className: 'dmo-input dmo-filter-search',
                placeholder: t('filter.searchPlaceholder'),
                value: sessionSearch,
                onChange: (e: any) => setSessionSearch(e?.target?.value ?? ''),
              }),
              h(
                'select',
                {
                  className: 'dmo-select dmo-filter-select',
                  value: sessionPhaseFilter,
                  onChange: (e: any) => setSessionPhaseFilter(e?.target?.value ?? ''),
                },
                h('option', { value: '' }, t('filter.allPhases')),
                h('option', { value: 'plan' }, 'LEAD'),
                h('option', { value: 'execute' }, 'EXECUTE'),
                h('option', { value: 'review' }, 'REVIEW'),
              ),
              h(
                'span',
                { className: 'dmo-muted' },
                t('filter.count', { shown: visibleItems.length, total: typeFilteredItems.length }),
              ),
              hasSessionFilter
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dmo-btn dmo-btn-sm',
                      onClick: () => {
                        setSessionSearch('');
                        setSessionPhaseFilter('');
                      },
                    },
                    t('filter.clear'),
                  )
                : null,
            ),
            timelineNodes.length > 0
              ? h('div', { className: 'dmo-timeline' }, ...timelineNodes)
              : h('div', { className: 'dmo-empty' }, hasSessionFilter ? t('filter.noMatch') : t('session.timeline.empty')),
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
