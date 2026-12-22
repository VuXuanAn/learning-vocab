import { useCallback, useEffect, useRef, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'
import { toast } from 'sonner'

export const speechLanguages = [ ['en-US', 'Tiếng Anh (Mỹ)'], ['en-GB', 'Tiếng Anh (Anh)'], ['vi-VN', 'Tiếng Việt'], ['ja-JP', 'Tiếng Nhật'], ['ko-KR', 'Tiếng Hàn'], ['zh-CN', 'Tiếng Trung'], ['fr-FR', 'Tiếng Pháp'], ['de-DE', 'Tiếng Đức'] ]
let activeSpeech: SpeechSynthesisUtterance | null = null
export default function SpeakButton({ text, lang = 'en-US', rate = 1, autoPlay = false, iconOnly = false, studyShortcut = false, label }: { text: string; lang?: string; rate?: number; autoPlay?: boolean; iconOnly?: boolean; studyShortcut?: boolean; label?: string }) {
  const [speaking, setSpeaking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)
  const replay = useRef(false)
  const autoTimer = useRef<number | undefined>(undefined)
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
  const stop = useCallback(() => {
    window.clearTimeout(autoTimer.current)
    replay.current = false
    const speech = utterance.current
    if (!speech) return
    utterance.current = null
    speech.onend = speech.onerror = null
    if (activeSpeech === speech) {
      activeSpeech = null
      window.speechSynthesis.cancel()
    }
  }, [])
  const start = useCallback(function play(automatic = false) {
    if (!supported || !text.trim()) return
    window.clearTimeout(autoTimer.current)
    const synth = window.speechSynthesis
    if (automatic && (synth.speaking || synth.pending)) return
    if (automatic && studyShortcut && document.querySelector('[role="dialog"]') && !button.current?.closest('[role="dialog"]')) return
    if (utterance.current && activeSpeech === utterance.current && (synth.speaking || synth.pending)) {
      if (synth.paused) synth.resume()
      if (studyShortcut) replay.current = true
      else { stop(); setSpeaking(false) }
      return
    }
    // The browser has one speech queue for all cards and dialogs.
    if (synth.speaking || synth.pending) {
      activeSpeech = null
      synth.cancel()
    }
    const speech = new SpeechSynthesisUtterance(text.trim())
    speech.lang = lang
    speech.rate = rate
    const voices = synth.getVoices().filter(item => item.lang.toLowerCase() === lang.toLowerCase())
    const voice = voices.find(item => item.localService) ?? voices[0]
    if (voice) speech.voice = voice
    function finish(success: boolean) {
      if (utterance.current !== speech) return
      const repeat = success && replay.current && activeSpeech === speech
      if (activeSpeech === speech) activeSpeech = null
      utterance.current = null
      replay.current = false
      setSpeaking(false)
      if (repeat) play()
    }
    speech.onend = () => finish(true)
    speech.onerror = event => {
      if (utterance.current !== speech) return
      finish(false)
      if (event.error === 'canceled' || event.error === 'interrupted') return
      if (automatic && event.error === 'not-allowed') toast.info('Bấm Nghe phát âm để cho phép trình duyệt phát giọng đọc.', { id: 'voice-permission' })
      else toast.error('Không phát được giọng đọc. Hãy kiểm tra âm lượng và ngôn ngữ trên thiết bị.', { id: 'voice-error' })
    }
    replay.current = false
    utterance.current = activeSpeech = speech
    setSpeaking(true)
    try {
      if (synth.paused) synth.resume()
      synth.speak(speech)
    } catch {
      finish(false)
      toast.error('Trình duyệt không thể phát giọng đọc.', { id: 'voice-error' })
    }
  }, [supported, text, lang, rate, studyShortcut, stop])
  useEffect(() => {
    return () => {
      stop()
      setSpeaking(false)
    }
  }, [start, stop])
  useEffect(() => {
    if (autoPlay && supported) autoTimer.current = window.setTimeout(() => start(true), 150)
    return () => window.clearTimeout(autoTimer.current)
  }, [autoPlay, supported, start])
  const canStop = speaking && !studyShortcut
  return <div className={iconOnly ? "inline-flex shrink-0 items-center self-center leading-none" : undefined}><button ref={button} type="button" data-study-speech={studyShortcut ? 'true' : undefined} className={iconOnly ? "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-40" : "secondary"} title={label || (studyShortcut ? 'Nghe phát âm (S)' : speaking ? 'Dừng đọc' : 'Nghe phát âm')} disabled={!supported || !text.trim()} onClick={() => start()} aria-label={canStop ? 'Dừng đọc' : (label || 'Nghe phát âm')}>{canStop ? <Square size={16} /> : <Volume2 size={18} />}{!iconOnly && (canStop ? 'Dừng đọc' : 'Nghe phát âm')}</button>{!supported && !iconOnly && <p className="mt-2 text-xs text-slate-500">Trình duyệt này chưa hỗ trợ giọng đọc.</p>}</div>
}
