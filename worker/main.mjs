import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { installRelease, locateInstall } from './release.mjs'

const bridgeFile = fileURLToPath(new URL('../engine/bridge.py', import.meta.url))
let closeWorker = () => {}

export default async function activate(orca) {
  const local = process.env.LOCALAPPDATA
  const supported = process.platform === 'win32' && process.arch === 'x64' && Boolean(local)
  const root = supported ? join(local, 'md-audio', 'orca-store') : null
  const controller = new AbortController()
  let install = supported ? await locateInstall(root) : null
  let reader = null
  let state = {
    epoch: Date.now(), revision: 0,
    phase: supported ? (install ? 'idle' : 'setup-required') : 'unsupported',
    detail: supported
      ? (install ? 'English voice installed.' : 'Set up the local English voice to start.')
      : 'Select to Listen runs on Orca desktop for Windows x64.',
    installed: Boolean(install), active: false, paused: false, hotkeys: [],
  }

  let statusKey = null
  function updateStatusBar() {
    if (!orca.host?.has('statusBar.update')) return
    const key = !supported || !state.installed ? 'hidden' : state.paused ? 'paused'
      : state.active ? 'listening' : 'off'
    if (key === statusKey) return
    statusKey = key
    void orca.host.call('statusBar.update', {
      id: 'speech',
      visible: key !== 'hidden',
      text: key === 'paused' ? 'Speech paused' : key === 'off' ? 'Speech off' : 'Speech',
      icon: key === 'paused' ? 'pause' : 'activity',
      tone: key === 'listening' ? 'accent' : 'neutral',
      tooltip: key === 'listening' ? 'Pause listening' : key === 'paused' ? 'Resume listening' : 'Start listening',
    }).catch(() => undefined)
  }

  function update(patch) {
    state = { ...state, ...patch, revision: state.revision + 1 }
    if (!controller.signal.aborted) {
      orca.panels.post('speech.changed', state)
      updateStatusBar()
    }
    return state
  }

  function start() {
    if (!install || reader || controller.signal.aborted) return state
    update({ phase: 'starting', detail: 'Starting local speech…', active: false, paused: false })
    const env = {
      ...process.env, LOCALAPPDATA: install.local, APPDATA: install.roaming,
    }
    const child = spawn(
      install.python, ['-E', '-B', '-u', bridgeFile, install.source],
      {
        cwd: install.source, windowsHide: true,
        env,
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    )
    reader = child
    child.stdin.on('error', () => {})
    const lines = createInterface({ input: child.stdout })
    const startup = setTimeout(() => {
      if (reader !== child || state.active || state.phase === 'error') return
      update({ phase: 'error', detail: 'The local speech helper did not start.' })
      child.stdin.end()
      child.kill()
    }, 20_000)
    lines.on('line', (line) => {
      if (reader !== child || line.length > 4096) return
      try {
        const message = JSON.parse(line)
        if (typeof message.detail !== 'string' || typeof message.active !== 'boolean'
            || typeof message.paused !== 'boolean'
            || !['idle', 'starting', 'listening', 'warming', 'speaking', 'paused', 'error'].includes(message.phase)) return
        if (message.active || message.phase === 'error') clearTimeout(startup)
        const hotkeys = Array.isArray(message.hotkeys)
          ? message.hotkeys.filter((name) => name === 'Ctrl+Alt+S' || name === 'Ctrl+Alt+P')
          : []
        update({ phase: message.phase, detail: message.detail, active: message.active,
          paused: message.paused, hotkeys })
      } catch {
        // The channel contains state only. Unexpected output never enters the panel.
      }
    })
    function ended() {
      if (reader !== child) return
      reader = null
      clearTimeout(startup)
      lines.close()
      if (state.phase === 'error') {
        update({ active: false, paused: false, hotkeys: [] })
      } else {
        update({ phase: 'error', detail: 'The speech helper closed. You can start it again.',
          active: false, paused: false, hotkeys: [] })
      }
    }
    child.once('error', ended)
    child.once('close', ended)
    return state
  }

  function send(command) {
    if (reader && state.active) reader.stdin.write(JSON.stringify({ command }) + '\n')
    return state
  }

  function setup() {
    if (!supported || state.phase === 'installing') return state
    if (install) return start()
    update({ phase: 'installing', detail: 'Preparing local speech setup…' })
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600_000)])
    void installRelease(root, (detail) => update({ detail }), signal)
      .then((result) => {
        install = result
        if (controller.signal.aborted) return
        update({ phase: 'idle', installed: true, detail: 'English voice installed.' })
        start()
      })
      .catch(() => {
        update({ phase: 'error', detail: 'Setup could not finish. Check your internet connection and try again.' })
      })
    return state
  }

  orca.panels.handle('speech.status', () => state)
  orca.panels.handle('speech.setup', setup)
  orca.panels.handle('speech.start', start)
  orca.panels.handle('speech.stop', () => send('stop'))
  orca.panels.handle('speech.pause', () => send('pause'))
  orca.panels.handle('speech.resume', () => send('resume'))
  orca.commands.register('speech-stop', () => {
    send('stop')
    return state.active ? 'Speech stopped.' : 'Open Select to Listen to start speaking.'
  })
  orca.commands.register('speech-toggle', () => {
    if (!state.active) {
      if (install && !reader) start()
      return install ? 'Starting local speech.' : 'Open Select to Listen to set up speech.'
    }
    send(state.paused ? 'resume' : 'pause')
    return state.paused ? 'Listening resumed.' : 'Listening paused.'
  })

  closeWorker = () => {
    controller.abort()
    // EOF stops the native listener and its audio, even if Orca terminates this worker.
    reader?.stdin.end()
  }
  updateStatusBar()
}

export function deactivate() {
  closeWorker()
}
