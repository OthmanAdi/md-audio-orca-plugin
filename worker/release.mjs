import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'

const release = 'https://github.com/OthmanAdi/md-audio/releases/download/orca-speech-v1.0.0/md-audio-orca-speech-windows-x64.zip'
const releaseSha = '6f7c3f389857f7cc4fdcc2373736466bf9a394a38f8c45493c43ac035f709dda'
const expectedBytes = 26843

export function installPaths(root, id) {
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('Invalid local speech installation')
  const instance = join(root, 'installs', id)
  const local = join(instance, 'local')
  return {
    instance, local, roaming: join(instance, 'roaming'),
    source: join(instance, 'package'),
    python: join(local, 'md-audio', 'orca-companion', 'runtime', 'Scripts', 'python.exe'),
  }
}

export async function locateInstall(root) {
  try {
    const marker = JSON.parse(await readFile(join(root, 'installed.json'), 'utf8'))
    if (marker.sha256 !== releaseSha) return null
    const paths = installPaths(root, marker.id)
    await Promise.all([
      access(paths.python),
      access(join(paths.source, 'companion', 'selection.py')),
      access(join(paths.local, 'md-audio', 'orca-companion', 'voices.json')),
    ])
    return paths
  } catch {
    return null
  }
}

export function verifyPackage(bytes) {
  if (bytes.length !== expectedBytes || createHash('sha256').update(bytes).digest('hex') !== releaseSha) {
    throw new Error('The speech download did not match its published checksum.')
  }
}

export function run(file, args, { cwd, env, signal }) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: 'ignore' })
    // The setup batch may have started tar, curl or Python. Cancel the owned
    // tree before treating the attempt as finished.
    const cancel = () => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
      const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
      const terminator = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, stdio: 'ignore' })
      terminator.on('error', () => child.kill())
    }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    child.once('error', reject)
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel)
      if (code === 0 && !signal.aborted) resolve()
      else reject(new Error('Local speech setup could not finish.'))
    })
  })
}

export async function installRelease(root, update, signal) {
  const previous = await locateInstall(root)
  if (previous) return previous
  const id = randomUUID().replaceAll('-', '')
  const paths = installPaths(root, id)
  const archive = join(paths.instance, 'speech.zip')
  const marker = join(root, `installed-${id}.json`)
  const system = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
  await mkdir(paths.source, { recursive: true })
  try {
    update('Downloading verified md-audio files…')
    const response = await fetch(release, { signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) })
    if (!response.ok || !response.body) throw new Error('Could not download md-audio from GitHub.')
    const buffers = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > expectedBytes) throw new Error('The speech download was larger than expected.')
      buffers.push(chunk)
    }
    const bytes = Buffer.concat(buffers)
    verifyPackage(bytes)
    await writeFile(archive, bytes, { flag: 'wx' })
    await run(join(system, 'tar.exe'), ['-xf', archive, '-C', paths.source], { signal })
    await rm(archive, { force: true })
    await Promise.all([mkdir(paths.local), mkdir(paths.roaming)])
    update('Installing Python, Piper and the English voice. First setup can take a few minutes.')
    const env = {
      ...process.env, LOCALAPPDATA: paths.local, APPDATA: paths.roaming,
      MD_AUDIO_NO_PAUSE: '1',
    }
    await run(join(system, 'cmd.exe'), ['/d', '/c', 'Install-Orca-Speech.cmd', '--no-shortcut', '--no-launch'],
      { cwd: paths.source, env, signal })
    await access(paths.python)
    await access(join(paths.local, 'md-audio', 'orca-companion', 'voices.json'))
    await writeFile(marker, JSON.stringify({ id, sha256: releaseSha }))
    await rename(marker, join(root, 'installed.json'))
    return paths
  } catch (error) {
    await rm(marker, { force: true }).catch(() => undefined)
    // This is the unique directory created by this attempt, never a previous install.
    const installs = await realpath(join(root, 'installs')).catch(() => null)
    const target = await realpath(paths.instance).catch(() => null)
    if (installs && target) {
      const inside = relative(installs, target)
      if (!isAbsolute(inside) && !inside.includes(sep) && inside === id) {
        await rm(target, { recursive: true, force: true }).catch(() => undefined)
      }
    }
    throw error
  }
}
