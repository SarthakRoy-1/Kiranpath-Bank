import { afterAll, describe, expect, it, vi } from 'vitest'
import { joinResults, listen, speak, stopSpeaking } from '../web/src/sathi/speech.ts'

let mic: Fake
class Fake {
  lang = ''
  interimResults = false
  onaudiostart: (() => void) | null = null
  onresult: ((event: unknown) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    mic = this
  }
  start() {}
  abort() {}
  hear(transcript: string, isFinal: boolean) {
    this.onresult!({ results: [Object.assign([{ transcript }], { isFinal })] })
  }
}
const spoken: { voice?: { name: string } }[] = []
let voices: { name: string; lang: string }[] = []
let announce = () => {}
const synth = {
  speaking: false,
  pending: false,
  cancel() {},
  getVoices: () => voices,
  addEventListener: (_: string, done: () => void) => (announce = done),
  removeEventListener() {},
  speak(u: { voice?: { name: string }; onend?: () => void }) {
    spoken.push(u)
    u.onend!()
  },
}
vi.stubGlobal('SpeechSynthesisUtterance', class {})
vi.stubGlobal('window', { SpeechRecognition: Fake, speechSynthesis: synth })
afterAll(() => {
  vi.unstubAllGlobals()
})

function open() {
  const heard = vi.fn()
  const ended = vi.fn()
  const cancel = listen('en', heard, ended)
  return { heard, ended, cancel }
}

describe('listen', () => {
  it('delivers a final result once', () => {
    const { heard, ended } = open()
    mic.hear('yes', true)
    mic.onend!()
    expect(heard.mock.calls).toEqual([['yes']])
    expect(ended).not.toHaveBeenCalled()
  })

  it('keeps a short reply that never became final', () => {
    const { heard, ended } = open()
    mic.hear('yes', false)
    expect(heard).not.toHaveBeenCalled()
    mic.onend!()
    expect(heard.mock.calls).toEqual([['yes']])
    expect(ended).not.toHaveBeenCalled()
  })

  it('reports silence, and drops partial words after a real error', () => {
    const quiet = open()
    mic.onend!()
    expect(quiet.ended.mock.calls).toEqual([[undefined]])

    const broken = open()
    mic.hear('yes', false)
    mic.onerror!({ error: 'network' })
    mic.onend!()
    expect(broken.heard).not.toHaveBeenCalled()
    expect(broken.ended.mock.calls).toEqual([['network']])
  })

  it('delivers nothing after being cancelled', () => {
    const { heard, ended, cancel } = open()
    cancel()
    mic.hear('yes', true)
    mic.onend!()
    expect(heard).not.toHaveBeenCalled()
    expect(ended).not.toHaveBeenCalled()
  })
})

describe('joinResults', () => {
  it.each([
    [['my', 'my name', 'my name is Sunita'], 'my name is Sunita'],
    [['my name is Sunita', 'my name is Sunita'], 'my name is Sunita'],
    [['my name is', ' Sunita Das'], 'my name is Sunita Das'],
    [['मेरा', 'मेरा नाम'], 'मेरा नाम'],
    [['yes'], 'yes'],
    [[], ''],
  ])('%j', (pieces, text) => {
    expect(joinResults(pieces)).toBe(text)
  })
})

describe('speak', () => {
  const english = { name: 'David', lang: 'en-US' }

  it('waits for late voices and picks the natural Hindi one', async () => {
    voices = []
    const done = speak('hello', 'hi')
    voices = [english, { name: 'Old Hindi', lang: 'hi-IN' }, { name: 'Tanishaa Online (Natural)', lang: 'hi-IN' }]
    announce()
    expect(await done).toBe(true)
    expect(spoken.pop()!.voice!.name).toBe('Tanishaa Online (Natural)')
  })

  it('keeps waiting when only other languages have loaded so far', async () => {
    voices = [english]
    const done = speak('hello', 'hi')
    announce()
    voices = [english, { name: 'Online Hindi', lang: 'hi-IN' }]
    announce()
    expect(await done).toBe(true)
    expect(spoken.pop()!.voice!.name).toBe('Online Hindi')
  })

  it.each([
    ['an Indian voice over a better-sounding foreign one', ['Google US English:en-US', 'Rishi:en-IN'], 'Rishi'],
    ['a premium Indian voice over enhanced and basic ones', ['Rishi:en-IN', 'Veena (Enhanced):en-IN', 'Isha (Premium):en-IN'], 'Isha (Premium)'],
    ['an enhanced Indian voice over the basic one', ['Rishi:en_IN', 'Veena (Enhanced):en_IN'], 'Veena (Enhanced)'],
  ])('picks %s', async (_, list, expected) => {
    voices = list.map((entry) => ({ name: entry.split(':')[0], lang: entry.split(':')[1] }))
    await speak('hello', 'en')
    expect(spoken.pop()!.voice!.name).toBe(expected)
  })

  it('waits for a missing voice list only once, so later speech is not delayed', async () => {
    vi.useFakeTimers()
    voices = []
    const first = speak('one', 'hi')
    await vi.advanceTimersByTimeAsync(1500)
    await first
    spoken.length = 0
    const second = speak('two', 'hi')
    await vi.advanceTimersByTimeAsync(0)
    expect(spoken).toHaveLength(1)
    await second
    spoken.length = 0
    vi.useRealTimers()
  })

  it('never reads Hindi in another language voice', async () => {
    voices = [english]
    expect(await speak('hello', 'hi')).toBe(false)
    expect(spoken).toEqual([])
  })

  it('stays silent when stopped while voices are loading', async () => {
    voices = []
    const done = speak('hello', 'en')
    stopSpeaking()
    voices = [{ name: 'Rishi', lang: 'en-IN' }]
    announce()
    await done
    expect(spoken).toEqual([])
  })
})
