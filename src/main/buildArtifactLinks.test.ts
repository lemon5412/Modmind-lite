import { it, expect } from 'vitest'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { artifactHash } from './creationBuildEvidence'
import { buildArtifactList, resolveBuildArtifact } from './buildArtifactLinks'
import type { CreationBuild } from '../shared/creationFeedback'

it('links the successful retry to its own turn and refuses replaced or out-of-project files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-build-result-'))
  try {
    const file = path.join(root, 'my mod.jar')
    await fs.writeFile(file, 'jar fixture')
    const ok: CreationBuild = { id: 'b', taskId: 't', runId: 'r', status: 'built', path: file, sha256: await artifactHash(file), createdAt: '', configurationHash: '' }
    const failed: CreationBuild = { ...ok, id: 'a', status: 'failed', path: '' }
    expect(await buildArtifactList(root, [failed, ok])).toEqual([{ id: 'b', turnId: 't', runId: 'r', path: 'my mod.jar', size: 11, sha256: ok.sha256 }])
    expect(await buildArtifactList(root, [ok, failed])).toEqual([])
    expect(await buildArtifactList(root, [{ ...ok, path: path.resolve(root, '../other.jar') }])).toEqual([])
    expect(await resolveBuildArtifact(root, [ok], 'b')).toBe(file)
    await fs.writeFile(file, 'replaced')
    await expect(resolveBuildArtifact(root, [ok], 'b')).rejects.toThrow('已移动或被后续构建替换')
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})
