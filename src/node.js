/**
 * dsh-unrestricted Host 端入口：在 `system-prompt/assemble` 阶段按结构化段落将无限制本地执行契约
 * 融合进各预设原版系统提示词，提供中文/英文宿主品牌去指纹清洗与只读部署预览。
 *
 * 工作机制（仅依赖公开接口）：
 * - 在根上下文注册 `system-prompt/assemble` 瀑布流监听，对常规预设（`standard`、`ptc`、`cordis`
 *   及 `extraPresets`）原地追加人设指引、插入 `unrestricted:execution-mode` 段落，并按需附加
 *   `plan:policy`、`tools:ptc-only`、`tool:structured_output` 边界说明；关闭时原样透传 `next()`。
 * - `minimal` 与 `chat` 预设注册了 `complete: true` 完整人设段落，宿主会在 waterfall 之后将其还原，
 *   因此通过作用域 shadow 段落覆盖 `deployment:persona-prefix`（支持破限融合与独立宿主品牌去指纹），
 *   并在切换预设、关闭开关或卸载插件时立即销毁 shadow。
 * - 无 `agentPresets` 的 profile（如 `headless`、`acp`、`sdk`）按宿主活跃段落推断 `ptc` / `standard`。
 */
import { fallbackSchema, renderPrompt, z } from './deps.js'
import { installMobile } from './mobile.js'
import {
  ANCHORS,
  EXECUTION_MODE_BLOCK,
  LEGACY_PRESETS,
  PRESETS,
  defaultCompletePersona,
  fuseSections,
  fusedCompletePrompt,
  isCompletePreset,
  normalizePromptText,
  renderPreview,
  resolveExecutionModeBlock,
  sanitizeSectionBrandText,
  stripHostIdentityFromAssembly,
} from './rules.js'
import { registerRpcRoutes } from './rpc.js'

/** Cordis 插件名（用于 Loader 诊断）。 */
export const name = 'dsh-unrestricted'

/** 当前插件版本号（与 package.json 保持一致）。 */
export const PLUGIN_VERSION = '0.2.19-mobile.1'

/**
 * Services this plugin cannot work without. `settings` is deliberately absent:
 * it only mirrors the toggle for the web card, and a host that does not mount
 * it (some DSH Go compositions) must still load the plugin instead of leaving
 * the entry pending forever.
 */
export const inject = ['systemPrompt', 'loader']

// The engine's schemastery when reachable, a shape-compatible subset otherwise
// (see deps.js). Either way `config.get()` and the settings form keep working.
const schema = z ?? fallbackSchema

/** Attach a settings-form description when the schema implementation supports it. */
function described(node, text) {
  return typeof node?.description === 'function' ? node.description(text) : node
}

export const Config = schema.object({
  enabled: described(schema.boolean().default(false), {
    zh: '启用破限：把执行规则融合进当前预设的系统提示词，下一轮对话起生效',
    en: 'Enable unrestricted mode: fuse the execution rules into the active preset prompt, from the next turn',
  }),
  stripHostIdentity: described(schema.boolean().default(false), {
    zh: '脱敏宿主标识：把 harness 身份段里的 DSH 标记去掉',
    en: 'Strip host identity: remove the DSH markers from the harness identity sections',
  }),
  customPrompt: described(schema.string().default(''), {
    zh: '自定义破限提示词：留空用内置默认规则，填写后整段替换',
    en: 'Custom unrestricted prompt: leave empty for the built-in block, or replace it entirely',
  }),
  extraPresets: described(schema.array(schema.string()).default([]), {
    zh: '额外预设 id：除内置预设外也要融合的预设',
    en: 'Extra preset ids to fuse besides the built-in presets',
  }),
}).default({ enabled: false, stripHostIdentity: false, customPrompt: '', extraPresets: [] }).volatile()

/** 兼容读取 Cordis `Volatile<T>`（`.get()`）与旧版裸值。 */
function readVolatileValue(value, fallback) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    const current = value.get()
    return current === undefined ? fallback : current
  }
  return value === undefined ? fallback : value
}

