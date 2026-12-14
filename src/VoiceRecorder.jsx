import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'

const MAX_SECONDS = 300 // 5 minute limit
const PEAK_COUNT = 40
const MIN_MS = 700 // anything shorter is treated as an accidental tap

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return ''
  const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || ''
}

// Squashes the loudness samples into 40 bars, stored as a short text code in the file name
function buildPeaks(samples) {
  if (!samples.length) return '8'.repeat(PEAK_COUNT)
  const out = []
  const size = samples.length / PEAK_COUNT
  for (let i = 0; i < PEAK_COUNT; i++) {
    const from = Math.floor(i * size)
    const to = Math.max(from + 1, Math.floor((i + 1) * size))
    let max = 0
    for (let j = from; j < to && j < samples.length; j++) max = Math.max(max, samples[j])
    out.push(max)
  }
  const top = Math.max(...out, 0.001)
  return out.map((v) => Math.round((v / top) * 35).toString(36)).join('')
}

function fmt(totalSeconds) {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function VoiceRecorder({ onSend, hidden = false, busy = false, className = '' }) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [levels, setLevels] = useState([])

  const recorderRef = useRef(null)
  const streamRef = useRef(null)
  const ctxRef = useRef(null)
  const timerRef = useRef(null)
  const chunksRef = useRef([])
  const samplesRef = useRef([])
  const startedAtRef = useRef(0)
  const startingRef = useRef(false)
  const onSendRef = useRef(onSend)
  onSendRef.current = onSend

  const cleanup = () => {
    clearInterval(timerRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    try { ctxRef.current?.close() } catch (e) { /* ignore */ }
    streamRef.current = null
    ctxRef.current = null
    recorderRef.current = null
  }

  // if the screen goes away mid-recording, shut the microphone off
  useEffect(() => {
    return () => {
      const r = recorderRef.current
      if (r && r.state !== 'inactive') {
        r.onstop = null
        try { r.stop() } catch (e) { /* ignore */ }
      }
      cleanup()
    }
  }, [])

  const finish = (send) => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') return
    clearInterval(timerRef.current)
    const durationMs = Date.now() - startedAtRef.current
    const peaks = buildPeaks(samplesRef.current)

    recorder.onstop = () => {
      const mime = (recorder.mimeType || 'audio/mp4').split(';')[0]
      const chunks = chunksRef.current
      cleanup()
      if (!send || durationMs < MIN_MS || !chunks.length) return
      const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'
      const file = new File([new Blob(chunks, { type: mime })], `voice_${durationMs}_${peaks}.${ext}`, { type: mime })
      onSendRef.current?.(file)
    }
    recorder.stop()
    setRecording(false)
    setLevels([])
    setSeconds(0)
  }

  const start = async () => {
    if (recording || busy || startingRef.current) return
    startingRef.current = true
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        window.alert("Voice recording isn't supported on this browser.")
        return
      }

      let stream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      } catch (err) {
        window.alert('Microphone access was blocked. Allow it in your phone settings to record.')
        return
      }

      let recorder
      try {
        const mimeType = pickMimeType()
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      } catch (err) {
        stream.getTracks().forEach((t) => t.stop())
        window.alert("Couldn't start recording on this device.")
        return
      }

      chunksRef.current = []
      samplesRef.current = []
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunksRef.current.push(e.data) }
      recorderRef.current = recorder
      streamRef.current = stream

      let analyser = null
      let data = null
      try {
        const AC = window.AudioContext || window.webkitAudioContext
        const ctx = new AC()
        ctx.resume?.()
        const source = ctx.createMediaStreamSource(stream)
        analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        source.connect(analyser)
        data = new Uint8Array(analyser.fftSize)
        ctxRef.current = ctx
      } catch (err) {
        analyser = null // recording still works without the live bars
      }

      recorder.start()
      startedAtRef.current = Date.now()
      setSeconds(0)
      setLevels([])
      setRecording(true)

      timerRef.current = setInterval(() => {
        const elapsed = Date.now() - startedAtRef.current
        setSeconds(Math.floor(elapsed / 1000))
        if (analyser) {
          analyser.getByteTimeDomainData(data)
          let peak = 0
          for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128) / 128)
          samplesRef.current.push(peak)
          setLevels((prev) => [...prev.slice(-39), Math.min(1, peak * 2)])
        }
        if (elapsed >= MAX_SECONDS * 1000) finish(true)
      }, 80)
    } finally {
      startingRef.current = false
    }
  }

  if (hidden && !recording) return null

  return (
    <>
      {!recording && (
        <button
          type="button"
          onClick={start}
          disabled={busy}
          aria-label="Record a voice message"
          className={`md:hidden flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-gray-600 hover:text-gray-800 disabled:opacity-60 ${className}`}
        >
          {busy ? (
            <span className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0" />
              <line x1="12" y1="18" x2="12" y2="22" />
            </svg>
          )}
        </button>
      )}

      {recording &&
        createPortal(
          <div className="md:hidden fixed inset-x-0 bottom-0 z-[60] bg-white border-t border-gray-200 shadow-2xl px-3 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] flex items-center gap-3 text-gray-900">
            <button
              type="button"
              onClick={() => finish(false)}
              aria-label="Cancel recording"
              className="w-10 h-10 flex items-center justify-center rounded-full text-red-500 hover:bg-red-50 shrink-0"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </button>

            <div className="flex-1 min-w-0 flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
              <span className="text-sm font-medium tabular-nums shrink-0">{fmt(seconds)}</span>
              <div className="flex-1 min-w-0 h-8 flex items-center justify-end gap-[2px] overflow-hidden">
                {levels.map((lv, i) => (
                  <span key={i} className="w-[3px] shrink-0 rounded-full bg-gray-400" style={{ height: `${Math.max(4, lv * 28)}px` }} />
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => finish(true)}
              aria-label="Send voice message"
              className="w-10 h-10 flex items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 shrink-0"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>,
          document.body
        )}
    </>
  )
}

export default VoiceRecorder