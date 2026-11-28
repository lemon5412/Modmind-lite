import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { _electron as electron } from 'playwright'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const evidence = path.join(root, 'test-results', 'lite')
await fs.mkdir(evidence, { recursive: true })
const runDir = await fs.mkdtemp(path.join(evidence, 'run-'))
const project = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-lite-project-'))
await fs.mkdir(path.join(project, 'notes'), { recursive: true })
await fs.writeFile(path.join(project, 'modmind.project.json'), JSON.stringify({
  name: '极速验收', projectVersion: '1.1.3', kind: 'mod', loader: 'fabric', namespace: 'lite_test',
  path: project, minecraftVersion: '1.21.1', createdAt: new Date().toISOString()
}))
await fs.writeFile(path.join(project, 'notes', 'example.txt'), 'original')
for (let i = 0; i < 100; i++) {
  const directory = path.join(project, 'assets', String(i))
  await fs.mkdir(directory, { recursive: true })
  await Promise.all(Array.from({ length: 20 }, (_, j) => fs.writeFile(path.join(directory, j + '.json'), '{}')))
}

const checkFull = process.argv.includes('--compare')
const iterations = Number(process.env.MODMIND_LITE_RUNS ?? 1)
const results = []
async function run(edition, round) {
  const profile = path.join(runDir, edition)
  await fs.mkdir(profile, { recursive: true })
  await fs.writeFile(path.join(profile, 'recent-projects.json'), JSON.stringify([project]))
  const bootstrap = path.join(runDir, edition + '.cjs')
  const entry = path.join(root, edition === 'lite' ? 'out-lite' : 'baseline-out', 'main', 'index.js')
  await fs.writeFile(bootstrap, [
    "const {app}=require('electron');",
    'app.setAppPath(' + JSON.stringify(root) + ');',
    'for(const key of ["appData","userData","desktop","documents","downloads","logs"]) app.setPath(key,' + JSON.stringify(profile) + ');',
    'app.setAsDefaultProtocolClient=()=>false;',
    'global.fetch=async()=>{throw Error("Offline QA")};',
    'require(' + JSON.stringify(require.resolve('undici')) + ').request=global.fetch;',
    'require(' + JSON.stringify(entry) + ');'
  ].join('\n'))
  const env = { ...process.env, MODMIND_UI_QA_OFFSCREEN: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  const start = performance.now()
  const app = await electron.launch({ executablePath: require('electron'), args: [bootstrap], env, timeout: 90000 })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(25000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const home = page.locator('.app-shell .project-launcher')
    await home.waitFor()
    if (round === -1) {
      await page.evaluate(() => localStorage.setItem('modmind-onboarding:v1', JSON.stringify({ version: 1, status: 'skipped', phase: 'experience', fieldIndex: 0 })))
      return
    }
    await home.getByRole('button', { name: '新建项目', exact: true }).click({ trial: true })
    const homeMs = Math.round(performance.now() - start)
    const waitForIdle = process.argv.includes('--idle') && round === 0
    if (waitForIdle) await new Promise(resolve => setTimeout(resolve, 60000))
    const homeWorkingSetMiB = await app.evaluate(({ app }) => Math.round(app.getAppMetrics().reduce((kb, p) => kb + p.memory.workingSetSize, 0) / 1024))
    const initialJs = await page.evaluate(() => [...new Set([...Array.from(document.scripts, s => s.src), ...Array.from(document.querySelectorAll('link[rel="modulepreload"]'), l => l.href), ...performance.getEntriesByType('resource').map(r => r.name)].filter(url => url.endsWith('.js')).map(url => url.split('/').pop()))])
    const jsBytes = (await Promise.all(initialJs.map(name => fs.stat(path.join(path.dirname(entry), '../renderer/assets', name)).then(s => s.size).catch(() => 0)))).reduce((a,b) => a+b, 0)
    assert.ok(jsBytes > 0, 'The built renderer entry must be included in the byte count')
    assert.ok(!initialJs.some(name => /MonacoCodeEditor|DeveloperWorkbench/.test(name)))
    assert.equal(await page.locator('.app-shell .conversation-rail').count(), 1)
    assert.equal(await home.getByRole('button', { name: /接管现有项目/ }).count(), 1)
    if (round === 0) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1080, 680))
      await page.screenshot({ path: path.join(runDir, edition + '-home.png') })
    }
    const ui = await page.evaluate(() => Object.fromEntries(['.titlebar', '.conversation-rail', '.project-launcher-action', '.recent-projects-toolbar'].map(selector => {
      const el = document.querySelector(selector)
      const style = getComputedStyle(el)
      return [selector, [style.backgroundColor, style.fontFamily, style.fontSize, style.borderRadius, Math.round(el.getBoundingClientRect().height)]]
    })))
    const recent = home.locator('.recent-project-main').first()
    await recent.waitFor()
    const projectStart = performance.now()
    await recent.click()
    await page.getByRole('button', { name: '代码', exact: true }).click()
    await page.locator('.tree-row').filter({ hasText: /^notes$/ }).click()
    await page.locator('.tree-row').filter({ hasText: /^example\.txt$/ }).click()
    const editor = page.locator('.monaco-editor .view-lines').filter({ hasText: /original/ }).first()
    await editor.waitFor()
    const editorMs = Math.round(performance.now() - projectStart)
    assert.equal(await page.locator('.editor-toolbar .editor-actions').count(), 1)
    const projectIdleSeconds = process.argv.includes('--project-idle') && round === 0 ? 60 : 0
    if (projectIdleSeconds) await new Promise(resolve => setTimeout(resolve, projectIdleSeconds * 1000))
    const editorWorkingSetMiB = await app.evaluate(({ app }) => Math.round(app.getAppMetrics().reduce((kb, p) => kb + p.memory.workingSetSize, 0) / 1024))
    if (edition === 'lite' && round === 0) {
      await editor.click()
      await page.keyboard.press('Control+End')
      await page.keyboard.insertText(' saved')
      await page.keyboard.press('Control+s')
      await page.waitForFunction(async () => (await window.modmind.project.readFile('notes/example.txt')).includes('saved'))
      assert.match(await fs.readFile(path.join(project, 'notes', 'example.txt'), 'utf8'), /saved/)
      await fs.writeFile(path.join(project, 'notes', 'example.txt'), 'original')
      await page.screenshot({ path: path.join(runDir, 'lite-editor.png') })
      const result = await page.evaluate(async root => {
        const nodes = await window.modmind.project.listChildren(root, '')
        return { count: nodes.length, flat: nodes.every(n => !n.children) }
      }, project)
      assert.ok(result.flat && result.count >= 3)
    }
    assert.deepEqual(errors, [])
    return { edition, round, ui, homeMs, editorMs, homeWorkingSetMiB, idleSeconds: waitForIdle ? 60 : 0, initialRendererJsBytes: jsBytes, projectIdleSeconds, workingSetMiBAtEditor: editorWorkingSetMiB }
  } catch (error) {
    const page = app.windows()[0]
    if (page) {
      await page.screenshot({ path: path.join(runDir, edition + '-failure.png') }).catch(() => {})
      console.error((await page.locator('body').innerText().catch(() => '')).slice(0, 800))
    }
    throw error
  } finally { await app.close() }
}
for (const edition of checkFull ? ['full', 'lite'] : ['lite']) await run(edition, -1)
for (let i = 0; i < iterations; i++) {
  for (const edition of checkFull ? (i % 2 ? ['lite', 'full'] : ['full', 'lite']) : ['lite']) {
    results.push(await run(edition, i))
    await fs.writeFile(path.join(runDir, 'results.json'), JSON.stringify(results, null, 2))
    console.log(JSON.stringify(results.at(-1)))
  }
}
if (checkFull) {
  for (let i = 0; i < iterations; i++) {
    const pair = results.filter(row => row.round === i)
    assert.deepEqual(pair[0].ui, pair[1].ui, 'Home and rail must use the original component styles and dimensions')
  }
}
console.log(runDir)
