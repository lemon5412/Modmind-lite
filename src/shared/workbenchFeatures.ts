export const WORKBENCH_FEATURES = [
  { id: 'renderedTesting', label: '真实界面测试' },
  { id: 'headlessTesting', label: '无头测试' },
  { id: 'imageGeneration', label: 'AI 生图' },
  { id: 'modeling', label: 'Blockbench 建模' },
  { id: 'subagents', label: '使用子代理' }
] as const

export type WorkbenchFeature = typeof WORKBENCH_FEATURES[number]['id']
export type WorkbenchFeatures = Record<Exclude<WorkbenchFeature, 'subagents'>, boolean> & { subagents?: boolean; localLauncher?: boolean }

export const DEFAULT_WORKBENCH_FEATURES: WorkbenchFeatures = { renderedTesting: true, headlessTesting: true, imageGeneration: true, modeling: true, subagents: false }

export function readWorkbenchFeatureSelection(saved: string | null): WorkbenchFeatures {
  if (saved === null) return { ...DEFAULT_WORKBENCH_FEATURES }
  try { return normalizeWorkbenchFeatures(JSON.parse(saved)) }
  catch { return { ...DEFAULT_WORKBENCH_FEATURES } }
}

export function normalizeWorkbenchFeatures(value: unknown): WorkbenchFeatures {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return Object.fromEntries(WORKBENCH_FEATURES.map(({ id }) => [id, source[id] === true])) as WorkbenchFeatures
}

export function disabledWorkbenchFeature(features: WorkbenchFeatures | undefined, action: string, input: Record<string, unknown> = {}): WorkbenchFeature | undefined {
  if (['test_matrix', 'test_minecraft', 'test_rendered'].includes(action) && ['state', 'cancel'].includes(String(input.operation))) return undefined
  if (!features) return undefined
  if (!features.subagents && ['workflow_delegate', 'modpack_delegate_module', 'modpack_module_task'].includes(action)) return 'subagents'
  if (action === 'shader_session' && ['start','reload'].includes(String(input.operation)) && !features.renderedTesting) return 'renderedTesting'
  if (['test_rendered', 'test_local_launcher'].includes(action) && !features.renderedTesting) return 'renderedTesting'
  if ((action.startsWith('blockbench_') || action.startsWith('asset_')) && !features.modeling) return 'modeling'
  if (['image_generate', 'image_perfect_pixel', 'image_remove_background'].includes(action) && !features.imageGeneration) return 'imageGeneration'
  if (action === 'test_session' && ['stop', 'state', 'capabilities', 'pause', 'takeover'].includes(String(input.operation))) return undefined
  if (action === 'test_action' && ['release', 'cancel'].includes(String(input.operation))) return undefined
  if (action === 'test_session' && ['start', 'resume'].includes(String(input.operation))) {
    if (input.mode === 'rendered' && !features.renderedTesting) return 'renderedTesting'
    if (input.mode === 'headless' && !features.headlessTesting) return 'headlessTesting'
  }
  if (action === 'test_capture' && !features.renderedTesting) return 'renderedTesting'
  if (['test_session', 'test_observe', 'test_action', 'test_scenario'].includes(action) && !features.renderedTesting && !features.headlessTesting) return 'headlessTesting'
  if (action === 'test_matrix' && (!Array.isArray(input.targets) || input.targets.some(target => target !== 'build')) && !features.headlessTesting) return 'headlessTesting'
  if (['test_minecraft', 'modpack_verify_server_join', 'modpack_run_server_scenario'].includes(action) && !features.headlessTesting) return 'headlessTesting'
  if (action === 'server_operation' && !['state', 'logs', 'stop'].includes(String(input.operation)) && !features.headlessTesting && !features.renderedTesting) return 'headlessTesting'
  return undefined
}

