import { describe, expect, it } from 'vitest'
import { disabledWorkbenchFeature, normalizeWorkbenchFeatures, readWorkbenchFeatureSelection, workbenchFeaturePrompt, workbenchFeatureUnavailable } from './workbenchFeatures'

describe('workbench feature selection', () => {
  it('tells the model that unchecked capabilities are user prohibitions rather than connection errors', () => {
    const prompt = workbenchFeaturePrompt(normalizeWorkbenchFeatures({ modeling: true }))
    expect(prompt).toContain('Blockbench 建模：已勾选')
    expect(prompt).toContain('AI 生图：用户主动禁止')
    expect(workbenchFeatureUnavailable('imageGeneration')).toContain('[USER_DISABLED_TOOL]')
    expect(workbenchFeatureUnavailable('imageGeneration')).toContain('不要重试')
  })
  it('requires explicit booleans when normalizing an existing selection', () => {
    expect(normalizeWorkbenchFeatures({ renderedTesting: 'true', headlessTesting: true, modeling: 1 })).toEqual({ renderedTesting: false, headlessTesting: true, imageGeneration: false, modeling: false, subagents: false })
    expect(Object.values(normalizeWorkbenchFeatures(null))).toEqual([false, false, false, false, false])
  })

  it('keeps delegation opt-in, including when loading preferences from older versions', () => {
    expect(Object.values(readWorkbenchFeatureSelection(null))).toEqual([true, true, true, true, false])
    expect(Object.values(readWorkbenchFeatureSelection('invalid json'))).toEqual([true, true, true, true, false])
    expect(readWorkbenchFeatureSelection('{"headlessTesting":false,"renderedTesting":true,"imageGeneration":true,"modeling":true}')).toEqual({ headlessTesting: false, renderedTesting: true, imageGeneration: true, modeling: true, subagents: false })
    for (const action of ['workflow_delegate', 'modpack_delegate_module', 'modpack_module_task']) {
      expect(disabledWorkbenchFeature(normalizeWorkbenchFeatures({ imageGeneration: true }), action)).toBe('subagents')
      expect(disabledWorkbenchFeature(normalizeWorkbenchFeatures({ subagents: true }), action)).toBeUndefined()
    }
  })

  it('retains builds and cleanup while preventing alternate test entry points', () => {
    const features = normalizeWorkbenchFeatures({})
    for (const [action, input] of [['build_project', {}], ['test_matrix', { targets: ['build'] }], ['test_session', { operation: 'stop' }], ['server_operation', { operation: 'stop' }]] as const) {
      expect(disabledWorkbenchFeature(features, action, input)).toBeUndefined()
    }
    for (const [action, input] of [['test_matrix', { targets: ['build', 'client'] }], ['test_minecraft', {}], ['server_operation', { operation: 'start' }], ['modpack_verify_server_join', {}], ['modpack_run_server_scenario', {}]] as const) {
      expect(disabledWorkbenchFeature(features, action, input)).toBe('headlessTesting')
    }
    expect(disabledWorkbenchFeature(features, 'test_rendered')).toBe('renderedTesting')
    expect(disabledWorkbenchFeature(undefined, 'test_minecraft')).toBeUndefined()
  })
})
