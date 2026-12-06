import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { run } from './release.mjs'

export const voices = ['lessac', 'heart', 'sarah', 'adam']
const origin = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'
const files = [
  ['kokoro-v1.0.int8.onnx', 92361271, '6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb'],
  ['voices-v1.0.bin', 28214398, 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d'],
]

export function kokoroFolder(install) {
  return join(install.instance, 'kokoro-v1')
}

export async function hasKokoro(install) {
  if (!install) return false
  const folder = kokoroFolder(install)
  try {
    const sizes = await Promise.all(files.map(([name]) => stat(join(folder, name))))
    return sizes.every((file, i) => file.isFile() && file.size === files[i][1])
      && (await stat(join(folder, 'installed-0.4.7'))).isFile()
  } catch {
    return false
  }
}

async function matches(path, size, checksum) {
  try {
    const file = await stat(path)
    if (!file.isFile() || file.size !== size) return false
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    return hash.digest('hex') === checksum
  } catch {
    return false
  }
}

async function getAsset(folder, cache, [name, size, checksum], signal) {
  const path = join(folder, name)
  if (await matches(path, size, checksum)) return
  const stage = join(folder, name + '.' + randomUUID() + '.partial')
  try {
    const cached = join(cache, name)
    if (await matches(cached, size, checksum)) {
      await copyFile(cached, stage)
    } else {
      const response = await fetch(origin + name, { signal })
      if (!response.ok || !response.body) throw new Error('Could not download the Kokoro voice files.')
      let total = 0
      await pipeline(Readable.fromWeb(response.body), new Transform({
        transform(chunk, _encoding, done) {
          total += chunk.length
          if (total > size) done(new Error('The Kokoro download exceeded its expected size.'))
          else done(null, chunk)
        },
      }), createWriteStream(stage, { flags: 'wx' }), { signal })
    }
    if (!await matches(stage, size, checksum)) throw new Error('The Kokoro download checksum did not match.')
    await rename(stage, path)
  } finally {
    await rm(stage, { force: true }).catch(() => undefined)
  }
}

export async function installKokoro(install, local, update, signal) {
  if (await hasKokoro(install)) return
  const folder = kokoroFolder(install)
  const cache = join(local, 'md-audio', 'models', 'kokoro-v1')
  await mkdir(folder, { recursive: true })
  update('Preparing the Kokoro model and voice pack (115 MB).')
  for (const file of files) await getAsset(folder, cache, file, signal)
  update('Installing the Kokoro speech runtime…')
  await run(install.python, [
    '-I', '-m', 'pip', '--isolated', 'install', '--disable-pip-version-check',
    '--only-binary=:all:', '--index-url', 'https://pypi.org/simple', 'kokoro-onnx==0.4.7',
  ], { cwd: install.source, signal })
  await run(install.python, ['-I', '-c', 'import kokoro_onnx'], { cwd: install.source, signal })
  await writeFile(join(folder, 'installed-0.4.7'), 'Kokoro 0.4.7\n')
}
