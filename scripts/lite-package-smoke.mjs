import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const root = path.resolve(import.meta.dirname, '..')
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-lite-package-'))
const profile = path.join(work, 'profile')
const projects = path.join(work, 'projects')
await fs.mkdir(projects)
const executablePath = path.join(root, 'release-lite-windows', 'win-unpacked', 'ModMind Lite.exe')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile], env })
const page = await app.firstWindow()
page.setDefaultTimeout(25000)
try {
  const identity = await app.evaluate(({ app }) => ({ profile: app.getPath('userData'), name: app.getName(), packaged: app.isPackaged }))
  assert.equal(identity.profile.toLowerCase(), profile.toLowerCase())
  assert.equal(identity.packaged, true)
  const output = path.join(work, 'verified.mcaddon')
  await app.evaluate(({ dialog }, { projects, output }) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [projects] })
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: output })
  }, { projects, output })
  await page.locator('.app-shell .project-launcher').waitFor()
  await page.evaluate(() => localStorage.setItem('modmind-onboarding:v1', JSON.stringify({ version: 1, status: 'skipped', phase: 'experience', fieldIndex: 0 })))
  await page.reload()
  await page.locator('.app-shell .project-launcher').waitFor()
  await page.evaluate(() => window.modmind.project.chooseDirectory())
  await page.getByRole('button', { name: '新建项目', exact: true }).click()
  const form = page.getByRole('dialog', { name: '新建项目' })
  await form.waitFor()
  assert.equal(await form.getByRole('group', { name: '工作台' }).getByRole('button').count(), 3)
  await form.locator('#studio-field-name').fill('Lite Bedrock QA')
  await form.locator('#studio-field-edition').getByRole('button', { name: '国际基岩版' }).click()
  await form.getByRole('button', { name: '创建项目' }).click()
  await form.waitFor({ state: 'hidden' })
  const project = await page.evaluate(() => window.modmind.project.current())
  assert.equal(project.loader, 'bedrock')
  assert.equal(path.dirname(project.path), projects)
  await page.getByRole('button', { name: '构建与导出', exact: true }).click()
  await page.getByRole('button', { name: '构建项目', exact: true }).click()
  await page.getByRole('button', { name: '导出 .mcaddon' }).click()
  await page.waitForFunction(() => !document.querySelector('#root')?.inert)
  let archive
  for (let i = 0; i < 100; i++) {
    archive = await fs.readFile(output).catch(() => undefined)
    if (archive?.length) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(archive?.subarray(0, 2).toString(), 'PK')
  const evidence = { ...identity, work, projectPath: project.path, archiveBytes: archive.length }
  await fs.writeFile(path.join(work, 'results.json'), JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify(evidence))
} catch (error) {
  console.error((await page.locator('body').innerText().catch(() => '')).slice(-1400))
  throw error
} finally { await app.close() }
