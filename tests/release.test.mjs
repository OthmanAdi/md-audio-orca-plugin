import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { installPaths, locateInstall, verifyPackage } from '../worker/release.mjs'

const sha256 = '6f7c3f389857f7cc4fdcc2373736466bf9a394a38f8c45493c43ac035f709dda'
const id = 'a'.repeat(32)

test('rejects altered packages even when their length matches', () => {
  assert.throws(() => verifyPackage(Buffer.alloc(26843)), /checksum/)
})

test('refuses installation pointers outside the plugin directory', () => {
  assert.throws(() => installPaths(tmpdir(), '../other'), /Invalid local speech installation/)
})

test('a setup marker only resolves after the runtime, source and voice are present', async () => {
  const root = await mkdtemp(join(tmpdir(), 'md-audio-test-'))
  try {
    const marker = join(root, 'installed.json')
    await writeFile(marker, JSON.stringify({ id: '../other', sha256 }))
    assert.equal(await locateInstall(root), null)
    await writeFile(marker, JSON.stringify({ id, sha256 }))
    assert.equal(await locateInstall(root), null)

    const paths = installPaths(root, id)
    for (const file of [
      paths.python,
      join(paths.source, 'companion', 'selection.py'),
      join(paths.local, 'md-audio', 'orca-companion', 'voices.json'),
    ]) {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, '')
    }
    assert.deepEqual(await locateInstall(root), paths)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
