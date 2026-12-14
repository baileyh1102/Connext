import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'

export default function DailyVerseCard() {
  const [verse, setVerse] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase
        .from('daily_verse')
        .select('*')
        .order('verse_date', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (cancelled) return
      if (error || !data) setFailed(true)
      else setVerse(data)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (failed || !verse) return null

  return (
    <div className="pointer-events-auto bg-gradient-to-br from-indigo-700 to-blue-600 text-white rounded-3xl shadow-md p-5 md:p-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-wide text-white/80 mb-2">Verse of the Day</p>
      <p className="font-heading text-lg md:text-xl text-white leading-snug">“{verse.verse_text}”</p>
      <p className="text-sm font-semibold text-white/90 mt-3">
        {verse.reference}
      </p>
      <p className="text-[10px] text-white/60 mt-3">
        Powered by{' '}
        <a href="https://www.ourmanna.com/" target="_blank" rel="noreferrer" className="underline">
          OurManna.com
        </a>
      </p>
    </div>
  )
}