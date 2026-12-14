import { useState, useRef, useEffect, useMemo } from 'react'

let activeAudio = null // only one voice message plays at a time

function parseName(name) {
  const m = /^voice_(\d+)_([0-9a-z]*)\./.exec(name || '')
  if (!m) return { durationMs: 0, peaks: [] }
  return { durationMs: Number(m[1]), peaks: m[2].split('').map((c) => parseInt(c, 36) / 35) }
}

function fmt(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function VoiceMessage({ url, name }) {
  const { durationMs, peaks } = useMemo(() => parseName(name), [name])
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [metaDuration, setMetaDuration] = useState(0)

  const total = durationMs ? durationMs / 1000 : metaDuration
  const progress = total ? Math.min(1, current / total) : 0
  const bars = peaks.length ? peaks : Array(40).fill(0.3)

  useEffect(() => {
    return () => { if (activeAudio === audioRef.current) activeAudio = null }
  }, [])

  const toggle = () => {
    const a = audioRef.current
    if (!a) return
    if (playing) {
      a.pause()
      return
    }
    if (activeAudio && activeAudio !== a) activeAudio.pause()
    activeAudio = a
    a.play().catch(() => setPlaying(false))
  }

  const seek = (e) => {
    const a = audioRef.current
    if (!a || !total) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = (e.touches?.[0]?.clientX ?? e.clientX) - rect.left
    a.currentTime = Math.max(0, Math.min(1, x / rect.width)) * total
    setCurrent(a.currentTime)
  }

  return (
    <div className="flex items-center gap-3 bg-white rounded-2xl shadow-sm px-3 py-2 w-64 max-w-full mt-1">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => { if (isFinite(e.currentTarget.duration)) setMetaDuration(e.currentTarget.duration) }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrent(0) }}
      />

      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className="w-9 h-9 shrink-0 rounded-full bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700"
      >
        {playing ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
        )}
      </button>

      <div className="flex-1 min-w-0">
        <div className="h-8 flex items-center gap-[2px] cursor-pointer" onClick={seek}>
          {bars.map((v, i) => (
            <span
              key={i}
              className={`flex-1 rounded-full ${i / bars.length < progress ? 'bg-blue-600' : 'bg-gray-300'}`}
              style={{ height: `${Math.max(4, v * 28)}px` }}
            />
          ))}
        </div>
        <p className="text-xs text-gray-400 tabular-nums mt-0.5">{playing || current > 0 ? fmt(current) : fmt(total)}</p>
      </div>
    </div>
  )
}

export default VoiceMessage