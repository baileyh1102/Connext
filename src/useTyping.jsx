import { useEffect, useRef, useState, useCallback } from 'react'
import { supabase } from './supabaseClient'

// Live "someone is typing" signals. Uses Supabase broadcast: nothing is stored.
export function useTyping(roomKey, userId, name) {
  const [typers, setTypers] = useState({})
  const chRef = useRef(null)
  const lastSent = useRef(0)

  useEffect(() => {
    if (!roomKey || !userId) return
    setTypers({})
    const ch = supabase.channel(`typing:${roomKey}`, { config: { broadcast: { self: false } } })
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (!payload || payload.id === userId) return
      setTypers((prev) => {
        const next = { ...prev }
        if (payload.stop) delete next[payload.id]
        else next[payload.id] = { name: payload.name, until: Date.now() + 4000 }
        return next
      })
    }).subscribe()
    chRef.current = ch

    const timer = setInterval(() => {
      setTypers((prev) => {
        const now = Date.now()
        let changed = false
        const next = {}
        for (const [k, v] of Object.entries(prev)) {
          if (v.until > now) next[k] = v
          else changed = true
        }
        return changed ? next : prev
      })
    }, 1000)

    return () => {
      clearInterval(timer)
      supabase.removeChannel(ch)
      chRef.current = null
    }
  }, [roomKey, userId])

  const notifyTyping = useCallback(() => {
    const now = Date.now()
    if (!chRef.current || now - lastSent.current < 2000) return
    lastSent.current = now
    chRef.current.send({ type: 'broadcast', event: 'typing', payload: { id: userId, name } })
  }, [userId, name])

  const stopTyping = useCallback(() => {
    lastSent.current = 0
    chRef.current?.send({ type: 'broadcast', event: 'typing', payload: { id: userId, stop: true } })
  }, [userId])

  return { names: Object.values(typers).map((t) => t.name), notifyTyping, stopTyping }
}

export function TypingIndicator({ names }) {
  let text = ''
  if (names.length === 1) text = `${names[0]} is typing`
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing`
  else if (names.length > 2) text = 'Several people are typing'
  return (
    <div className="h-5 px-4 text-xs text-gray-500 flex items-center gap-1.5">
      {text && (
        <>
          <span className="flex gap-0.5">
            {[0, 150, 300].map((d) => (
              <span key={d} className="w-1 h-1 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: `${d}ms` }} />
            ))}
          </span>
          <span>{text}…</span>
        </>
      )}
    </div>
  )
}