export function hiddenWorkbenchToolPrefixes(features?: WorkbenchFeatures): string[] {
  if (!features) return []
  return [
    ...(!features.localLauncher || !features.renderedTesting ? ['modmind_test_local_launcher'] : []),
    ...(!features.subagents ? ['modmind_workflow_delegate', 'modmind_modpack_delegate_module', 'modmind_modpack_module_task'] : []),
    ...(!features.modeling ? ['modmind_blockbench_', 'modmind_asset_'] : []),
    ...(!features.imageGeneration ? ['modmind_image_generate', 'modmind_image_perfect_pixel', 'modmind_image_remove_background'] : []),
    ...(!features.headlessTesting ? ['modmind_test_minecraft', 'modmind_modpack_verify_server_join', 'modmind_modpack_run_server_scenario'] : []),
    ...(!features.renderedTesting ? ['modmind_test_capture', 'modmind_test_rendered'] : []),
    ...(!features.renderedTesting && !features.headlessTesting ? ['modmind_test_session', 'modmind_test_observe', 'modmind_test_action', 'modmind_test_scenario'] : [])
  ]
}

export function workbenchFeatureUnavailable(feature: WorkbenchFeature): string {
  return `[USER_DISABLED_TOOL] 用户主动禁止了「${WORKBENCH_FEATURES.find(item => item.id === feature)!.label}」（未勾选），本轮不开放该功能。这不是工具掉线、未安装或审批故障，不要重试或自行修复。需要时建议用户在专业模式对话框的「制作功能」中勾选，然后重新发送指令；不得自行开启或通过命令、插件、其他工具绕过。`
}

export function workbenchFeaturePrompt(features?: WorkbenchFeatures, imageStudioAvailable = true): string {
  if (!features) return ''
  return `本轮制作功能（用户勾选决定是否开放）：
${WORKBENCH_FEATURES.filter(item => imageStudioAvailable || item.id !== 'imageGeneration').map(({ id, label }) => `- ${label}：${features[id] ? '已勾选' : '用户主动禁止（未勾选），不可使用 [USER_DISABLED_TOOL]'}`).join('\n')}
游戏测试环境：${features.localLauncher ? '本机启动器。自动截图、玩家操作、无头和联机测试使用所选本机实例资源，独立运行。Java 单模组项目需要用户通过 PCL/HMCL 实际试用且工具目录列出 modmind_test_local_launcher 时才调用它；整合包使用 test_session 或 test_rendered 复用所选实例资源。启动器回执通过 operation=state 查询本次启动的日志证据。启动器打开后切勿重复发起启动。' : '内置测试。'}
用户要求制作时，应使用已勾选且适用于当前任务的功能，不要仅口头承诺；简单问答不启动制作或测试。勾选只授权能力；实际可用性同时以本轮插件状态和工具目录为准，不覆盖用户在对话中仍有效的限制；用户要求只出 JAR、自己测试或不要启动时，只做允许的构建和检查，不启动客户端或服务器，也不操作用户游戏。否则在本轮相关制作完成后按需要执行对应测试并报告证据；项目或版本不支持时说明实际限制，不能冒充已验证。真实界面测试允许显示游戏窗口，使用 rendered 模式；无头测试使用 headless 模式，不能替代真实画面验收。
skill 可能描述本轮未开放的工具；对照此清单，未勾选就是未开放，不是安装损坏或审批服务故障。建议用户在专业模式对话框的「制作功能」中勾选对应项，再发送指令。禁止自行修改勾选、借助原生命令、插件或委派绕过未勾选功能。对已勾选却仍不可用的工具，应说明真实错误，不要误称用户未勾选。
子代理${features.subagents ? '已开启。适合独立交付的工作优先派工；短小或强依赖上下文的工作可自己完成。' : '已关闭。本轮由主会话亲自完成制作、排查和验收，包括已启用的图像或建模工具。'}普通源码编辑、内容读取和构建仍按任务需要进行。不得因为 skill 建议测试就启动未勾选的测试。恢复、重试、分叉和切换引擎时以本轮清单为准。`
}
