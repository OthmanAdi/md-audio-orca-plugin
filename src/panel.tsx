import { atom, Badge, Button, Heading, plugin, read, Row, Select, set, Stack, Text, type PanelContext } from 'orca'

type SpeechState = {
  epoch: number
  revision: number
  phase: string
  detail: string
  installed: boolean
  active: boolean
  paused: boolean
  hotkeys: string[]
  voice: string
  kokoroReady: boolean
  voiceInstalling: boolean
  voiceDetail: string
}

const state = atom<SpeechState>({
  epoch: 0, revision: 0, phase: 'loading', detail: 'Checking local speech…',
  installed: false, active: false, paused: false, hotkeys: [],
  voice: 'lessac', kokoroReady: false, voiceInstalling: false, voiceDetail: '',
})
const failed = atom(false)

type Method = 'speech.status' | 'speech.setup' | 'speech.start' | 'speech.stop' | 'speech.pause'
  | 'speech.resume' | 'speech.preview' | 'speech.voice' | 'speech.kokoro'

const piper = { value: 'lessac', label: 'Piper Lessac · fast' }
const kokoro = [
  { value: 'heart', label: 'Kokoro Heart' },
  { value: 'sarah', label: 'Kokoro Sarah' },
  { value: 'adam', label: 'Kokoro Adam' },
]

function show(next: SpeechState) {
  const previous = read(state)
  if (next.epoch > previous.epoch || (next.epoch === previous.epoch && next.revision >= previous.revision)) {
    set(state, next)
  }
}

async function request(method: Method, input?: { voice: string }) {
  set(failed, false)
  try {
    show(await plugin.request(method, input) as SpeechState)
  } catch {
    set(failed, true)
  }
}

export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(plugin.on('speech.changed', (next) => {
    set(failed, false)
    show(next as SpeechState)
  }))
  void request('speech.status')
}

export default function Panel() {
  const current = read(state)
  const busy = ['loading', 'starting', 'installing'].includes(current.phase) ||
    (current.phase === 'warming' && !current.active)
  const label = current.paused ? 'Paused' : current.phase === 'speaking' ? 'Speaking'
    : current.phase === 'warming' ? 'Loading voice'
    : current.phase === 'installing' ? 'Setting up'
    : current.phase === 'error' ? 'Needs attention'
    : current.active ? 'Listening' : 'Off'
  return (
    <Stack gap="md">
      <Row justify="between" gap="sm">
        <Heading>Select to Listen</Heading>
        <Badge tone={current.phase === 'error' ? 'warning' : current.active && !current.paused ? 'success' : 'neutral'}>
          {label}
        </Badge>
      </Row>
      <Text>Drag across an Orca terminal reply to hear it with a local voice.</Text>
      <Text size="sm" muted>Turn on Copy on select in Settings → Terminal.</Text>
      <Text size="sm">{read(failed) ? 'Could not reach the speech controls. Try again.' : current.detail}</Text>
      {read(failed) && <Button onPress={() => void request('speech.status')}>Reconnect</Button>}
      {!current.active && current.phase !== 'unsupported' && !read(failed) &&
        <Button
          icon={current.installed ? 'play' : 'download'}
          disabled={busy}
          onPress={() => void request(current.installed ? 'speech.start' : 'speech.setup')}
        >
          {current.installed ? 'Start listening' : 'Set up local speech'}
        </Button>}
      {current.active &&
        <Stack gap="sm">
          <Row gap="sm" wrap>
            <Button icon="stop" onPress={() => void request('speech.stop')}>Stop audio</Button>
            <Button icon={current.paused ? 'play' : 'pause'}
              onPress={() => void request(current.paused ? 'speech.resume' : 'speech.pause')}>
              {current.paused ? 'Resume listening' : 'Pause listening'}
            </Button>
          </Row>
          {current.hotkeys.length > 0 &&
            <Text size="xs" muted>
              {current.hotkeys.map((key) => key.endsWith('S') ? `${key} to stop` : `${key} to pause or resume`).join(' · ')}
            </Text>}
        </Stack>}
      {current.installed &&
        <Stack gap="sm">
          <Select label="Voice" value={current.voice}
            options={current.kokoroReady ? [piper, ...kokoro] : [piper]}
            onChange={(voice) => void request('speech.voice', { voice })}
            disabled={busy || current.voiceInstalling} />
          <Row gap="sm" wrap>
            <Button icon="play" disabled={!current.active || current.voiceInstalling}
              onPress={() => void request('speech.preview')}>Preview voice</Button>
            {!current.kokoroReady &&
              <Button icon="download" disabled={current.voiceInstalling}
                onPress={() => void request('speech.kokoro')}>Add Kokoro voices</Button>}
          </Row>
          {current.voiceDetail && <Text size="xs">{current.voiceDetail}</Text>}
        </Stack>}
      <Text size="xs" muted>US English. Speech is generated on this computer.</Text>
    </Stack>
  )
}