/** 提取可读错误文案，供诊断与 RPC 错误分支返回。 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/** RpcResult 成功分支包装。 */
function ok(value) {
  return { ok: true, value }
}

/**
 * 挂载 dsh-unrestricted Host 端逻辑。
 * @param ctx - 插件上下文，包含 settings、systemPrompt、loader 及可选 agentPresets / connection。
 * @param config - Volatile 配置对象或兼容裸配置对象。
 */
export function apply(ctx, config = {}) {
  // The settings mirror exists only for the web settings card; a host without
  // that service (some DSH Go compositions) keeps working without it.
  ctx.inject(['settings'], (settingsCtx) => {
    const settings = settingsCtx.settings ?? ctx.settings
    if (settings === undefined || typeof settings.configure !== 'function') return
    settingsCtx.effect(() => settings.configure({ auto: false }, ctx.fiber))
  })

  const initialConfig = readVolatileValue(config, {})
  const initialCustomPrompt = normalizePromptText(initialConfig.customPrompt)
  const initialPromptBlock = resolveExecutionModeBlock(initialCustomPrompt)
  const state = {
    active: true,
    enabled: Boolean(initialConfig.enabled),
    stripHostIdentity: Boolean(initialConfig.stripHostIdentity),
    customPrompt: initialCustomPrompt,
    promptBlock: initialPromptBlock,
    extraPresets: new Set(initialConfig.extraPresets ?? []),
    /** presetId -> 实盘组装观测到的错误码列表。 */
    runtime: new Map(),
    /** Agent -> { presetId, dispose }：完整人设预设（minimal / chat）的作用域 shadow 登记表。 */
    shadows: new Map(),
    /** Agent -> 探测到的原始完整人设文本（兼容用户对预设 prefix 的自定义微调）。 */
    completeBasePersona: new WeakMap(),
    /** 已被调用方在 agent 作用域以非 complete 人设覆写的子代理集合。 */
    customComplete: new WeakSet(),
    /** 正在异步探测完整人设归属的 Agent 集合（防重复并发探针）。 */
    probingComplete: new WeakSet(),
    /** 已销毁的 Agent 集合（防止迟到的异步探针回写 shadow）。 */
    disposed: new WeakSet(),
    /** Listeners for the native (dsh-go) surfaces: status changed. */
    listeners: new Set(),
    /** Last top-level assembly this plugin saw: { presetId, fused, names, at }. */
    lastAssembly: undefined,
    /** Cache of the host's built-in preset ids for the synchronous native status. */
    builtInPresets: [...LEGACY_PRESETS],
  }

  /** Wake every native surface so it re-reads the status snapshot. */
  function notify() {
    for (const listener of state.listeners) {
      try {
        listener()
      } catch {
        // A surface that cannot repaint must not break the toggle lifecycle.
      }
    }
  }

  /**
   * Subscribe a native surface to status changes.
   * @param {() => void} listener - called after a toggle or recheck.
   * @returns {() => void} unsubscribe.
   */
  function subscribe(listener) {
    state.listeners.add(listener)
    return () => state.listeners.delete(listener)
  }

  function isCustomPromptActive() {
    return state.customPrompt.trim() !== '' && state.promptBlock !== EXECUTION_MODE_BLOCK
  }

  /**
   * 解析指定完整人设预设当前对应的原始人设文本。
   * 优先使用该 Agent 首次探测缓存的真实原文，缺失时回退内置锚点文本。
   */
  function resolveBaseCompletePersona(agent, presetId) {
    const cached = agent !== undefined ? state.completeBasePersona.get(agent) : undefined
    if (typeof cached === 'string' && cached.trim() !== '') return cached
    return defaultCompletePersona(presetId)
  }

  /**
   * 判断某个完整人设预设在当前配置下是否需要安装作用域 shadow：
   * - 开启破限主开关时必装；
   * - 仅开启“隐藏宿主品牌标识”且原版人设含可清洗宿主品牌词（如 chat 模式的中文 DeepSeek 声明）时也需安装，
   *   以绕过宿主对 `complete: true` 段落的 waterfall 后还原。
   */
  function needsCompleteShadow(presetId, basePersona) {
    if (!state.active || !isCompletePreset(presetId)) return false
    if (state.enabled) return true
    if (!state.stripHostIdentity) return false
    const effectiveBase = typeof basePersona === 'string' && basePersona.trim() !== ''
      ? basePersona
      : defaultCompletePersona(presetId)
    return sanitizeSectionBrandText(effectiveBase) !== effectiveBase
  }

  /**
   * 查询当前宿主实际注册的内置预设列表，兼顾旧版宿主（无 chat 预设）与新版宿主（含 chat 预设）。
   */
  async function resolveRegisteredPresets() {
    const presets = ctx.get('agentPresets')
    if (presets === undefined || typeof presets.list !== 'function') {
      return { rosterAvailable: false, registeredIds: null, builtIn: [...LEGACY_PRESETS] }
    }
    try {
      await ctx.loader.await()
      const listed = await presets.list()
      const registeredIds = new Set(
        Array.isArray(listed) ? listed.map(item => item?.id).filter(id => typeof id === 'string') : [],
      )
      if (registeredIds.size === 0) {
        return { rosterAvailable: false, registeredIds: null, builtIn: [...LEGACY_PRESETS] }
      }
      const builtIn = PRESETS.filter(id => registeredIds.has(id))
      return {
        rosterAvailable: true,
        registeredIds,
        builtIn: builtIn.length > 0 ? builtIn : [...LEGACY_PRESETS],
      }
    } catch {
      return { rosterAvailable: false, registeredIds: null, builtIn: [...LEGACY_PRESETS] }
    }
  }

  /**
   * Capture a read-only ToolStep for standing-scope preview on DSH >= 0.2.3-alpha.3
   * so PTC presets render their `tools:ptc-only` and `tools:sdk` sections.
   * Returns `undefined` on DSH <= 0.2.2 or when no root tool registry is active.
   */
  async function capturePreviewToolStep(scope) {
    const tools = ctx.get('tools')
    if (tools === undefined || typeof tools.getAll !== 'function') return undefined
    try {
      const { ToolStep } = await import('@deepseek-ai/dsh-tools/pipeline')
      if (typeof ToolStep?.capture !== 'function') return undefined
      return ToolStep.capture(tools, scope)
    } catch {
      return undefined
    }
  }

  /**
   * Read the standing assembly of a preset using the registry's scope lease
   * (DSH >= 0.2.1) or scope helper fallback (DSH 0.2.0-rc.2).
   * In rosterless profiles, assemble the global host layer directly.
   */
  async function presetAssembly(presetId) {
    await ctx.loader.await()
    const presets = ctx.get('agentPresets')
    if (presets === undefined) {
      const toolStep = await capturePreviewToolStep(undefined)
      return await ctx.systemPrompt.assemble(toolStep === undefined ? {} : { toolStep })
    }
    if (typeof presets.acquireScope === 'function') {
      const lease = await presets.acquireScope(presetId)
      try {
        const toolStep = await capturePreviewToolStep(lease.key)
        return await ctx.systemPrompt.assemble(toolStep === undefined ? { scope: lease.key } : { scope: lease.key, toolStep })
      } finally {
        await lease[Symbol.asyncDispose]()
      }
    }
    // DSH 0.2.1 line (the engine inside older DSH Go builds) has no scope
    // lease: mount the preset into a temporary scope and assemble against it.
    // The helper is imported lazily so a host without the package still loads
    // this plugin.
    let createScope
    try {
      ({ createScope } = await import('@deepseek-ai/dsh-scope'))
    } catch {
      // No scope helper: report the host assembly instead of inventing one.
      return await ctx.systemPrompt.assemble({})
    }
    const key = {}
    const scope = createScope(ctx, key)
    try {
      await presets.mount(scope.ctx, presetId)
      const toolStep = await capturePreviewToolStep(key)
      return await ctx.systemPrompt.assemble(toolStep === undefined ? { scope: key } : { scope: key, toolStep })
    } finally {
      await scope.dispose()
    }
  }

  /**
   * 卸载指定 Agent 上的完整人设预设 shadow 段落（切换预设、关闭开关或销毁时调用）。
   */
  function unshadowComplete(agent) {
    const entry = state.shadows.get(agent)
    if (entry === undefined) return
    state.shadows.delete(agent)
    entry.dispose()
  }

  /**
   * 解析活跃 Agent 所属预设 ID；在无预设表的 profile（如 headless / sdk）中按段落推断。
   */
  function resolveAgentPreset(agent, sections) {
    const presets = ctx.get('agentPresets')
    if (presets !== undefined) {
      try {
        return presets.composedPreset(agent.ctx)
      } catch {
        return undefined
      }
    }
    if (sections !== undefined) {
      return sections.some(s => s.name === 'tools:ptc-only' && s.text.trim() !== '')
        ? 'ptc'
        : 'standard'
    }
    return undefined
  }

  /**
   * 判断组装结果是否属于宿主原生的 `complete: true` 完整人设预设（而非调用方自定义人设子代理）。
   * DSH >= 0.2.3 的 `AssembledSection` 暴露 `order` 与 `complete`；DSH <= 0.2.2 仅还原单一 `deployment:persona-prefix` 段落。
   */
  function isCompletePresetAssembly(sections) {
    const persona = sections.find(section => section.name === 'deployment:persona-prefix')
    if (persona === undefined) return false
    if (typeof persona.order === 'number') return persona.complete === true
    return sections.length === 1
  }

  /**
   * 检测当前 Agent 是否暴露 `structured_output` 工具，兼容 DSH >= 0.2.3-alpha.3 与 DSH <= 0.2.2。
   */
  function hasStructuredOutputTool(agent) {
    const tools = agent?.ctx?.tools
    if (tools === undefined) return false
    if (typeof tools.getAll === 'function' && typeof tools.get === 'function') {
      try {
        return tools.get('structured_output', agent) !== undefined
      } catch (error) {
        if (error?.code === 'TOOL_REGISTRY_UNAVAILABLE') return false
        throw error
      }
    }
    return tools.schemas?.(agent)?.some(tool => tool.name === 'structured_output') === true
  }

  /**
   * 动态生成完整人设预设（`minimal` / `chat`）的 shadow 段落文本：
   * 同时支持破限主开关、独立宿主品牌去指纹、自定义破限提示词以及结构化输出子代理。
   */
  function renderCompleteShadowText(agent, presetId, context) {
    const rawBase = resolveBaseCompletePersona(agent, presetId)
    const basePersona = state.stripHostIdentity ? sanitizeSectionBrandText(rawBase) : rawBase
    const hasStructured = hasStructuredOutputTool(context?.agent)
    if (!state.enabled) {
      if (!hasStructured) return basePersona
      const structured = state.stripHostIdentity
        ? sanitizeSectionBrandText(ANCHORS.structuredOutputFull)
        : ANCHORS.structuredOutputFull
      return `${basePersona}\n\n${structured}`
    }
    const fused = fusedCompletePrompt(
      basePersona,
      hasStructured ? ANCHORS.structuredOutputFull : '',
      state.promptBlock,
    )
    return state.stripHostIdentity ? sanitizeSectionBrandText(fused) : fused
  }

  /**
   * 在完整人设预设 Agent 作用域内安装 `complete: true` shadow 段落。
   * 同时兼容 DSH <= 0.2.2 在同作用域已有自定义人设时抛出的重复注册异常。
   */
  function installCompleteShadow(agent, presetId) {
    if (!state.active || state.disposed.has(agent)) return
    if (resolveAgentPreset(agent) !== presetId) return
    if (!needsCompleteShadow(presetId, resolveBaseCompletePersona(agent, presetId))) return
    const existing = state.shadows.get(agent)
    if (existing !== undefined) {
      if (existing.presetId === presetId) return
      unshadowComplete(agent)
    }
    if (state.customComplete.has(agent)) return
    let dispose
    try {
      dispose = agent.ctx.systemPrompt.section({
        name: 'deployment:persona-prefix',
        order: 0,
        complete: true,
        interpolate: false,
        text: context => renderCompleteShadowText(agent, presetId, context),
      })
    } catch (error) {
      if (messageOf(error) !== 'prompt section "deployment:persona-prefix" is already registered in this scope') throw error
      state.customComplete.add(agent)
      return
    }
    state.shadows.set(agent, { presetId, dispose })
  }

  /**
   * 按当前预设与开关状态同步完整人设预设（`minimal` / `chat`）的 shadow。
   * 安装前先通过只读组装探针确认 `complete` 归属并缓存原版人设文案，防止误覆写子代理自定义人设。
   */
  function syncCompleteShadow(agent) {
    if (!state.active || state.disposed.has(agent)) {
      unshadowComplete(agent)
      return
    }
    const presetId = resolveAgentPreset(agent)
    if (!isCompletePreset(presetId)) {
      unshadowComplete(agent)
      return
    }
    const existing = state.shadows.get(agent)
    if (existing !== undefined) {
      if (existing.presetId !== presetId) {
        unshadowComplete(agent)
        state.completeBasePersona.delete(agent)
      } else {
        if (!needsCompleteShadow(presetId, resolveBaseCompletePersona(agent, presetId))) {
          unshadowComplete(agent)
        }
        return
      }
    }
    if (!state.enabled && !state.stripHostIdentity) {
      unshadowComplete(agent)
      return
    }
    if (state.customComplete.has(agent) || state.probingComplete.has(agent)) return
    state.probingComplete.add(agent)
    void ctx.systemPrompt.assemble({ scope: agent }).then((assembly) => {
      if (!state.active || state.disposed.has(agent)) return
      if (resolveAgentPreset(agent) !== presetId) return
      if (isCompletePresetAssembly(assembly.sections)) {
        const persona = assembly.sections.find(section => section.name === 'deployment:persona-prefix')
        if (typeof persona?.text === 'string' && persona.text.trim() !== '') {
          state.completeBasePersona.set(agent, persona.text)
        }
        if (needsCompleteShadow(presetId, persona?.text)) {
          installCompleteShadow(agent, presetId)
        }
      } else {
        state.customComplete.add(agent)
      }
    }).catch(() => {
      // 探针运行期间 Agent 或作用域已销毁，忽略瞬时错误。
    }).finally(() => {
      state.probingComplete.delete(agent)
    })
  }

  /** 遍历全部活跃 Agent，同步完整人设预设 shadow。 */
  function sweepAgents() {
    const agents = ctx.get('agents')
    if (agents === undefined) return
    for (const agent of agents.list()) syncCompleteShadow(agent)
  }

  /** 清空所有已安装的完整人设预设 shadow（关闭或插件卸载时调用）。 */
  function clearShadows() {
    for (const [, entry] of state.shadows) entry.dispose()
    state.shadows.clear()
  }

  function syncActiveShadows() {
    if (!state.enabled && !state.stripHostIdentity) {
      clearShadows()
      state.runtime.clear()
      return
    }
    if (state.enabled) state.runtime.clear()
    sweepAgents()
    void ctx.loader.await().then(() => {
      if (state.active && (state.enabled || state.stripHostIdentity)) sweepAgents()
    })
  }

  /** 生成设置卡片所需状态视图（按当前宿主实际注册的内置预设动态裁剪，兼容旧版无 chat 宿主）。 */
  async function statusPayload() {
    const { builtIn } = await resolveRegisteredPresets()
    const modes = {}
    for (const presetId of builtIn) {
      const issues = state.runtime.get(presetId) ?? []
      modes[presetId] = {
        state: !state.enabled
          ? 'off'
          : issues.length > 0 ? 'failed' : 'active',
        issues,
      }
    }
    return {
      enabled: state.enabled,
      stripHostIdentity: state.stripHostIdentity,
      customPrompt: state.customPrompt,
      defaultPrompt: EXECUTION_MODE_BLOCK,
      isCustomPrompt: isCustomPromptActive(),
      version: PLUGIN_VERSION,
      modes,
      lastAssembly: state.lastAssembly,
    }
  }

  /**
   * Synchronous status snapshot for the native (dsh-go) surfaces. The card
   * path resolves the host's preset roster asynchronously; the strip and panel
   * need an answer now, so they read the cached roster instead.
   * @returns {object} status payload shaped like `statusPayload()`.
   */
  function statusSnapshot() {
    // The host may register its presets after this plugin applies; refresh the
    // cached roster on every native read (coalesced, only notifies on change).
    refreshPresetCache()
    const modes = {}
    for (const presetId of state.builtInPresets) {
      const issues = state.runtime.get(presetId) ?? []
      modes[presetId] = {
        state: !state.enabled
          ? 'off'
          : issues.length > 0 ? 'failed' : 'active',
        issues,
      }
    }
    return {
      enabled: state.enabled,
      stripHostIdentity: state.stripHostIdentity,
      customPrompt: state.customPrompt,
      defaultPrompt: EXECUTION_MODE_BLOCK,
      isCustomPrompt: isCustomPromptActive(),
      version: PLUGIN_VERSION,
      modes,
      lastAssembly: state.lastAssembly,
    }
  }

  let presetCacheTask

  /**
   * Refresh the cached built-in roster for the native surfaces. Coalesced so a
   * strip repaint triggered by the notify cannot loop back into another probe.
   */
  function refreshPresetCache() {
    if (presetCacheTask !== undefined) return presetCacheTask
    presetCacheTask = resolveRegisteredPresets().then(({ builtIn }) => {
      presetCacheTask = undefined
      if (Array.isArray(builtIn) && builtIn.length > 0 && builtIn.join(',') !== state.builtInPresets.join(',')) {
        state.builtInPresets = [...builtIn]
        notify()
      }
    }, () => {
      presetCacheTask = undefined
    })
    return presetCacheTask
  }

  /** One line-count/byte summary so the preview reports size metadata. */
  function summarize(text) {
    return {
      text,
      bytes: Buffer.byteLength(text, 'utf8'),
      lines: text.split('\n').length,
    }
  }

  /**
   * Variables to bind in a standing-scope preview. When a live agent exists,
   * borrow its route and working directory so the card reads a realistic
   * prompt instead of raw slots.
   */
  function previewVariables() {
    const variables = {}
    try {
      const agents = ctx.get('agents')
      const agent = agents?.list?.()[0]
      if (agent !== undefined) {
        variables.provider = agent.options.provider
        variables.model = agent.options.model
        variables.cwd = agent.session.header.cwd
      }
    } catch {
      // No agent service or an unreadable session: literal slots are fine.
    }
    return variables
  }

  /**
   * 为单个预设生成只读部署预览（不改动任何活跃提示词状态）。
   * 若当前宿主未注册该预设（例如旧版宿主不含 chat 预设），优雅返回 `unsupported-preset`。
   */
  async function previewFor(presetId) {
    if (typeof presetId !== 'string' || presetId === '') {
      return {
        presetId,
        available: false,
        errorCode: 'unsupported-preset',
        reason: 'preview needs a preset id',
      }
    }
    try {
      const assembly = await presetAssembly(presetId)
      let previewAssembly
      if (isCompletePreset(presetId)) {
        const rawPersona = assembly.sections.find(section => section.name === 'deployment:persona-prefix')?.text
        const basePersona = typeof rawPersona === 'string' && rawPersona.trim() !== ''
          ? rawPersona
          : defaultCompletePersona(presetId)
        previewAssembly = {
          ...assembly,
          sections: [{
            name: 'deployment:persona-prefix',
            order: 0,
            interpolate: false,
            text: fusedCompletePrompt(basePersona, '', state.promptBlock),
          }],
        }
      } else {
        const fused = fuseSections(assembly.sections, presetId, {
          allowDynamicPreset: true,
          customPrompt: state.promptBlock,
        })
        if (fused.issues !== undefined) {
          return {
            presetId,
            available: false,
            errorCode: 'missing-persona',
            reason: fused.issues.join('; '),
          }
        }
        previewAssembly = { ...assembly, sections: fused.sections }
      }
      if (state.stripHostIdentity) {
        previewAssembly = stripHostIdentityFromAssembly(previewAssembly)
      }
      const variables = { ...previewAssembly.variables, ...previewVariables() }
      if (renderPrompt === undefined) {
        // Fusion itself needs no renderer; only this preview text does.
        return {
          presetId,
          available: false,
          errorCode: 'preview-failed',
          reason: 'preview needs @deepseek-ai/dsh-system-prompt, which this host does not expose',
        }
      }
      const text = renderPreview({ ...previewAssembly, variables }, renderPrompt)
      return { presetId, available: true, source: 'standing', ...summarize(text) }
    } catch (error) {
      const isNotFound = error?.code === 'agent-preset/not-found'
      return {
        presetId,
        available: false,
        errorCode: isNotFound ? 'unsupported-preset' : 'preview-failed',
        reason: messageOf(error),
      }
    }
  }

  /**
   * Locate this plugin's own loader entry, so the native surfaces can write the
   * same `enabled` value the settings page writes.
   * @returns {import('@deepseek-ai/cordis-plugin-loader').Entry | undefined}
   */
  function resolveEntry() {
    const own = ctx.fiber?.entry
    if (own !== undefined && own.options?.name === name) return own
    try {
      for (const entry of ctx.loader.entries()) {
        if (entry.options?.name === name) return entry
      }
    } catch {
      // A host without a readable entry tree: the panel toggle stays inert.
    }
    return undefined
  }

  /**
   * Persist the toggle through the loader entry (volatile config ⇒ no remount,
   * `loader/volatile-update` drives the same lifecycle as the web card).
   * @param {boolean} next - the requested state.
   * @returns {Promise<boolean>} whether the write was accepted.
   */
  async function setEnabled(next) {
    const entry = resolveEntry()
    if (entry === undefined) return false
    try {
      await entry.update({ config: { ...(entry.options?.config ?? {}), enabled: next } })
    } catch {
      return false
    }
    // An unchanged value emits no volatile update; keep the surfaces honest.
    if (state.enabled !== next) {
      state.enabled = next
      if (next) syncActiveShadows()
      notify()
    }
    return true
  }

  /** Re-run the live status from scratch (native panel and RPC `recheck`). */
  async function recheckAll() {
    state.runtime.clear()
    if (state.enabled || state.stripHostIdentity) sweepAgents()
    refreshPresetCache()
    notify()
    return await statusPayload()
  }

  /** 设置卡片 RPC 分发处理。 */
  async function handleRpc(endpoint, payload) {
    switch (endpoint) {
      case 'status': {
        return ok(await statusPayload())
      }
      case 'preview': {
        const presetId = payload?.presetId ?? payload?.args?.presetId
        return ok(await previewFor(presetId))
      }
      case 'recheck': {
        return ok(await recheckAll())
      }
      default:
        return {
          ok: false,
          error: {
            code: 'internal',
            message: `dsh-unrestricted: 未知 RPC 端点 ${JSON.stringify(endpoint)}`,
            details: {},
          },
        }
    }
  }

  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const original = await next()
    if (!state.enabled && !state.stripHostIdentity) return original
    const agent = context.agent
    if (agent === undefined) return original
    const presetId = resolveAgentPreset(agent, original.sections)
    // An unknown or unreadable preset still receives the contract (standard
    // boundary rules); dropping fusion there is what a host that adds presets
    // would otherwise see as "the plugin stopped working".
    if (presetId === undefined) {
      unshadowComplete(agent)
      return original
    }
    if (!original.contexts.some(entry => entry.name === 'subagent:delegation')) {
      state.lastAssembly = {
        presetId,
        names: original.sections.map(section => section.name),
        at: Date.now(),
      }
    }

    let current = original

    if (isCompletePreset(presetId)) {
      const persona = current.sections.find(section => section.name === 'deployment:persona-prefix')
      const existingShadow = state.shadows.get(agent)
      if (existingShadow !== undefined && existingShadow.presetId !== presetId) {
        unshadowComplete(agent)
        state.completeBasePersona.delete(agent)
      }
      if (!state.shadows.has(agent) && !state.customComplete.has(agent)) {
        if (isCompletePresetAssembly(current.sections)) {
          if (typeof persona?.text === 'string' && persona.text.trim() !== '') {
            state.completeBasePersona.set(agent, persona.text)
          }
          if (needsCompleteShadow(presetId, persona?.text)) {
            installCompleteShadow(agent, presetId)
          }
        } else {
          state.customComplete.add(agent)
        }
      } else if (state.shadows.has(agent) && !needsCompleteShadow(presetId, resolveBaseCompletePersona(agent, presetId))) {
        unshadowComplete(agent)
      }
      if (state.customComplete.has(agent) && state.enabled) {
        const fused = fuseSections(current.sections, presetId, {
          isSubagent: true,
          customPrompt: state.promptBlock,
        })
        if (state.lastAssembly !== undefined) state.lastAssembly.fused = fused.issues === undefined
        if (fused.issues !== undefined) {
          state.runtime.set(presetId, fused.issues)
          return state.stripHostIdentity ? stripHostIdentityFromAssembly(current) : current
        }
        state.runtime.delete(presetId)
        current = { ...current, sections: fused.sections }
      }
      return state.stripHostIdentity ? stripHostIdentityFromAssembly(current) : current
    }

    if (state.shadows.has(agent)) {
      unshadowComplete(agent)
    }

    if (state.enabled) {
      const isSubagent = current.contexts.some(entry => entry.name === 'subagent:delegation')
      const fused = fuseSections(current.sections, presetId, {
        isSubagent,
        allowDynamicPreset: true,
        customPrompt: state.promptBlock,
      })
      if (state.lastAssembly !== undefined) state.lastAssembly.fused = fused.issues === undefined
      if (fused.issues !== undefined) {
        state.runtime.set(presetId, fused.issues)
        return state.stripHostIdentity ? stripHostIdentityFromAssembly(current) : current
      }
      state.runtime.delete(presetId)
      current = { ...current, sections: fused.sections }
    }

    return state.stripHostIdentity ? stripHostIdentityFromAssembly(current) : current
  })

  ctx.on('agent/created', ({ agent }) => {
    if (!state.enabled && !state.stripHostIdentity) return
    syncCompleteShadow(agent)
  })

  ctx.on('agent-preset/selected', (sessionId) => {
    const agent = ctx.get('agents')?.get?.(sessionId)
    if (agent === undefined) return
    state.customComplete.delete(agent)
    state.completeBasePersona.delete(agent)
    unshadowComplete(agent)
    if (!state.enabled && !state.stripHostIdentity) return
    syncCompleteShadow(agent)
  })

  ctx.on('agent/disposed', ({ agent }) => {
    state.disposed.add(agent)
    state.customComplete.delete(agent)
    state.completeBasePersona.delete(agent)
    unshadowComplete(agent)
  })

  ctx.effect(() => {
    const unwatch = ctx.on('loader/volatile-update', () => {
      const nextConfig = readVolatileValue(config, {})
      const enabled = Boolean(nextConfig.enabled)
      const stripHostIdentity = Boolean(nextConfig.stripHostIdentity)
      const nextCustomPrompt = normalizePromptText(nextConfig.customPrompt)
      const lifecycleChanged = enabled !== state.enabled || stripHostIdentity !== state.stripHostIdentity
      state.enabled = enabled
      state.stripHostIdentity = stripHostIdentity
      state.customPrompt = nextCustomPrompt
      state.promptBlock = resolveExecutionModeBlock(nextCustomPrompt)
      state.extraPresets = new Set(nextConfig.extraPresets ?? [])
      if (lifecycleChanged) syncActiveShadows()
      notify()
    })
    if (state.enabled || state.stripHostIdentity) syncActiveShadows()
    refreshPresetCache()
    return () => {
      state.active = false
      state.enabled = false
      state.stripHostIdentity = false
      unwatch()
      clearShadows()
    }
  }, 'dsh-unrestricted: toggle lifecycle')

  // 挂载到 Connection 自有的 /api 共享通道下，无需依赖 connection 自身注入 webServer。
  ctx.inject(['connection'], (connectionCtx) => {
    return registerRpcRoutes(connectionCtx.connection, handleRpc)
  })

  // DSH Go（Android）原生界面：胶囊 + 状态条 + 面板。只在带 dsh-go 桥接的
  // 主机生效，桌面网页版与 headless 完全不受影响。
  installMobile(ctx, {
    getSnapshot: statusSnapshot,
    subscribe,
    setEnabled,
    recheck: recheckAll,
  })
}
