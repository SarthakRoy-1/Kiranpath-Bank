// The "Sathi voice and tone" choice on the settings page. It appears only once Sathi is connected (the script has loaded) and the
// bank's admin allowed visitors to choose; Sathi then keeps the choice in this browser. Nothing here touches money or the account.
import { el } from './dom.ts'
import type { Lang } from './journey.ts'
import { icon } from './icons.ts'
import { card } from './site.ts'

interface SathiVoices { voices: { id: string; gender: string }[]; tones: string[]; get: () => { speaker: string; tone: string }; set: (voice: { speaker: string; tone: string }) => boolean; preview?: (voice: { speaker: string; tone: string }) => Promise<boolean> }

const WORDS = {
  title: { en: 'Sathi voice and tone', hi: 'साथी की आवाज़ और अंदाज़' },
  voice: { en: 'Voice', hi: 'आवाज़' },
  tone: { en: 'Tone', hi: 'अंदाज़' },
  female: { en: 'female', hi: 'महिला' },
  male: { en: 'male', hi: 'पुरुष' },
  calm: { en: 'Calm and slow', hi: 'शांत और धीमा' },
  friendly: { en: 'Friendly', hi: 'दोस्ताना' },
  brisk: { en: 'Brisk', hi: 'तेज़' },
  play: { en: 'Play a sample', hi: 'नमूना सुनें' },
  playing: { en: 'Playing…', hi: 'चल रहा है…' },
  failed: { en: 'Could not play the sample just now.', hi: 'अभी नमूना नहीं चल सका।' },
  saved: { en: 'Saved. Sathi will use this voice from its next reply.', hi: 'सहेज लिया। साथी अगले जवाब से यह आवाज़ इस्तेमाल करेगा।' },
} satisfies Record<string, Record<Lang, string>>

export function sathiVoiceCard(lang: Lang): Node | null {
  const sathi = (window as { sathi?: SathiVoices }).sathi
  if (!sathi?.voices) return null
  const now = sathi.get()
  const name = (id: string) => id[0].toUpperCase() + id.slice(1)
  const speaker = el('select', { id: 'sathi-speaker' }, ...sathi.voices.map((v) => {
    const option = el('option', { value: v.id, textContent: `${name(v.id)} (${WORDS[v.gender === 'male' ? 'male' : 'female'][lang]})` })
    option.selected = v.id === now.speaker
    return option
  }))
  const tone = el('select', { id: 'sathi-tone' }, ...sathi.tones.map((id) => {
    const option = el('option', { value: id, textContent: WORDS[id as 'calm'][lang] })
    option.selected = id === now.tone
    return option
  }))
  const saved = el('p', { className: 'muted', role: 'status' })
  const save = () => { saved.textContent = sathi.set({ speaker: speaker.value, tone: tone.value }) ? WORDS.saved[lang] : '' }
  speaker.onchange = tone.onchange = save
  const label = el('span', { textContent: WORDS.play[lang] })
  const play = el('button', { type: 'button', className: 'button secondary' }, icon('play'), label)
  play.onclick = async () => {
    play.disabled = true
    label.textContent = WORDS.playing[lang]
    const ok = await sathi.preview?.({ speaker: speaker.value, tone: tone.value })
    saved.textContent = ok === false ? WORDS.failed[lang] : saved.textContent
    label.textContent = WORDS.play[lang]
    play.disabled = false
  }
  return card(WORDS.title[lang], el('label', { textContent: WORDS.voice[lang] }, speaker), el('label', { textContent: WORDS.tone[lang] }, tone), ...(sathi.preview ? [play] : []), saved)
}
